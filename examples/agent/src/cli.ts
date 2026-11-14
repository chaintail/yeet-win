#!/usr/bin/env node
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OneClickClient } from "@yeet/router";
import { LedgerError, runTask, summarize, type AgentReceipt } from "./agent.js";
import { loadPolicy, PolicyError } from "./policy.js";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `agent <command>

  run "<task>" [--policy policy.json] [--receipts <folder>] [--json]
        One task, e.g. "buy 5 USDC of WIF and 5 of TRUMP". Exit 0 approved, 2 refused, 1 no quote.
  example [--policy policy.json]
        Four tasks in a row against the live 1Click quote API, into a new receipts folder.

Every quote is dry: 1Click prices the trade, creates no deposit address, and nothing moves. The agent holds no key.
The daily budget is read from the receipts folder, so keep one folder per agent.`;

/** The four tasks of \`npm run agent:example\`, chosen so the committed policy approves two and refuses two. */
export const EXAMPLE_TASKS = [
  "buy 5 USDC of WIF and 5 of TRUMP",
  "buy 12 USDC of PENGU",
  "buy 10 USDC of BOME",
  "buy 10 USDC of WIF",
];

/** A path as a person would type it from where they stand; receipts name the policy file this way, not by an absolute path. */
const shown = (p: string) => {
  const rel = relative(process.cwd(), p);
  return rel && !rel.startsWith("..") ? rel : p;
};

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    options: { policy: { type: "string" }, receipts: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
    strict: true,
  });
  if (!command || command === "help" || values.help) {
    console.log(USAGE);
    return 0;
  }
  const policy = await loadPolicy(shown(values.policy ?? join(HERE, "policy.json")));
  const client = new OneClickClient();

  if (command === "run") {
    const text = positionals.join(" ").trim();
    if (!text) throw new PolicyError('run needs a task, e.g. run "buy 5 USDC of WIF"');
    const { receipt, file } = await runTask(text, { client, policy, receiptsDir: values.receipts ?? join(HERE, "receipts") });
    console.log(values.json ? JSON.stringify(receipt, null, 2) : `${summarize(receipt)}\n         receipt ${shown(file)}`);
    return receipt.decision === "approved" ? 0 : receipt.decision === "refused" ? 2 : 1;
  }

  if (command === "example") {
    const dir = values.receipts ?? join(HERE, "receipts", "run-" + new Date().toISOString().replace(/[-:.]/g, ""));
    const b = policy.rules.budget;
    console.log(`policy ${shown(policy.file)}  sha256 ${policy.sha256.slice(0, 16)}`);
    console.log(`       ${b.perTaskUsdc} USDC a task, ${b.perDayUsdc} USDC a day; coins ${policy.rules.allowedCoins.join(", ")}; cost up to ${policy.rules.maxCostPct}%; slippage up to ${policy.rules.maxSlippageBps} bps`);
    const done: AgentReceipt[] = [];
    for (const text of EXAMPLE_TASKS) {
      const { receipt } = await runTask(text, { client, policy, receiptsDir: dir });
      done.push(receipt);
      console.log(summarize(receipt));
    }
    const n = (d: AgentReceipt["decision"]) => done.filter((r) => r.decision === d).length;
    const last = done.at(-1)!;
    console.log(`${done.length} tasks: ${n("approved")} approved, ${n("refused")} refused, ${n("error")} without a quote. Approved ${last.budget.approvedTodayAfterUsdc} of ${last.budget.perDayUsdc} USDC. Dry quotes: nothing moved.`);
    console.log(`${done.length} receipts in ${shown(dir)}`);
    return n("error") ? 1 : 0;
  }

  console.error(USAGE);
  return 64;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e instanceof PolicyError || e instanceof LedgerError ? e.message : e);
      process.exit(1);
    },
  );
}
