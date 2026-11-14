/**
 * A NEAR function-call transaction, by hand: borsh layout, ed25519 signature over sha256 of the bytes, JSON-RPC send.
 * Layout (nearcore core/primitives/src/transaction.rs `TransactionV0`, `Action`; the same bytes near-api-js produces):
 *   Transaction = signer_id: string | public_key: u8 key type (0 = ed25519) + 32 bytes | nonce: u64 |
 *                 receiver_id: string | block_hash: 32 bytes | actions: u32 count + each action
 *   FunctionCall (action 2) = method_name: string | args: u32 len + bytes | gas: u64 | deposit: u128
 *   SignedTransaction = Transaction | signature: u8 key type (0) + 64 bytes
 * The transaction hash is sha256(Transaction), shown in base58; the signature is ed25519 over that hash.
 * The NEAR account of a key is its implicit account: the same 64 hex characters as its ledger account.
 */
import { createHash } from "node:crypto";
import { b58bytes, b64, base58Encode, bytesVec, concat, str, u128, u32, u64, u8, utf8 } from "./codec.js";
import { NearRpcError, type NearRpc } from "./near.js";
import { ed25519Verify, ledgerAccountOf, type Ed25519Signer } from "./sign.js";

export interface NearTransaction {
  signerId: string;
  /** base58 of the 32 ed25519 key bytes. */
  publicKey: string;
  nonce: bigint;
  receiverId: string;
  /** base58, 32 bytes. */
  blockHash: string;
  /** Bytes from functionCall() / transferAction(). */
  actions: Uint8Array[];
}

export function functionCall(o: { method: string; args: unknown; gas: bigint; deposit?: bigint }): Uint8Array {
  const args = o.args instanceof Uint8Array ? o.args : utf8(JSON.stringify(o.args));
  return concat(u8(2), str(o.method), bytesVec(args), u64(o.gas), u128(o.deposit ?? 0n));
}
export const transferAction = (deposit: bigint): Uint8Array => concat(u8(3), u128(deposit));

/** Borsh bytes of a transaction. */
export function encodeTransaction(tx: NearTransaction): Uint8Array {
  return concat(str(tx.signerId), u8(0), b58bytes(tx.publicKey, 32), u64(tx.nonce), str(tx.receiverId), b58bytes(tx.blockHash, 32), u32(tx.actions.length), ...tx.actions);
}
/** The transaction id: base58 of sha256 over the borsh bytes. */
export const transactionHash = (tx: NearTransaction): string => base58Encode(createHash("sha256").update(encodeTransaction(tx)).digest());

/** Signs a transaction with the caller's signer (the bytes handed over are the 32-byte transaction hash). */
export async function signTransaction(tx: NearTransaction, signer: Ed25519Signer): Promise<{ hash: string; bytes: Uint8Array; base64: string }> {
  if (signer.address !== tx.publicKey) throw new Error("transaction public key is not the signing key");
  const body = encodeTransaction(tx);
  const digest = Uint8Array.from(createHash("sha256").update(body).digest());
  const sig = Uint8Array.from(await signer.sign(digest));
  if (!ed25519Verify(b58bytes(signer.address, 32), digest, sig)) throw new Error("transaction signature does not verify");
  const bytes = concat(body, u8(0), sig);
  return { hash: base58Encode(digest), bytes, base64: b64(bytes) };
}

/** {nonce, blockHash} of an access key, or null when the account or key does not exist. */
export async function accessKey(rpc: NearRpc, accountId: string, publicKey: string): Promise<{ nonce: bigint; blockHash: string } | null> {
  try {
    const r = await rpc.call("query", { request_type: "view_access_key", finality: "final", account_id: accountId, public_key: publicKey });
    if (r?.error) return null;
    return { nonce: BigInt(r.nonce), blockHash: r.block_hash };
  } catch (e) {
    if (e instanceof NearRpcError && /UNKNOWN_ACCOUNT|UNKNOWN_ACCESS_KEY|does not exist/i.test(JSON.stringify(e.data ?? e.message))) return null;
    throw e;
  }
}
/** NEAR held by an account, in yoctoNEAR (0 when the account does not exist yet). */
export async function nearBalance(rpc: NearRpc, accountId: string): Promise<bigint> {
  try {
    const r = await rpc.call("query", { request_type: "view_account", finality: "final", account_id: accountId });
    return BigInt(r.amount);
  } catch (e) {
    if (e instanceof NearRpcError && /UNKNOWN_ACCOUNT|does not exist/i.test(JSON.stringify(e.data ?? e.message))) return 0n;
    throw e;
  }
}

/** Builds and signs (does NOT send) a single function call from the signer's implicit account. */
export async function buildFunctionCall(o: { rpc: NearRpc; signer: Ed25519Signer; receiverId: string; method: string; args: unknown; gas: bigint; deposit?: bigint }): Promise<{ hash: string; base64: string; nonce: string }> {
  const accountId = ledgerAccountOf(o.signer.address);
  const ak = await accessKey(o.rpc, accountId, `ed25519:${o.signer.address}`);
  if (!ak) throw new Error(`NEAR account ${accountId} has no access key yet (send NEAR to it first)`);
  const nonce = ak.nonce + 1n;
  const signed = await signTransaction({ signerId: accountId, publicKey: o.signer.address, nonce, receiverId: o.receiverId, blockHash: ak.blockHash, actions: [functionCall({ method: o.method, args: o.args, gas: o.gas, deposit: o.deposit })] }, o.signer);
  return { hash: signed.hash, base64: signed.base64, nonce: nonce.toString() };
}
/** Sends signed bytes; resolves once the node has the transaction in a block. */
export const sendTransaction = (rpc: NearRpc, base64: string, waitUntil = "INCLUDED"): Promise<unknown> => rpc.call("send_tx", { signed_tx_base64: base64, wait_until: waitUntil });

export interface TxStatus {
  found: boolean;
  finality: string | null;
  /** null until the transaction and every receipt it spawned have executed; a failed receipt anywhere makes it false. */
  ok: boolean | null;
  failure: string | null;
  logs: string[];
  gasBurnt?: string;
}
/** Reads the RPC's own answer about a transaction into TxStatus. */
export function readTxStatus(r: any): TxStatus {
  const finality: string | null = r.final_execution_status ?? null;
  const outcomes: { status: any; logs: string[]; gasBurnt: unknown }[] = (r.receipts_outcome ?? []).map((x: any) => ({ status: x.outcome.status, logs: x.outcome.logs ?? [], gasBurnt: x.outcome.gas_burnt }));
  const txFailure = r.transaction_outcome?.outcome?.status?.Failure ?? r.status?.Failure ?? null;
  const receiptFailure = outcomes.find((x) => x.status?.Failure);
  const executed = ["EXECUTED_OPTIMISTIC", "EXECUTED", "FINAL"].includes(finality ?? "");
  const failure = txFailure ?? receiptFailure?.status?.Failure ?? null;
  return {
    found: true,
    finality,
    ok: failure ? false : executed ? true : null,
    failure: failure ? JSON.stringify(failure).slice(0, 400) : null,
    logs: outcomes.flatMap((x) => x.logs),
    gasBurnt: outcomes.reduce((a, x) => a + BigInt((x.gasBurnt as number | string | undefined) ?? 0), BigInt(r.transaction_outcome?.outcome?.gas_burnt ?? 0)).toString(),
  };
}
/** What the chain says about a transaction. */
export async function transactionStatus(rpc: NearRpc, hash: string, senderId: string): Promise<TxStatus> {
  let r: any;
  try {
    r = await rpc.call("EXPERIMENTAL_tx_status", { tx_hash: hash, sender_account_id: senderId, wait_until: "NONE" });
  } catch (e) {
    if (e instanceof NearRpcError && /UNKNOWN_TRANSACTION|doesn't exist|not found/i.test(JSON.stringify(e.data ?? e.message))) return { found: false, finality: null, ok: null, failure: null, logs: [] };
    throw e;
  }
  return readTxStatus(r);
}
/** A transaction that ran `execute_intents` to the end: every receipt succeeded and the ledger logged `intents_executed`. */
export const settledOk = (st: TxStatus | null | undefined): boolean => st?.ok === true && st.logs.some((l) => l.includes('"event":"intents_executed"'));
