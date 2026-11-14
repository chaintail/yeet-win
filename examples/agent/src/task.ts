import { parseUnits } from "@yeet/router";
import { USDC_DECIMALS } from "./policy.js";

export interface Buy {
  /** Coin symbol as the task wrote it, upper-cased. */
  symbol: string;
  /** USDC to spend on it, smallest units. */
  usdc: bigint;
}

export interface Task {
  text: string;
  buys: Buy[];
  /** Slippage the task asks for, basis points. Absent: the agent uses the policy's ceiling or the router default, whichever is lower. */
  slippageBps?: number;
}

export class TaskError extends Error {
  override readonly name = "TaskError";
}

const SLIPPAGE = /\s*(?:,|\bat\b|\bwith\b)?\s*(?:(\d+)\s*bps\s+(?:of\s+)?slippage|slippage\s+(?:of\s+)?(\d+)\s*bps)\s*$/i;
const BUY = /^\$?(\d+(?:\.\d+)?)\s*(?:usdc|usd|\$)?\s*(?:of|in|into)?\s*\$?([a-z][a-z0-9]*)$/i;

/**
 * Read a buy task written in plain words: "buy 5 USDC of WIF and 5 of TRUMP", optionally ending "with 50 bps slippage".
 * A fixed grammar, no model: the same words always give the same task, and anything else is a TaskError.
 */
export function parseTask(text: string): Task {
  let rest = text.trim().replace(/[.!]+$/, "");
  const task: Task = { text, buys: [] };
  const slip = SLIPPAGE.exec(rest);
  if (slip) {
    task.slippageBps = Number(slip[1] ?? slip[2]);
    rest = rest.slice(0, slip.index);
  }
  const head = /^\s*buy\s+/i.exec(rest);
  if (!head) throw new TaskError('a task starts with "buy", e.g. "buy 5 USDC of WIF and 5 of TRUMP"');
  const parts = rest.slice(head[0].length).split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*\+\s*/i).filter((p) => p.trim() !== "");
  if (parts.length === 0) throw new TaskError("the task names no coin");
  for (const part of parts) {
    const m = BUY.exec(part.trim());
    if (!m) throw new TaskError(`cannot read ${JSON.stringify(part.trim())}: expected "<amount> USDC of <COIN>"`);
    let usdc: bigint;
    try {
      usdc = parseUnits(m[1]!, USDC_DECIMALS);
    } catch (e) {
      throw new TaskError(`${m[2]}: ${(e as Error).message}`);
    }
    if (usdc <= 0n) throw new TaskError(`${m[2]}: the amount must be greater than zero`);
    task.buys.push({ symbol: m[2]!.toUpperCase(), usdc });
  }
  return task;
}

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * The router splits one USDC total by whole parts (up to `maxParts` each). Reduce the per-coin amounts to the smallest
 * whole ratio; the split then returns each amount exactly. Null when the ratio needs a part above `maxParts`.
 */
export function toParts(amounts: readonly bigint[], maxParts: number): number[] | null {
  const g = amounts.reduce(gcd, 0n);
  if (g <= 0n) return null;
  const parts = amounts.map((a) => a / g);
  return parts.every((p) => p <= BigInt(maxParts)) ? parts.map(Number) : null;
}
