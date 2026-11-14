/**
 * NEAR Intents, used directly. Sources, read on 2026-11-13:
 *   contract: https://github.com/near/intents at dbad9c8a4659e8bd7f42c152ec79448a8e9d281c
 *   docs:     https://docs.near-intents.org/integration/verifier-contract/introduction.md
 */

/** The ledger contract (the NEAR Intents verifier). Mainnet only; there is no testnet. */
export const VERIFIER = "intents.near";
/** Public NEAR RPC endpoints that answer `query call_function` without a key. */
export const NEAR_RPC_URLS: readonly string[] = ["https://free.rpc.fastnear.com", "https://rpc.mainnet.near.org"];
/** The 1Click API. */
export const ONECLICK_URL = "https://1click.chaindefuser.com";

/** Fee denominator: 1 pip = 1/1,000,000 (crates/primitives/fees/src/lib.rs `Pips::MAX`). */
export const PIPS = 1_000_000n;
/** Versioned nonce magic, `VersionedNonce::VERSIONED_MAGIC_PREFIX` (contracts/defuse/core/src/nonce/versioned.rs). */
export const NONCE_MAGIC = Uint8Array.from([0x56, 0x28, 0xf6, 0xc6]);
/** Borsh enum index of `VersionedNonce::V1`. */
export const NONCE_V1 = 0;
/** NEP-413 tag: 2^31 + 413 (crates/signatures/nep413/src/lib.rs). */
export const NEP413_TAG = 2147484061;
/** Gas attached to `execute_intents`: 300 Tgas, what the protocol's own relayer attaches. */
export const EXECUTE_GAS = 300_000_000_000_000n;

/**
 * Order of the checks in `Engine::execute_signed_intent` (contracts/defuse/core/src/engine/mod.rs). A refusal at one
 * stage means every earlier stage passed for that payload.
 */
export const STAGES = [
  "signature",
  "payload_json",
  "verifying_contract",
  "deadline",
  "public_key",
  "nonce_salt",
  "nonce_deadline",
  "nonce_expiry",
  "nonce_unused",
  "intent_execution",
  "invariant",
] as const;
export type Stage = (typeof STAGES)[number] | "unknown";

export const TOKEN_ID = /^nep141:[a-z0-9._-]{2,64}$/;
export const LEDGER_ACCOUNT = /^[0-9a-f]{64}$/;
