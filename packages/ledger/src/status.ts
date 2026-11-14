/**
 * Where a trade, a deposit or a withdrawal is.
 *   a NEAR transaction  did `execute_intents` run to the end, which intents did the ledger execute, what moved
 *   a deposit address   1Click's own status of a permanent or one-time deposit address
 */
import type { OneClick } from "./oneclick.js";
import type { NearRpc } from "./near.js";
import { settledOk, transactionStatus, type TxStatus } from "./near-tx.js";

export interface SettlementStatus {
  hash: string;
  found: boolean;
  /** true: every receipt succeeded and the ledger logged `intents_executed`; false: a receipt failed; null: not yet. */
  settled: boolean | null;
  finality: string | null;
  failure: string | null;
  /** The intents the ledger executed: hash and signer of each. */
  executed: { intentHash: string; accountId: string }[];
  /** Balance moves inside the ledger (NEP-245 `mt_transfer`). */
  moved: { from: string; to: string; tokenId: string; amount: string }[];
  /** Burns by `ft_withdraw` (NEP-245 `mt_burn`). */
  withdrawn: { owner: string; tokenId: string; amount: string }[];
  explorer: string;
}

const events = (logs: string[]): any[] =>
  logs.flatMap((l) => {
    if (!l.startsWith("EVENT_JSON:")) return [];
    try {
      return [JSON.parse(l.slice("EVENT_JSON:".length))];
    } catch {
      return [];
    }
  });

/** Reads the ledger's events out of a transaction's logs. */
export function readSettlement(hash: string, st: TxStatus): SettlementStatus {
  const ev = events(st.logs);
  const executed = ev.filter((e) => e.event === "intents_executed").flatMap((e) => (e.data ?? []).map((d: any) => ({ intentHash: String(d.intent_hash), accountId: String(d.account_id) })));
  const moved = ev.filter((e) => e.event === "mt_transfer").flatMap((e) => (e.data ?? []).flatMap((d: any) => (d.token_ids ?? []).map((t: string, i: number) => ({ from: String(d.old_owner_id), to: String(d.new_owner_id), tokenId: `${t}`, amount: String(d.amounts?.[i]) }))));
  const withdrawn = ev.filter((e) => e.event === "mt_burn").flatMap((e) => (e.data ?? []).flatMap((d: any) => (d.token_ids ?? []).map((t: string, i: number) => ({ owner: String(d.owner_id), tokenId: `${t}`, amount: String(d.amounts?.[i]) }))));
  return { hash, found: st.found, settled: st.ok === false ? false : settledOk(st) ? true : null, finality: st.finality, failure: st.failure, executed, moved, withdrawn, explorer: `https://nearblocks.io/txns/${hash}` };
}

/** What the chain says about an `execute_intents` transaction sent by `senderId`. */
export async function settlementStatus(rpc: NearRpc, hash: string, senderId: string): Promise<SettlementStatus> {
  return readSettlement(hash, await transactionStatus(rpc, hash, senderId));
}

export interface DepositStatus {
  depositAddress: string;
  /** 1Click's status word, e.g. PENDING_DEPOSIT, PROCESSING, SUCCESS, REFUNDED, FAILED. */
  status: string | null;
  updatedAt: string | null;
  amountIn: string | null;
  amountOut: string | null;
  originTxs: string[];
  destinationTxs: string[];
}

/** 1Click's status of a deposit address (keyless for one-time addresses). */
export async function depositStatus(client: OneClick, depositAddress: string): Promise<DepositStatus> {
  const j = await client.status(depositAddress);
  const d = j?.swapDetails ?? {};
  const hashes = (l: unknown): string[] => (Array.isArray(l) ? l.map((t: any) => String(t?.hash ?? "")).filter(Boolean) : []);
  return { depositAddress, status: typeof j?.status === "string" ? j.status : null, updatedAt: j?.updatedAt ?? null, amountIn: d.amountIn ?? null, amountOut: d.amountOut ?? null, originTxs: hashes(d.originChainTxHashes), destinationTxs: hashes(d.destinationChainTxHashes) };
}
