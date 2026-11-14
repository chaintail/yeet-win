/**
 * Taking a coin out of the ledger to a Solana address, through the Omni bridge.
 *
 * The person signs one payload with one `ft_withdraw` intent (raw_ed25519, the same key as their ledger account).
 * Any NEAR account can then send it in an `execute_intents` transaction; in 'signer' fee mode that account pays the
 * bridge's relayer fee and the message storage from its own storage balance on omni.bridge.near. The simplest
 * sender is the person's own implicit NEAR account (the same 64 hex characters as the ledger account): it needs a
 * little NEAR for gas and a storage registration on the bridge.
 * Sources: @omni-bridge/core 0.21.0 dist/api.js (`/api/v3/transfer-fee`, `/api/v4/transfers/transfer`),
 * Near-One/omni-bridge near/omni-bridge/src/storage.rs.
 */
import { randomUUID } from "node:crypto";
import { EXECUTE_GAS, VERIFIER } from "./constants.js";
import { contractOf, OMNI_BRIDGE, omniWithdrawToSolana, payloadString, type FtWithdrawIntent } from "./intents.js";
import type { Ledger, NearRpc } from "./near.js";
import { buildFunctionCall, sendTransaction } from "./near-tx.js";
import { buildNonce } from "./nonce.js";
import { ledgerAccountOf, messageHash, signRawEd25519, type Ed25519Signer, type RawEd25519Payload } from "./sign.js";

export const OMNI_API = "https://mainnet.api.bridge.nearone.org";

export interface Omni {
  /** Relayer fee (yoctoNEAR) to deliver `amount` of `tokenId` to a Solana address. */
  fee(o: { tokenId: string; recipient: string; amount: bigint }): Promise<{ nativeFee: bigint; usd: number | null }>;
  /** What the bridge indexed for a NEAR transaction: empty until its indexer has seen it. */
  transfers(nearTxHash: string): Promise<{ status: string | null; amount: string | null; recipient: string | null; solanaTx: string | null }[]>;
  /** {total, available} yoctoNEAR of an account's storage balance on the bridge, or null when unregistered. */
  storageBalance(accountId: string): Promise<{ total: bigint; available: bigint } | null>;
  /** The most storage one transfer message can lock (yoctoNEAR). */
  transferStorage(): Promise<bigint>;
}

export function createOmni(o: { rpc: NearRpc; fetch?: typeof fetch; api?: string; timeoutMs?: number }): Omni {
  const doFetch = o.fetch ?? globalThis.fetch;
  const api = o.api ?? OMNI_API;
  async function get(path: string, params: Record<string, string>): Promise<any> {
    const res = await doFetch(`${api}${path}?${new URLSearchParams(params)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(o.timeoutMs ?? 15_000) });
    if (!res.ok) throw new Error(`Omni API ${path} HTTP ${res.status}`);
    return res.json();
  }
  return {
    async fee({ tokenId, recipient, amount }) {
      const r = await get("/api/v3/transfer-fee", { sender: `near:${VERIFIER}`, recipient: `sol:${recipient}`, token: `near:${contractOf(tokenId)}`, amount: amount.toString() });
      if (!/^\d+$/.test(String(r?.native_token_fee ?? ""))) throw new Error("Omni API returned no native fee");
      return { nativeFee: BigInt(r.native_token_fee), usd: typeof r.usd_fee === "number" ? r.usd_fee : null };
    },
    async transfers(nearTxHash) {
      const r = await get("/api/v4/transfers/transfer", { transaction_hash: nearTxHash });
      return (r?.transfers ?? []).map((t: any) => ({ status: t.status ?? null, amount: t.amount ?? null, recipient: t.recipient ?? null, solanaTx: t.finalised?.chain === "Sol" ? (t.finalised.transaction_hash ?? null) : null }));
    },
    async storageBalance(accountId) {
      const r = (await o.rpc.view(OMNI_BRIDGE, "storage_balance_of", { account_id: accountId })) as { total: string; available: string } | null;
      return r ? { total: BigInt(r.total), available: BigInt(r.available) } : null;
    },
    transferStorage: async () => BigInt((await o.rpc.view(OMNI_BRIDGE, "required_balance_for_init_transfer", {})) as string),
  };
}

export interface WithdrawPlan {
  account: string;
  tokenId: string;
  amount: string;
  recipient: string;
  nativeFee: string;
  feeUsd: number | null;
  intent: FtWithdrawIntent;
  deadline: string;
  nonce: string;
  /** The exact text the person signs (raw_ed25519). */
  message: string;
  hash: string;
  /** Balance of the token inside the ledger, raw. */
  balance: string;
}

/** Builds the withdrawal payload for `address`'s ledger account. Reads the balance, the bridge fee and the salt. */
export async function planWithdraw(o: { ledger: Ledger; omni: Omni; address: string; tokenId: string; amount: bigint; recipient: string; deadlineMs: number; externalId?: string; random?: Uint8Array }): Promise<WithdrawPlan> {
  const account = ledgerAccountOf(o.address);
  const [[balance], { nativeFee, usd }, saltHex] = await Promise.all([o.ledger.balances(account, [o.tokenId]), o.omni.fee({ tokenId: o.tokenId, recipient: o.recipient, amount: o.amount }), o.ledger.currentSalt()]);
  if ((balance ?? 0n) < o.amount) throw new Error(`the ledger account holds ${balance ?? 0n} raw of ${o.tokenId}, less than ${o.amount}`);
  const intent = omniWithdrawToSolana({ tokenId: o.tokenId, amount: o.amount, recipient: o.recipient, nativeFee, externalId: o.externalId ?? randomUUID() });
  const deadline = new Date(o.deadlineMs).toISOString();
  const nonce = buildNonce({ saltHex, deadlineMs: o.deadlineMs, ...(o.random ? { random: o.random } : {}) });
  const message = payloadString({ signerId: account, deadline, nonce, intents: [intent] });
  return { account, tokenId: o.tokenId, amount: o.amount.toString(), recipient: o.recipient, nativeFee: nativeFee.toString(), feeUsd: usd, intent, deadline, nonce, message, hash: messageHash(message), balance: (balance ?? 0n).toString() };
}

/** What the sending NEAR account still needs on the bridge for one withdrawal in 'signer' mode (0n = enough). */
export async function senderShortfall(o: { omni: Omni; sender: string; nativeFee: bigint }): Promise<{ registered: boolean; needed: bigint; available: bigint; short: bigint }> {
  const [bal, storage] = await Promise.all([o.omni.storageBalance(o.sender), o.omni.transferStorage()]);
  const needed = storage + o.nativeFee;
  const available = bal?.available ?? 0n;
  return { registered: bal !== null, needed, available, short: available >= needed ? 0n : needed - available };
}

/** Signs the plan with the person's key; the result is the wire object `execute_intents` and `simulate_intents` take. */
export const signWithdraw = (signer: Ed25519Signer, plan: WithdrawPlan): Promise<RawEd25519Payload> => signRawEd25519(signer, plan.message);

/** Sends `execute_intents` with the signed payloads from `sender`'s implicit account. Moves funds. */
export async function sendExecuteIntents(o: { rpc: NearRpc; sender: Ed25519Signer; signed: RawEd25519Payload[] }): Promise<{ hash: string }> {
  const tx = await buildFunctionCall({ rpc: o.rpc, signer: o.sender, receiverId: VERIFIER, method: "execute_intents", args: { signed: o.signed }, gas: EXECUTE_GAS });
  await sendTransaction(o.rpc, tx.base64);
  return { hash: tx.hash };
}
