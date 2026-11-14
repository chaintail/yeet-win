import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { findToken, isEvmAddress, isSolanaAddress, MAX_SLIPPAGE_BPS, parseUnits } from "@yeet/router";

/** USDC has 6 decimals on both funding chains; budgets are kept in these smallest units. */
export const USDC_DECIMALS = 6;

const usdc = z
  .string()
  .regex(/^\d+(\.\d{1,6})?$/, "a USDC amount as a string, e.g. \"10\" or \"2.5\"")
  .refine((v) => parseUnits(v, USDC_DECIMALS) > 0n, "must be greater than zero");

/**
 * The written spending policy. The agent reads it from a file, and nothing in a task can change it.
 * Unknown keys are an error, so a typo in a rule name cannot silently switch the rule off.
 */
export const PolicySchema = z
  .strictObject({
    version: z.literal(1),
    name: z.string().min(1).optional(),
    /** The chain the USDC is spent from. */
    fundingChain: z.enum(["solana", "base"]),
    /** The only wallet a purchase is delivered to, and where refunds return. `base` is needed when the USDC is on Base. */
    wallet: z.strictObject({
      solana: z.string().refine(isSolanaAddress, "not a Solana address"),
      base: z.string().refine(isEvmAddress, "not an EVM address").optional(),
    }),
    budget: z.strictObject({
      /** Most USDC one task may spend. */
      perTaskUsdc: usdc,
      /** Most USDC all approved tasks of one UTC day may spend. */
      perDayUsdc: usdc,
    }),
    /** The only coins the agent may buy. */
    allowedCoins: z.array(z.string().min(1)).min(1),
    /** Most a quote may cost: (USD in - USD out) / USD in, in percent, per coin and for the whole task. */
    maxCostPct: z.number().min(0).max(100),
    /** Most slippage, in basis points, a task may ask for and a quote may allow. */
    maxSlippageBps: z.number().int().min(0).max(MAX_SLIPPAGE_BPS),
  })
  .superRefine((p, ctx) => {
    if (p.fundingChain === "base" && !p.wallet.base) ctx.addIssue({ code: "custom", path: ["wallet", "base"], message: "required when fundingChain is base" });
    if (parseUnits(p.budget.perTaskUsdc, USDC_DECIMALS) > parseUnits(p.budget.perDayUsdc, USDC_DECIMALS))
      ctx.addIssue({ code: "custom", path: ["budget", "perTaskUsdc"], message: "is larger than perDayUsdc" });
    const seen = new Set<string>();
    p.allowedCoins.forEach((sym, i) => {
      const t = findToken(sym, "solana");
      if (!t || t.kind === "funding" || (p.fundingChain === "solana" && t.symbol === "USDC"))
        ctx.addIssue({ code: "custom", path: ["allowedCoins", i], message: `${sym} is not a coin the router trades on Solana` });
      else if (seen.has(t.symbol)) ctx.addIssue({ code: "custom", path: ["allowedCoins", i], message: `${t.symbol} is listed twice` });
      else seen.add(t.symbol);
    });
  });
export type Policy = z.infer<typeof PolicySchema>;

export class PolicyError extends Error {
  override readonly name = "PolicyError";
}

export interface LoadedPolicy {
  /** Path the policy was read from, as given. */
  file: string;
  /** sha256 of the file's bytes: every receipt names the exact policy it was decided under. */
  sha256: string;
  rules: Policy;
}

export function parsePolicy(bytes: Buffer | string, file = "(inline)"): LoadedPolicy {
  const buf = typeof bytes === "string" ? Buffer.from(bytes, "utf8") : bytes;
  let json: unknown;
  try {
    json = JSON.parse(buf.toString("utf8"));
  } catch (e) {
    throw new PolicyError(`${file}: not JSON (${(e as Error).message})`);
  }
  const r = PolicySchema.safeParse(json);
  if (!r.success) {
    throw new PolicyError(`${file}: ` + r.error.issues.map((i) => `${i.path.join(".") || "policy"}: ${i.message}`).join("; "));
  }
  return { file, sha256: createHash("sha256").update(buf).digest("hex"), rules: r.data };
}

export async function loadPolicy(file: string): Promise<LoadedPolicy> {
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch (e) {
    throw new PolicyError(`${file}: cannot read the policy (${(e as Error).message})`);
  }
  return parsePolicy(bytes, file);
}
