// Writes the replayable example in examples/receipt/ (run from packages/router: npm run example-receipt).
//
// The receipt is produced by the real trackPlan code path. The 1Click answers come from the status payloads in
// test/fixtures, which follow the 1Click /status schema and carry placeholder tx hashes: this example shows the receipt
// and replay mechanics, not a settled trade. The deposit addresses are placeholders too.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildYeetPlan } from "../src/plan.js";
import { trackPlan } from "../src/receipt.js";
import { BASE_WALLET, clientWith, quoteReply, SOL_WALLET } from "../test/helpers.js";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "../../../examples/receipt");
const fixture = async (name: string) => JSON.parse(await readFile(join(here, "../test/fixtures", name), "utf8"));

export const DEP_WIF = "0x" + "aa".repeat(20);
export const DEP_BOME = "0x" + "bb".repeat(20);

const clock = (start: string) => {
  let t = Date.parse(start);
  return () => new Date((t += 1000));
};

const { client: quoter } = clientWith((c) => quoteReply(c, { depositAddress: c.body.amount === "12000000" ? DEP_WIF : DEP_BOME }));
const plan = await buildYeetPlan(
  { amountUsdc: 20, legs: [{ symbol: "WIF", parts: 6 }, { symbol: "BOME", parts: 4 }], recipientSol: SOL_WALLET, refundBase: BASE_WALLET, dry: false },
  { client: quoter, now: () => new Date("2026-11-12T08:00:00.000Z") },
);

const statuses = { [DEP_WIF]: await fixture("status-success.json"), [DEP_BOME]: await fixture("status-refunded.json") };
const { client } = clientWith((c) => {
  const addr = new URL(c.url).searchParams.get("depositAddress")!;
  return { status: 200, body: statuses[addr] };
});

await mkdir(out, { recursive: true });
const { path } = await trackPlan(plan, { client, dir: out, sleep: async () => {}, now: clock("2026-11-12T08:01:00.000Z") });
await writeFile(join(out, "receipt.json"), await readFile(path, "utf8"));
const { unlink } = await import("node:fs/promises");
await unlink(path);

// The same statuses, as replay --statuses reads them.
await writeFile(join(out, "statuses.json"), JSON.stringify(statuses, null, 2) + "\n");
// One fact changed after the receipt was written: replay must report it.
const changed = structuredClone(statuses);
changed[DEP_WIF].swapDetails.amountOut = "1";
await writeFile(join(out, "statuses-changed.json"), JSON.stringify(changed, null, 2) + "\n");
console.log(`wrote ${out}/receipt.json, statuses.json, statuses-changed.json`);
