/**
 * Re-fetch GET /v0/tokens and compare against src/catalog.json.
 * Reports entries that disappeared or changed decimals/address. Exit code 1 when any drift is found.
 * Read-only: never rewrites the catalogue.
 */
import { CATALOG } from "../src/catalog.js";
import { OneClickClient, type Token } from "../src/oneclick.js";

export interface Drift {
  symbol: string;
  chain: string;
  assetId: string;
  problem: string;
}

export function compareCatalog(tokens: readonly Token[]): Drift[] {
  const byId = new Map(tokens.map((t) => [t.assetId, t]));
  const drift: Drift[] = [];
  for (const e of CATALOG) {
    const t = byId.get(e.assetId);
    const base = { symbol: e.symbol, chain: e.chain, assetId: e.assetId };
    if (!t) {
      drift.push({ ...base, problem: "disappeared from /tokens" });
      continue;
    }
    if (t.decimals !== e.decimals) drift.push({ ...base, problem: `decimals ${e.decimals} -> ${t.decimals}` });
    if ((t.contractAddress ?? null) !== e.address) {
      drift.push({ ...base, problem: `address ${e.address ?? "(native)"} -> ${t.contractAddress ?? "(native)"}` });
    }
    const listed = e.listedSymbol ?? e.symbol;
    if (t.symbol !== listed) drift.push({ ...base, problem: `listed symbol ${listed} -> ${t.symbol}` });
  }
  return drift;
}

async function run(): Promise<number> {
  const tokens = await new OneClickClient().getTokens();
  const drift = compareCatalog(tokens);
  const known = new Set(CATALOG.map((e) => e.assetId));
  const newSol = tokens.filter((t) => (t.blockchain === "sol" || t.blockchain === "base") && !known.has(t.assetId));
  console.log(`/tokens: ${tokens.length} assets; catalogue: ${CATALOG.length} entries`);
  if (drift.length === 0) console.log("no drift: every catalogue entry is listed with the same decimals and address");
  for (const d of drift) console.log(`DRIFT ${d.chain}/${d.symbol} ${d.assetId}: ${d.problem}`);
  console.log(`not in catalogue (sol/base): ${newSol.map((t) => `${t.blockchain}/${t.symbol}`).join(", ") || "none"}`);
  return drift.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(2);
    },
  );
}
