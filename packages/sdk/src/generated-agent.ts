// GENERATED from contracts/yeet-agent-tools.json and apps/landing/agents.md ("### Codes") by scripts/gen.ts.
// Do not edit by hand. Regenerate: npm run gen -w yeet-sdk   (test/generated.test.ts fails when this file is stale)
import { z } from "zod";

/** sha256 of the contracts/yeet-agent-tools.json this file was generated from. */
export const AGENT_CONTRACT_SHA256 = "2b2c34d94bc23e8b1a588a9decbefdc069e958cd7bfba1cafb9828dd512923b1";
export const AGENT_CONTRACT_VERSION = "1.1.0";
/** The agent endpoint: URL, transport, sign-in and the guide. */
export const AGENT_ENDPOINT = {
  "url": "https://mcp.yeet.win",
  "transport": "streamable-http",
  "auth": "oauth2-loopback",
  "docs": "https://yeet.win/agents.md"
} as const;

// ---- $defs: the shared pieces ----

/** USDC amount as a decimal string, up to 6 decimals. */
export const AgentUsdc = z.string().regex(new RegExp("^[0-9]{1,7}(\\.[0-9]{1,6})?$"));
export type AgentUsdc = z.infer<typeof AgentUsdc>;

/** Coin symbol, e.g. WIF. */
export const AgentCoinSymbol = z.string().regex(new RegExp("^\\$?[A-Za-z0-9]{2,12}$"));
export type AgentCoinSymbol = z.infer<typeof AgentCoinSymbol>;

export const AgentQuoteId = z.string().regex(new RegExp("^p_[a-z0-9]{20}$"));
export type AgentQuoteId = z.infer<typeof AgentQuoteId>;

export const AgentTradeId = z.string().regex(new RegExp("^t_[a-z0-9]{20}$"));
export type AgentTradeId = z.infer<typeof AgentTradeId>;

/** The request_id from agent_prepare_trade or agent_return_budget. */
export const AgentRequestId = z.string().min(10).max(120);
export type AgentRequestId = z.infer<typeof AgentRequestId>;

/** ed25519 public key: "ed25519:<base58>", base58, or 64 hex. */
export const AgentPublicKey = z.string().min(32).max(120);
export type AgentPublicKey = z.infer<typeof AgentPublicKey>;

/** 64-byte ed25519 signature over the UTF-8 bytes of the message, base64 (88 characters) or hex (128 characters). */
export const AgentSignature = z.string().min(64).max(200);
export type AgentSignature = z.infer<typeof AgentSignature>;

export const AgentFailure = z.looseObject({
  error: z.string(),
  message: z.string(),
  retryable: z.boolean(),
});
export type AgentFailure = z.infer<typeof AgentFailure>;

/** Whose YEET ledger account the trade is for. agent (the default when left out): the agent's own account, funded by its budget and signed with its own key. owner: the person's own account, signed with their own YEET wallet after they approved this agent (yeet.win/agents). */
export const AgentAccount = z.enum(["owner", "agent"]);
export type AgentAccount = z.infer<typeof AgentAccount>;

// ---- tools: input (the agent contract has no output schemas) ----

/** agent_overview: YEET agent status. Arguments. */
export const AgentOverviewInput = z.strictObject({});
export type AgentOverviewInput = z.infer<typeof AgentOverviewInput>;

/** agent_how_it_works: How YEET for agents works. Arguments. */
export const AgentHowItWorksInput = z.strictObject({});
export type AgentHowItWorksInput = z.infer<typeof AgentHowItWorksInput>;

/** agent_register_key: Register agent key. Arguments. */
export const AgentRegisterKeyInput = z.strictObject({
  public_key: AgentPublicKey,
  budget_usdc: AgentUsdc,
});
export type AgentRegisterKeyInput = z.infer<typeof AgentRegisterKeyInput>;

/** agent_balance: Agent balance. Arguments. */
export const AgentBalanceInput = z.strictObject({});
export type AgentBalanceInput = z.infer<typeof AgentBalanceInput>;

/** agent_quote: Quote a trade. Arguments. */
export const AgentQuoteInput = z.strictObject({
  side: z.enum(["buy", "sell"]),
  coins: z.array(AgentCoinSymbol).min(1).max(5),
  amount_usdc: AgentUsdc.optional(),
  percent: z.int().min(1).max(100).optional(),
  account: AgentAccount.optional(),
});
export type AgentQuoteInput = z.infer<typeof AgentQuoteInput>;

/** agent_prepare_trade: Prepare a trade. Arguments. */
export const AgentPrepareTradeInput = z.strictObject({
  quote_id: AgentQuoteId,
  revision: z.int().min(1).optional(),
  account: AgentAccount.optional(),
});
export type AgentPrepareTradeInput = z.infer<typeof AgentPrepareTradeInput>;

/** agent_submit_signature: Submit a signature. Arguments. */
export const AgentSubmitSignatureInput = z.strictObject({
  request_id: AgentRequestId,
  signature: AgentSignature,
});
export type AgentSubmitSignatureInput = z.infer<typeof AgentSubmitSignatureInput>;

/** agent_trade_status: Trade status. Arguments. */
export const AgentTradeStatusInput = z.strictObject({
  trade_id: AgentTradeId,
});
export type AgentTradeStatusInput = z.infer<typeof AgentTradeStatusInput>;

/** agent_positions: Agent positions. Arguments. */
export const AgentPositionsInput = z.strictObject({});
export type AgentPositionsInput = z.infer<typeof AgentPositionsInput>;

/** agent_return_budget: Return budget. Arguments. */
export const AgentReturnBudgetInput = z.strictObject({});
export type AgentReturnBudgetInput = z.infer<typeof AgentReturnBudgetInput>;

/** Every tool of the agent endpoint. `scope`: the OAuth scope it needs. */
export const agentTools = {
  agent_overview: {
    name: "agent_overview",
    title: "YEET agent status",
    scope: "yeet:read",
    annotations: {"readOnlyHint":true},
    input: AgentOverviewInput,
  },
  agent_how_it_works: {
    name: "agent_how_it_works",
    title: "How YEET for agents works",
    scope: "yeet:read",
    annotations: {"readOnlyHint":true},
    input: AgentHowItWorksInput,
  },
  agent_register_key: {
    name: "agent_register_key",
    title: "Register agent key",
    scope: "yeet:write",
    annotations: {"readOnlyHint":false},
    input: AgentRegisterKeyInput,
  },
  agent_balance: {
    name: "agent_balance",
    title: "Agent balance",
    scope: "yeet:read",
    annotations: {"readOnlyHint":true},
    input: AgentBalanceInput,
  },
  agent_quote: {
    name: "agent_quote",
    title: "Quote a trade",
    scope: "yeet:write",
    annotations: {"readOnlyHint":false},
    input: AgentQuoteInput,
  },
  agent_prepare_trade: {
    name: "agent_prepare_trade",
    title: "Prepare a trade",
    scope: "yeet:prepare",
    annotations: {"readOnlyHint":false},
    input: AgentPrepareTradeInput,
  },
  agent_submit_signature: {
    name: "agent_submit_signature",
    title: "Submit a signature",
    scope: "yeet:prepare",
    annotations: {"readOnlyHint":false},
    input: AgentSubmitSignatureInput,
  },
  agent_trade_status: {
    name: "agent_trade_status",
    title: "Trade status",
    scope: "yeet:read",
    annotations: {"readOnlyHint":true},
    input: AgentTradeStatusInput,
  },
  agent_positions: {
    name: "agent_positions",
    title: "Agent positions",
    scope: "yeet:read",
    annotations: {"readOnlyHint":true},
    input: AgentPositionsInput,
  },
  agent_return_budget: {
    name: "agent_return_budget",
    title: "Return budget",
    scope: "yeet:write",
    annotations: {"readOnlyHint":false},
    input: AgentReturnBudgetInput,
  },
} as const;

// ---- errors, limits ----

/** Every failure code of the agent endpoint (`x-yeet-errors`). */
export const AGENT_ERROR_CODES = ["WRONG_ROUTE","AGENT_NOT_REGISTERED","AGENT_NOT_FUNDED","AGENT_KEY_INVALID","AGENT_KEY_TAKEN","AGENT_KEY_LINKED","LIMIT_EXCEEDED","QUOTE_NOT_FOUND","REQUOTE_REQUIRED","REQUEST_EXPIRED","REQUEST_CLOSED","SIGNATURE_INVALID","NOTHING_TO_RETURN","REAUTH_REQUIRED","INVALID_ARGUMENT","TEMPORARILY_UNAVAILABLE"] as const;
/** Per code: its meaning, from the agent guide. */
export const agentErrorCatalog = {
  "WRONG_ROUTE": {
    "message": "this connection belongs to the other endpoint."
  },
  "AGENT_NOT_REGISTERED": {
    "message": "way 2: call `agent_register_key` first."
  },
  "AGENT_NOT_FUNDED": {
    "message": "way 2: the budget has not landed yet. The person still has to approve `budget_url`."
  },
  "AGENT_KEY_INVALID": {
    "message": "the public key is not a valid ed25519 key."
  },
  "AGENT_KEY_TAKEN": {
    "message": "the key is linked to another connection."
  },
  "AGENT_KEY_LINKED": {
    "message": "this connection already has an active key. Return the budget first, or connect as a new agent."
  },
  "LIMIT_EXCEEDED": {
    "message": "over a per-trade, daily or budget limit."
  },
  "QUOTE_NOT_FOUND": {
    "message": "unknown `quote_id` for this agent."
  },
  "REQUOTE_REQUIRED": {
    "message": "the quote is stale. Quote again."
  },
  "REQUEST_EXPIRED": {
    "message": "`sign_before` has passed. Prepare again."
  },
  "REQUEST_CLOSED": {
    "message": "the request was already submitted or closed."
  },
  "SIGNATURE_INVALID": {
    "message": "the signature does not verify against the key of `signer_id`."
  },
  "NOTHING_TO_RETURN": {
    "message": "the balance is empty."
  },
  "REAUTH_REQUIRED": {
    "message": "the connection lacks the permission for that tool. Connect again and approve it."
  },
  "INVALID_ARGUMENT": {
    "message": "a parameter is malformed. The message names it."
  },
  "TEMPORARILY_UNAVAILABLE": {
    "message": "nothing moved. Try again in a minute."
  }
} as const;
/** The agent route's default limits (`x-yeet-limits-default`). `agent_overview` reports the values in force. */
export const AGENT_DEFAULT_LIMITS = {
  "max_trade_usdc": "10",
  "max_day_usdc": "50",
  "max_budget_usdc": "100",
  "max_coins": 5
} as const;
