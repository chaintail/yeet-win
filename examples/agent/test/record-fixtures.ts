/**
 * Re-record the 1Click answers the tests replay: `npx tsx --tsconfig examples/agent/tsconfig.json examples/agent/test/record-fixtures.ts`.
 * Asks the real API for dry quotes (no key, no deposit address) and stores each request with its answer.
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OneClickClient } from "@yeet/router";
import { runTask } from "../src/agent.js";
import { loadPolicy } from "../src/policy.js";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const seen: { request: any; status: number; response: any }[] = [];
const recording = (async (input: string | URL | Request, init?: RequestInit) => {
  const res = await fetch(input, init);
  if (String(input).endsWith("/quote") && init?.body) seen.push({ request: JSON.parse(String(init.body)), status: res.status, response: await res.clone().json() });
  return res;
}) as typeof fetch;

const policy = await loadPolicy(here("../policy.json"));
const dir = await mkdtemp(join(tmpdir(), "yeet-agent-record-"));
for (const task of ["buy 5 USDC of WIF and 5 of TRUMP", "buy 10 USDC of BOME"]) {
  const { receipt } = await runTask(task, { client: new OneClickClient({ fetch: recording }), policy, receiptsDir: dir });
  for (const q of receipt.quotes) {
    const hit = seen.find((s) => s.response.correlationId === q.correlationId)!;
    await writeFile(here(`./fixtures/quote-${q.symbol}.json`), JSON.stringify(hit, null, 2) + "\n", "utf8");
    console.log(`quote-${q.symbol}.json  ${q.usdcIn} USDC -> ${q.amountOut} ${q.symbol}  cost ${q.costPct}%`);
  }
}
