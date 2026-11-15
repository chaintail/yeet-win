// GENERATED from contracts/yeet-tools.json by scripts/gen.ts. Do not edit by hand.
// Regenerate: npm run gen -w yeet-sdk   (test/generated.test.ts fails when this file is stale)
import { z } from "zod";
import { unique } from "./runtime.js";

/** sha256 of the contracts/yeet-tools.json this file was generated from. */
export const CONTRACT_SHA256 = "14ee485c58765efb21217e88e07dcdad11f0e29af374f25bd937b0916a7988c4";
export const CONTRACT_VERSION = "1.0.0";
/** The tool list the server advertises (`x-yeet-app.tools_version`) and the hash of its shape. */
export const TOOLS_VERSION = "tools-9";
export const TOOLS_HASH = "1eaf725b4ed7dd5d343d1633b5378d6ded953aecbff16feeb88323c6dc22b612";

// ---- $defs: the shared pieces ----

/** USDC amount as a decimal string, up to 6 decimals. */
export const Usdc = z.string().regex(new RegExp("^(0|[1-9][0-9]{0,5})(\\.[0-9]{1,6})?$"));
export type Usdc = z.infer<typeof Usdc>;

/** Token amount as a decimal string. */
export const Amount = z.string().regex(new RegExp("^(0|[1-9][0-9]{0,17})(\\.[0-9]{1,18})?$"));
export type Amount = z.infer<typeof Amount>;

/** Coin symbol from yeet_coins. */
export const CoinSymbol = z.string().regex(new RegExp("^[A-Z0-9]{2,12}$"));
export type CoinSymbol = z.infer<typeof CoinSymbol>;

export const ProposalId = z.string().regex(new RegExp("^p_[a-z0-9]{20}$"));
export type ProposalId = z.infer<typeof ProposalId>;

export const TradeId = z.string().regex(new RegExp("^t_[a-z0-9]{20}$"));
export type TradeId = z.infer<typeof TradeId>;

/** Any new id per request; repeat it to retry safely. */
export const RequestId = z.string().min(1).max(64);
export type RequestId = z.infer<typeof RequestId>;

/** UTC time, ISO 8601. */
export const Time = z.string().regex(new RegExp("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,6})?Z$"));
export type Time = z.infer<typeof Time>;

export const BaseAddress = z.string().regex(new RegExp("^0x[0-9a-fA-F]{40}$"));
export type BaseAddress = z.infer<typeof BaseAddress>;

export const SolanaAddress = z.string().regex(new RegExp("^[1-9A-HJ-NP-Za-km-z]{32,44}$"));
export type SolanaAddress = z.infer<typeof SolanaAddress>;

export const TxHash = z.string().regex(new RegExp("^(0x[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{43,90})$"));
export type TxHash = z.infer<typeof TxHash>;

export const HttpsUrl = z.string().regex(new RegExp("^https://[^\\s]{1,500}$"));
export type HttpsUrl = z.infer<typeof HttpsUrl>;

export const Direction = z.enum(["yeet", "skeet"]);
export type Direction = z.infer<typeof Direction>;

/** Swap status from NEAR Intents 1Click. */
export const SwapStatus = z.enum(["PENDING_DEPOSIT", "KNOWN_DEPOSIT_TX", "INCOMPLETE_DEPOSIT", "PROCESSING", "SUCCESS", "REFUNDED", "FAILED"]);
export type SwapStatus = z.infer<typeof SwapStatus>;

export const Warning = z.enum(["COST_HIGH", "LEG_SMALL", "BALANCE_LOW", "SIGNER_MISSING"]);
export type Warning = z.infer<typeof Warning>;

/** One-time code from the card; never shown to the model. */
export const Confirm = z.string().regex(new RegExp("^[A-Za-z0-9_-]{43}$"));
export type Confirm = z.infer<typeof Confirm>;

/** Result _meta "yeet/confirm": read by the card only. */
export const ConfirmMeta = z.strictObject({
  code: Confirm,
  expires_at: Time,
});
export type ConfirmMeta = z.infer<typeof ConfirmMeta>;

export const LegIn = z.strictObject({
  symbol: CoinSymbol,
  parts: z.int().min(0).max(99),
});
export type LegIn = z.infer<typeof LegIn>;

export const QuoteLeg = z.strictObject({
  symbol: CoinSymbol,
  parts: z.union([z.int().min(1).max(99), z.null()]),
  amount_in: Amount,
  est_out: Amount,
  est_out_usd: Usdc,
  min_out: Amount,
});
export type QuoteLeg = z.infer<typeof QuoteLeg>;

/** BUY caps of the person's XP tier, per trade and per UTC day. Sells are never capped. */
export const Limits = z.strictObject({
  tier: z.enum(["Noob", "Winner", "VIP"]),
  per_trade_usdc: Usdc,
  daily_limit_usdc: Usdc,
  left_today_usdc: Usdc,
});
export type Limits = z.infer<typeof Limits>;

/** A network one of the person’s two YEET wallets is on. */
export const Network = z.enum(["base", "solana"]);
export type Network = z.infer<typeof Network>;

/** The person’s USDC on each network and the network that pays a YEET. USDC on Base or on Solana can pay; one network pays the whole basket (never split). A null balance could not be read just now. */
export const Funding = z.strictObject({
  base_usdc: z.union([Usdc, z.null()]),
  solana_usdc: z.union([Usdc, z.null()]),
  chosen: z.union([Network, z.null()]),
});
export type Funding = z.infer<typeof Funding>;

/** Text for the assistant about this result; the card does not read it. */
export const Guidance = z.string().min(1).max(500);
export type Guidance = z.infer<typeof Guidance>;

export const Proposal = z.strictObject({
  proposal_id: ProposalId,
  revision: z.int().min(1),
  direction: Direction,
  amount_usdc: Usdc,
  legs: z.array(QuoteLeg).min(1).max(5),
  totals: z.strictObject({
    in_usd: Usdc,
    out_usd: Usdc,
    cost_pct: z.number().min(0).max(100),
    time_estimate_s: z.int().min(0),
  }),
  quoted_at: Time,
  warnings: z.array(Warning).min(0).max(4).refine(unique, "items must be unique"),
  next: z.enum(["⚡ YEET is ready in the card.", "⚡ SKEET is ready in the card."]),
  min_leg_usdc: Usdc.optional(),
  limits: Limits.optional(),
  funding: Funding.optional(),
  lands_on: Network.optional(),
  guidance: Guidance.optional(),
});
export type Proposal = z.infer<typeof Proposal>;

export const TermsStatement = z.strictObject({
  id: z.string().regex(new RegExp("^[a-z0-9_]{1,40}$")),
  text: z.string().min(1).max(200),
  url: HttpsUrl,
  required: z.boolean(),
});
export type TermsStatement = z.infer<typeof TermsStatement>;

/** The YEET terms the person accepts once per version, and where they stand. */
export const Terms = z.strictObject({
  accepted: z.boolean(),
  version: z.string().regex(new RegExp("^[0-9]{4}-[0-9]{2}-[0-9]{2}$")),
  accepted_at: z.union([Time, z.null()]).optional(),
  statements: z.array(TermsStatement).min(1).max(12),
  terms_url: HttpsUrl,
  privacy_url: HttpsUrl,
  mode: z.enum(["chat", "page"]),
  page_url: HttpsUrl.optional(),
});
export type Terms = z.infer<typeof Terms>;

export const AppRefresh = z.strictObject({
  url: HttpsUrl,
  steps: z.string().min(1).max(200),
});
export type AppRefresh = z.infer<typeof AppRefresh>;

export const Failure = z.strictObject({
  error: z.enum(["INVALID_ARGUMENT", "COIN_NOT_SUPPORTED", "PARTS_EMPTY", "AMOUNT_TOO_SMALL", "COST_TOO_HIGH", "LIMIT_EXCEEDED", "BALANCE_LOW", "WALLET_NOT_READY", "CONFIRMATION_REQUIRED", "REQUOTE_REQUIRED", "TRADING_PAUSED", "REAUTH_REQUIRED", "TEMPORARILY_UNAVAILABLE", "USERNAME_TAKEN", "USERNAME_NOT_ALLOWED", "TERMS_REQUIRED", "APP_OUTDATED"]),
  message: z.string().min(1).max(500),
  retryable: z.boolean(),
  fund_url: HttpsUrl.optional(),
  guidance: Guidance.optional(),
  terms: Terms.optional(),
  missing: z.array(z.string().regex(new RegExp("^[a-z0-9_]{1,40}$"))).max(12).optional(),
  app_refresh: AppRefresh.optional(),
});
export type Failure = z.infer<typeof Failure>;

export const Empty = z.strictObject({});
export type Empty = z.infer<typeof Empty>;

/** One sign attempt of one or more legs of a trade. */
export const AttemptId = z.string().regex(new RegExp("^[0-9a-f]{64}$"));
export type AttemptId = z.infer<typeof AttemptId>;

/** awaiting_signature: the person has not signed yet; signing: signed and on its way; awaiting_gas: signed, network fee on its way; sent: on chain; failed and not_sent: nothing moved. */
export const SendStatus = z.enum(["awaiting_signature", "signing", "awaiting_gas", "sent", "failed", "not_sent"]);
export type SendStatus = z.infer<typeof SendStatus>;

/** A Solana transaction for the person to sign as its second signer. YEET pays the network fee as the first signer. */
export const SolanaTxPayload = z.strictObject({
  transaction_base64: z.string().min(1).max(1644),
  last_valid_block_height: z.string().regex(new RegExp("^[0-9]{1,20}$")),
});
export type SolanaTxPayload = z.infer<typeof SolanaTxPayload>;

/** An EIP-1559 transaction for the person to sign (sign only, never send). Integers above 2^53 are decimal strings. */
export const EvmTxPayload = z.strictObject({
  type: z.literal("eip1559"),
  chainId: z.int().min(1),
  to: z.string().regex(new RegExp("^0x[0-9a-fA-F]{40}$")),
  value: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
  data: z.string().regex(new RegExp("^0x[0-9a-fA-F]{0,1024}$")),
  nonce: z.int().min(0),
  gas: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
  maxFeePerGas: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
  maxPriorityFeePerGas: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
});
export type EvmTxPayload = z.infer<typeof EvmTxPayload>;

/** A Base basket as one Calibur batch (EIP-7702): the person signs the batch, plus the authorization when one is set. YEET's gas wallet sends it and pays the fee. */
export const Evm7702Payload = z.strictObject({
  type: z.literal("calibur_batch"),
  typed_data: z.strictObject({
    domain: z.strictObject({
      name: z.literal("Calibur"),
      version: z.literal("1.0.0"),
      chainId: z.literal(8453),
      verifyingContract: z.string().regex(new RegExp("^0x[0-9a-fA-F]{40}$")),
      salt: z.string().regex(new RegExp("^0x[0-9a-fA-F]{64}$")),
    }),
    types: z.strictObject({
      EIP712Domain: z.array(z.union([z.strictObject({
          name: z.literal("name"),
          type: z.literal("string"),
        }), z.strictObject({
          name: z.literal("version"),
          type: z.literal("string"),
        }), z.strictObject({
          name: z.literal("chainId"),
          type: z.literal("uint256"),
        }), z.strictObject({
          name: z.literal("verifyingContract"),
          type: z.literal("address"),
        }), z.strictObject({
          name: z.literal("salt"),
          type: z.literal("bytes32"),
        })])).min(5).max(5),
      SignedBatchedCall: z.array(z.union([z.strictObject({
          name: z.literal("batchedCall"),
          type: z.literal("BatchedCall"),
        }), z.strictObject({
          name: z.literal("nonce"),
          type: z.literal("uint256"),
        }), z.strictObject({
          name: z.literal("keyHash"),
          type: z.literal("bytes32"),
        }), z.strictObject({
          name: z.literal("executor"),
          type: z.literal("address"),
        }), z.strictObject({
          name: z.literal("deadline"),
          type: z.literal("uint256"),
        })])).min(5).max(5),
      BatchedCall: z.array(z.union([z.strictObject({
          name: z.literal("calls"),
          type: z.literal("Call[]"),
        }), z.strictObject({
          name: z.literal("revertOnFailure"),
          type: z.literal("bool"),
        })])).min(2).max(2),
      Call: z.array(z.union([z.strictObject({
          name: z.literal("to"),
          type: z.literal("address"),
        }), z.strictObject({
          name: z.literal("value"),
          type: z.literal("uint256"),
        }), z.strictObject({
          name: z.literal("data"),
          type: z.literal("bytes"),
        })])).min(3).max(3),
    }),
    primary_type: z.literal("SignedBatchedCall"),
    message: z.strictObject({
      batchedCall: z.strictObject({
        calls: z.array(z.strictObject({
          to: z.string().regex(new RegExp("^0x[0-9a-fA-F]{40}$")),
          value: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
          data: z.string().regex(new RegExp("^0x[0-9a-fA-F]{136}$")),
        })).min(1).max(5),
        revertOnFailure: z.boolean(),
      }),
      nonce: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
      keyHash: z.string().regex(new RegExp("^0x[0-9a-fA-F]{64}$")),
      executor: z.string().regex(new RegExp("^0x[0-9a-fA-F]{40}$")),
      deadline: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
    }),
  }),
  authorization: z.union([z.null(), z.strictObject({
      contract: z.string().regex(new RegExp("^0x[0-9a-fA-F]{40}$")),
      chain_id: z.literal(8453),
      nonce: z.int().min(0),
    })]),
});
export type Evm7702Payload = z.infer<typeof Evm7702Payload>;

/** A ledger trade: one message for the NEAR Intents ledger that the person approves with their Solana key. No transaction: the wallet sends nothing and there is no network fee. */
export const NearIntentPayload = z.strictObject({
  standard: z.literal("raw_ed25519"),
  message: z.string().min(1).max(4000),
  message_base64: z.string().min(1).max(21336),
  signer_id: z.string().regex(new RegExp("^[0-9a-f]{64}$")),
  verifying_contract: z.literal("intents.near"),
  deadline: Time,
  gives: z.array(z.strictObject({
    token_id: z.string().min(1).max(128),
    amount_raw: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
  })).min(1).max(5),
  receives: z.array(z.strictObject({
    token_id: z.string().min(1).max(128),
    min_raw: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
  })).min(1).max(5),
});
export type NearIntentPayload = z.infer<typeof NearIntentPayload>;

/** What the person's own wallet signs for one or more legs of a trade (one signature). Sign it with the wallet named in `wallet`, sign only, never broadcast. */
export const SignRequest = z.strictObject({
  trade_id: TradeId,
  leg: z.int().min(0).max(4),
  attempt_id: AttemptId,
  kind: z.enum(["solana_tx", "evm_tx", "evm_7702", "near_intent"]),
  chain: z.enum(["sol", "base"]),
  wallet: z.string().min(32).max(44),
  payload: z.union([SolanaTxPayload, EvmTxPayload, Evm7702Payload, NearIntentPayload]),
  payload_sha256: z.string().regex(new RegExp("^[0-9a-f]{64}$")),
  expires_at: Time,
  summary: z.strictObject({
    side: z.enum(["buy", "sell"]),
    asset: CoinSymbol,
    amount_raw: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
    decimals: z.int().min(0).max(18),
    to: z.string().min(1).max(128),
  }),
  legs: z.array(z.int().min(0).max(4)).min(1).max(5).refine(unique, "items must be unique").optional(),
  leg_summaries: z.array(z.strictObject({
    leg: z.int().min(0).max(4),
    side: z.enum(["buy", "sell"]),
    asset: CoinSymbol,
    amount_raw: z.string().regex(new RegExp("^(0|[1-9][0-9]{0,77})$")),
    decimals: z.int().min(0).max(18),
    to: z.string().min(1).max(128),
  })).min(1).max(5).optional(),
});
export type SignRequest = z.infer<typeof SignRequest>;

export const SignRequests = z.array(SignRequest).min(0).max(5);
export type SignRequests = z.infer<typeof SignRequests>;

/** Why an extra spin was granted. */
export const SpinReason = z.enum(["streak_milestone", "trade_bonus"]);
export type SpinReason = z.infer<typeof SpinReason>;

/** One wheel slice: a tradable coin and the bonus XP value shown on it (base_xp is paid on top). */
export const WheelSlice = z.strictObject({
  coin: CoinSymbol,
  xp: z.int().min(0).max(1000),
});
export type WheelSlice = z.infer<typeof WheelSlice>;

/** Id of one lucky wheel (one per account and UTC day). */
export const LuckyId = z.string().regex(new RegExp("^l_[a-z0-9]{8,40}$"));
export type LuckyId = z.infer<typeof LuckyId>;

/** The lucky wheel: the coins the server picked at random for today, not by popularity; YEET amount_usdc into the landed coin for one bonus daily spin and a stamp of that coin. */
export const Lucky = z.strictObject({
  lucky_id: LuckyId,
  wheel: z.array(z.strictObject({
    coin: CoinSymbol,
  })).min(2).max(8),
  slice: z.union([z.int().min(0).max(7), z.null()]),
  amount_usdc: Usdc,
  claimed: z.boolean(),
  expires_at: Time,
});
export type Lucky = z.infer<typeof Lucky>;

/** Stamps of one coin: the card being filled now is floor(count/7)+1 with progress count % 7. */
export const StampCount = z.strictObject({
  coin: CoinSymbol,
  count: z.int().min(0),
  slots: z.int().min(1).max(50),
  card: z.int().min(1),
  progress: z.int().min(0).max(50),
  complete: z.boolean(),
});
export type StampCount = z.infer<typeof StampCount>;

/** One spin of the fair wheel (docs/FAIR-WHEEL.md). */
export const FairSpinId = z.string().regex(new RegExp("^s_[0-9a-f]{24}$"));
export type FairSpinId = z.infer<typeof FairSpinId>;

/** The fair wheel: the next spin and the SHA-256 commitment of its server seed, published before the card sends its seed; null when no spin is left. */
export const FairNext = z.union([z.strictObject({
    spin_id: FairSpinId,
    commitment: z.string().regex(new RegExp("^[0-9a-f]{64}$")),
  }), z.null()]);
export type FairNext = z.infer<typeof FairNext>;

/** XP, streak, stamps and the daily wheel of one person. */
export const XpSummary = z.strictObject({
  total: z.int().min(0),
  streak_days: z.int().min(0),
  spin_available: z.boolean(),
  next_streak_milestone: z.union([z.strictObject({
      days: z.int().min(1),
      xp: z.int().min(0).max(1000),
    }), z.null()]).optional(),
  wheel: z.array(WheelSlice).min(1).max(26).optional(),
  spins_available: z.int().min(0).max(20).optional(),
  extra_spin_reason: z.union([SpinReason, z.null()]).optional(),
  stamps: z.array(StampCount).max(64).optional(),
  sets_completed: z.int().min(0).optional(),
  fair_next: FairNext.optional(),
});
export type XpSummary = z.infer<typeof XpSummary>;

/** US dollars as a decimal string, negative for a loss. */
export const SignedUsd = z.string().regex(new RegExp("^-?(0|[1-9][0-9]{0,8})(\\.[0-9]{1,2})?$"));
export type SignedUsd = z.infer<typeof SignedUsd>;

/** Set by the card only: the build of the card that makes this call. */
export const CardBuild = z.string().regex(new RegExp("^[0-9a-f]{7,40}$"));
export type CardBuild = z.infer<typeof CardBuild>;

/** The win code: asked once, after the terms and before the first trade. */
export const Referral = z.strictObject({
  status: z.enum(["open", "applied", "skipped"]),
  code: z.union([z.string().regex(new RegExp("^[A-Z0-9]{1,16}$")), z.null()]),
  default_code: z.string().regex(new RegExp("^[A-Z0-9]{1,16}$")),
  guidance: Guidance.optional(),
});
export type Referral = z.infer<typeof Referral>;

export const Overview = z.strictObject({
  username: z.string().min(1).max(32),
  usdc: z.union([Usdc, z.null()]),
  xp: z.union([z.int().min(0), z.null()]),
  tier: z.enum(["Noob", "Winner", "VIP"]),
  streak_days: z.union([z.int().min(0), z.null()]),
  checkin_open: z.union([z.boolean(), z.null()]),
  holdings_count: z.union([z.int().min(0).max(64), z.null()]),
  top_winner: z.union([z.strictObject({
      symbol: CoinSymbol,
      pct: z.number().min(0).max(1000000),
      since: z.literal("buy"),
    }), z.null()]),
  trading: z.enum(["live", "paused"]),
  suggestions: z.array(z.strictObject({
    id: z.enum(["terms", "referral", "checkin", "holdings", "discover", "fund", "others", "username", "how", "hot", "yeet"]),
    label: z.string().min(1).max(48),
    say: z.string().min(1).max(80),
  })).min(1).max(5),
  app_refresh: AppRefresh.optional(),
  guidance: Guidance.optional(),
  terms: Terms.optional(),
  referral_open: z.boolean().optional(),
});
export type Overview = z.infer<typeof Overview>;

/** Price change in percent over the last 1 hour, 6 hours and 24 hours (1.5 is +1.5%). A window the price source does not have is null. */
export const ChangePct = z.strictObject({
  h1: z.union([z.number().min(-100).max(1000000), z.null()]),
  h6: z.union([z.number().min(-100).max(1000000), z.null()]),
  h24: z.union([z.number().min(-100).max(1000000), z.null()]),
});
export type ChangePct = z.infer<typeof ChangePct>;

/** How far a deposit to the person’s YEET deposit address is, when the server follows it. steps: the stages this account’s card shows, in order (only stages the server can really observe are listed). stage: where it is now; detected: the USDC was seen arriving at the deposit address on its network and is not in the account yet (detected_usdc and detected_tx when known); other_coin: a coin that is not USDC arrived, named in coin. arrived_usdc: the USDC that arrived, once stage is ready. No address is ever in here. */
export const DepositWatch = z.strictObject({
  steps: z.array(z.enum(["waiting", "detected", "found", "preparing", "ready"])).min(2).max(4).refine(unique, "items must be unique"),
  stage: z.enum(["waiting", "detected", "found", "preparing", "ready", "other_coin"]),
  detected_usdc: Usdc.optional(),
  detected_tx: z.string().regex(new RegExp("^(0x[0-9a-f]{64}|[1-9A-HJ-NP-Za-km-z]{64,90})$")).optional(),
  arrived_usdc: Usdc.optional(),
  coin: z.string().regex(new RegExp("^[A-Za-z0-9$.]{1,16}$")).optional(),
});
export type DepositWatch = z.infer<typeof DepositWatch>;

/** Card only (result _meta, never structuredContent or content): the connected account’s own YEET deposit addresses, one per network it can be funded on today. default is the network a first YEET spends from; the Add funds card opens on it. The model never reads an address. */
export const Deposit = z.strictObject({
  default: Network,
  networks: z.array(z.union([z.strictObject({
      network: z.literal("solana"),
      address: SolanaAddress,
    }), z.strictObject({
      network: z.literal("base"),
      address: BaseAddress,
    })])).min(1).max(2),
});
export type Deposit = z.infer<typeof Deposit>;

/** One part of how YEET handles the wallet and the keys. */
export const HowItWorksSection = z.strictObject({
  id: z.enum(["keys", "server_can", "server_cannot", "wallet", "export", "export_warning", "risk"]),
  title: z.string().min(1).max(80),
  text: z.string().min(1).max(800),
  url: HttpsUrl.optional(),
});
export type HowItWorksSection = z.infer<typeof HowItWorksSection>;

/** Security, wallet and private-key facts: who holds the keys, what the YEET server can and cannot do, and how the person exports their key. */
export const HowItWorks = z.strictObject({
  provider: z.literal("Privy"),
  custody: z.literal("non_custodial"),
  sections: z.array(HowItWorksSection).min(1).max(12),
  export_url: z.literal("https://home.privy.io/"),
});
export type HowItWorks = z.infer<typeof HowItWorks>;

/** Set by the card only: its own random seed for the fair wheel. */
export const FairClientSeed = z.string().regex(new RegExp("^[0-9A-Za-z_-]{8,64}$"));
export type FairClientSeed = z.infer<typeof FairClientSeed>;

/** The fair wheel, after the spin: the commitment, the seed behind it, the client seed and the draw they give (docs/FAIR-WHEEL.md). */
export const FairReveal = z.strictObject({
  version: z.literal("yeet-fair-1"),
  spin_id: FairSpinId,
  commitment: z.string().regex(new RegExp("^[0-9a-f]{64}$")),
  server_seed: z.string().regex(new RegExp("^[0-9a-f]{64}$")),
  client_seed: z.string().regex(new RegExp("^[0-9A-Za-z_-]{8,64}$")),
  client_seed_by: z.enum(["card", "server"]),
  coins: z.array(CoinSymbol).min(1).max(26),
  draw_xp: z.int().min(0).max(1000),
  streak_draw_xp: z.int().min(0).max(1000),
});
export type FairReveal = z.infer<typeof FairReveal>;

// ---- tools: input, structured output, card-only result _meta ----

/** yeet_overview: YEET overview. Arguments. */
export const YeetOverviewInput = z.strictObject({
  app_version: z.enum(["tools-9"]),
  card_build: CardBuild.optional(),
});
export type YeetOverviewInput = z.infer<typeof YeetOverviewInput>;
/** yeet_overview: the `structuredContent` of a successful result. */
export const YeetOverviewOutput = Overview;
export type YeetOverviewOutput = z.infer<typeof YeetOverviewOutput>;
/** yeet_overview: result `_meta`, read by the card only. */
export const YeetOverviewResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetOverviewResultMeta = z.infer<typeof YeetOverviewResultMeta>;

/** yeet_terms: YEET terms. Arguments. */
export const YeetTermsInput = z.strictObject({});
export type YeetTermsInput = z.infer<typeof YeetTermsInput>;
/** yeet_terms: the `structuredContent` of a successful result. */
export const YeetTermsOutput = z.strictObject({
  terms: Terms,
  guidance: Guidance.optional(),
});
export type YeetTermsOutput = z.infer<typeof YeetTermsOutput>;
/** yeet_terms: result `_meta`, read by the card only. */
export const YeetTermsResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetTermsResultMeta = z.infer<typeof YeetTermsResultMeta>;

/** yeet_accept_terms: Accept the YEET terms. Arguments. */
export const YeetAcceptTermsInput = z.strictObject({
  version: z.string().regex(new RegExp("^[0-9]{4}-[0-9]{2}-[0-9]{2}$")),
  confirmed: z.array(z.string().regex(new RegExp("^[a-z0-9_]{1,40}$"))).min(1).max(12).refine(unique, "items must be unique"),
  card_build: CardBuild.optional(),
});
export type YeetAcceptTermsInput = z.infer<typeof YeetAcceptTermsInput>;
/** yeet_accept_terms: the `structuredContent` of a successful result. */
export const YeetAcceptTermsOutput = z.strictObject({
  terms: Terms,
  overview: z.union([Overview, z.null()]),
  guidance: Guidance.optional(),
});
export type YeetAcceptTermsOutput = z.infer<typeof YeetAcceptTermsOutput>;
/** yeet_accept_terms: result `_meta`, read by the card only. */
export const YeetAcceptTermsResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetAcceptTermsResultMeta = z.infer<typeof YeetAcceptTermsResultMeta>;

/** yeet_how_it_works: How YEET works. Arguments. */
export const YeetHowItWorksInput = z.strictObject({});
export type YeetHowItWorksInput = z.infer<typeof YeetHowItWorksInput>;
/** yeet_how_it_works: the `structuredContent` of a successful result. */
export const YeetHowItWorksOutput = z.strictObject({
  how_it_works: HowItWorks,
  guidance: Guidance.optional(),
});
export type YeetHowItWorksOutput = z.infer<typeof YeetHowItWorksOutput>;
/** yeet_how_it_works: result `_meta`, read by the card only. */
export const YeetHowItWorksResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetHowItWorksResultMeta = z.infer<typeof YeetHowItWorksResultMeta>;

/** yeet_referral: Win code. Arguments. */
export const YeetReferralInput = z.strictObject({
  card_build: CardBuild.optional(),
});
export type YeetReferralInput = z.infer<typeof YeetReferralInput>;
/** yeet_referral: the `structuredContent` of a successful result. */
export const YeetReferralOutput = Referral;
export type YeetReferralOutput = z.infer<typeof YeetReferralOutput>;
/** yeet_referral: result `_meta`, read by the card only. */
export const YeetReferralResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetReferralResultMeta = z.infer<typeof YeetReferralResultMeta>;

/** apply_referral: Apply win code. Arguments. */
export const ApplyReferralInput = z.strictObject({
  code: z.string().min(1).max(16).regex(new RegExp("^[A-Za-z0-9]{1,16}$")).optional(),
  skip: z.boolean().optional(),
  card_build: CardBuild.optional(),
});
export type ApplyReferralInput = z.infer<typeof ApplyReferralInput>;
/** apply_referral: the `structuredContent` of a successful result. */
export const ApplyReferralOutput = Referral;
export type ApplyReferralOutput = z.infer<typeof ApplyReferralOutput>;
/** apply_referral: result `_meta`, read by the card only. */
export const ApplyReferralResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type ApplyReferralResultMeta = z.infer<typeof ApplyReferralResultMeta>;

/** yeet_home: YEET home. Arguments. */
export const YeetHomeInput = z.strictObject({
  card_build: CardBuild.optional(),
});
export type YeetHomeInput = z.infer<typeof YeetHomeInput>;
/** yeet_home: the `structuredContent` of a successful result. */
export const YeetHomeOutput = z.strictObject({
  usdc: z.union([Usdc, z.null()]),
  funding: Funding.optional(),
  ready: z.enum(["ready", "needs_signer", "needs_funds", "paused"]),
  fund_url: HttpsUrl.optional(),
  xp: z.union([XpSummary, z.null()]),
  recent_wins: z.array(z.strictObject({
    symbol: CoinSymbol,
    pct: z.number().min(-100).max(1000000),
    at: Time,
  })).min(0).max(3),
  limits: Limits.optional(),
  guidance: Guidance.optional(),
});
export type YeetHomeOutput = z.infer<typeof YeetHomeOutput>;
/** yeet_home: result `_meta`, read by the card only. */
export const YeetHomeResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetHomeResultMeta = z.infer<typeof YeetHomeResultMeta>;

/** yeet_coins: YEET coins. Arguments. */
export const YeetCoinsInput = Empty;
export type YeetCoinsInput = z.infer<typeof YeetCoinsInput>;
/** yeet_coins: the `structuredContent` of a successful result. */
export const YeetCoinsOutput = z.strictObject({
  coins: z.array(z.strictObject({
    symbol: CoinSymbol,
    name: z.string().min(1).max(64),
    kind: z.enum(["meme", "major"]),
    price_usd: z.union([Amount, z.null()]),
    change_pct: ChangePct,
  })).min(0).max(25),
  as_of: z.union([Time, z.null()]),
  limits: z.strictObject({
    min_leg_usdc: Usdc,
    max_trade_usdc: Usdc,
    max_legs: z.int().min(1).max(5),
    default_usdc: Usdc,
  }),
  guidance: Guidance.optional(),
});
export type YeetCoinsOutput = z.infer<typeof YeetCoinsOutput>;
/** yeet_coins: result `_meta`, read by the card only. */
export const YeetCoinsResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetCoinsResultMeta = z.infer<typeof YeetCoinsResultMeta>;

/** yeet_coin: YEET coin. Arguments. */
export const YeetCoinInput = z.strictObject({
  symbol: z.string().min(1).max(16),
});
export type YeetCoinInput = z.infer<typeof YeetCoinInput>;
/** yeet_coin: the `structuredContent` of a successful result. */
export const YeetCoinOutput = z.strictObject({
  symbol: CoinSymbol,
  name: z.string().min(1).max(64),
  kind: z.enum(["meme", "major"]),
  price_usd: z.union([Amount, z.null()]),
  change_pct: ChangePct,
  as_of: z.union([Time, z.null()]),
  market_cap_usd: z.union([z.number().min(0), z.null()]),
  volume_24h_usd: z.union([z.number().min(0), z.null()]),
  liquidity_usd: z.union([z.number().min(0), z.null()]),
  description: z.union([z.string().min(1).max(280), z.null()]),
  website: z.union([HttpsUrl, z.null()]),
  x: z.union([HttpsUrl, z.null()]),
  holding: z.union([z.strictObject({
      amount: Amount,
      usd: z.union([Usdc, z.null()]),
    }), z.null()]),
  limits: z.strictObject({
    min_leg_usdc: Usdc,
    max_trade_usdc: Usdc,
    max_legs: z.int().min(1).max(5),
    default_usdc: Usdc,
  }),
  suggestions: z.array(z.strictObject({
    id: z.enum(["research", "yeet", "moving"]),
    label: z.string().min(1).max(48),
    say: z.string().min(1).max(80),
  })).min(1).max(3),
  guidance: Guidance.optional(),
});
export type YeetCoinOutput = z.infer<typeof YeetCoinOutput>;
/** yeet_coin: result `_meta`, read by the card only (yeet/chart). */
export const YeetCoinResultMeta = z.looseObject({
  "yeet/chart": z.strictObject({
    points: z.array(z.number().min(0)).min(2).max(48),
  }).optional(),
  "yeet/build": CardBuild.optional(),
});
export type YeetCoinResultMeta = z.infer<typeof YeetCoinResultMeta>;

/** yeet_propose: Quote a YEET basket. Arguments. */
export const YeetProposeInput = z.strictObject({
  request_id: RequestId,
  amount_usdc: Usdc,
  legs: z.array(LegIn).min(1).max(5),
  slippage_bps: z.int().min(50).max(300).optional(),
  lucky_id: LuckyId.optional(),
  card_build: CardBuild.optional(),
});
export type YeetProposeInput = z.infer<typeof YeetProposeInput>;
/** yeet_propose: the `structuredContent` of a successful result. */
export const YeetProposeOutput = Proposal;
export type YeetProposeOutput = z.infer<typeof YeetProposeOutput>;
/** yeet_propose: result `_meta`, read by the card only (yeet/confirm). */
export const YeetProposeResultMeta = z.looseObject({
  "yeet/confirm": ConfirmMeta.optional(),
  "yeet/build": CardBuild.optional(),
});
export type YeetProposeResultMeta = z.infer<typeof YeetProposeResultMeta>;

/** yeet_quote: Refresh a YEET quote. Arguments. */
export const YeetQuoteInput = z.strictObject({
  proposal_id: ProposalId,
  legs: z.array(LegIn).min(1).max(5).optional(),
  amount_usdc: Usdc.optional(),
  card_build: CardBuild.optional(),
});
export type YeetQuoteInput = z.infer<typeof YeetQuoteInput>;
/** yeet_quote: the `structuredContent` of a successful result. */
export const YeetQuoteOutput = Proposal;
export type YeetQuoteOutput = z.infer<typeof YeetQuoteOutput>;
/** yeet_quote: result `_meta`, read by the card only (yeet/confirm). */
export const YeetQuoteResultMeta = z.looseObject({
  "yeet/confirm": ConfirmMeta.optional(),
  "yeet/build": CardBuild.optional(),
});
export type YeetQuoteResultMeta = z.infer<typeof YeetQuoteResultMeta>;

/** execute_trade: Run a confirmed trade. Arguments. */
export const ExecuteTradeInput = z.strictObject({
  proposal_id: ProposalId,
  revision: z.int().min(1),
  confirm: Confirm,
  card_build: CardBuild.optional(),
});
export type ExecuteTradeInput = z.infer<typeof ExecuteTradeInput>;
/** execute_trade: the `structuredContent` of a successful result. */
export const ExecuteTradeOutput = z.strictObject({
  trade_id: TradeId,
  proposal_id: ProposalId,
  direction: Direction,
  status: z.enum(["awaiting_signature", "submitted", "requote_required"]),
  legs: z.array(z.strictObject({
    symbol: CoinSymbol,
    deposit_address: z.string().min(1).max(128),
    tx_hash: z.union([TxHash, z.null()]),
    explorer_url: z.union([HttpsUrl, z.null()]),
    status: SendStatus,
  })).min(0).max(5),
  funded_from: Network.optional(),
  lands_on: Network.optional(),
  requote: Proposal.optional(),
  sign_requests: SignRequests.optional(),
  guidance: Guidance.optional(),
});
export type ExecuteTradeOutput = z.infer<typeof ExecuteTradeOutput>;
/** execute_trade: result `_meta`, read by the card only (yeet/confirm). */
export const ExecuteTradeResultMeta = z.looseObject({
  "yeet/confirm": ConfirmMeta.optional(),
  "yeet/build": CardBuild.optional(),
});
export type ExecuteTradeResultMeta = z.infer<typeof ExecuteTradeResultMeta>;

/** submit_trade_signature: Send a trade transfer. Arguments. */
export const SubmitTradeSignatureInput = z.strictObject({
  trade_id: TradeId,
  leg: z.int().min(0).max(4),
  attempt_id: AttemptId,
  signed: z.string().min(1).max(2048),
  card_build: CardBuild.optional(),
});
export type SubmitTradeSignatureInput = z.infer<typeof SubmitTradeSignatureInput>;
/** submit_trade_signature: the `structuredContent` of a successful result. */
export const SubmitTradeSignatureOutput = z.strictObject({
  trade_id: TradeId,
  status: z.enum(["signing", "submitted", "settling", "success", "partial", "refunded", "failed"]),
  legs: z.array(z.strictObject({
    leg: z.int().min(0).max(4),
    symbol: CoinSymbol,
    send_status: SendStatus,
    tx_hash: z.union([TxHash, z.null()]),
  })).min(1).max(5),
  funded_from: Network.optional(),
  lands_on: Network.optional(),
  sign_requests: SignRequests.optional(),
  guidance: Guidance.optional(),
});
export type SubmitTradeSignatureOutput = z.infer<typeof SubmitTradeSignatureOutput>;
/** submit_trade_signature: result `_meta`, read by the card only. */
export const SubmitTradeSignatureResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type SubmitTradeSignatureResultMeta = z.infer<typeof SubmitTradeSignatureResultMeta>;

/** trade_status: Trade status. Arguments. */
export const TradeStatusInput = z.strictObject({
  trade_id: TradeId,
  card_build: CardBuild.optional(),
});
export type TradeStatusInput = z.infer<typeof TradeStatusInput>;
/** trade_status: the `structuredContent` of a successful result. */
export const TradeStatusOutput = z.strictObject({
  trade_id: TradeId,
  direction: Direction,
  status: z.enum(["signing", "submitted", "settling", "success", "partial", "refunded", "failed"]),
  legs: z.array(z.strictObject({
    symbol: CoinSymbol,
    status: SwapStatus,
    amount_in: Amount,
    amount_out: z.union([Amount, z.null()]),
    origin_tx: z.union([TxHash, z.null()]),
    destination_tx: z.union([TxHash, z.null()]),
    refund_reason: z.union([z.string().min(1).max(200), z.null()]),
  })).min(1).max(5),
  funded_from: Network.optional(),
  lands_on: Network.optional(),
  received: z.array(z.strictObject({
    symbol: CoinSymbol,
    amount: Amount,
  })).min(0).max(5),
  updated_at: Time,
  xp_award: z.union([z.strictObject({
      points: z.int().min(0),
      total: z.int().min(0),
    }), z.null()]),
  guidance: Guidance.optional(),
});
export type TradeStatusOutput = z.infer<typeof TradeStatusOutput>;
/** trade_status: result `_meta`, read by the card only. */
export const TradeStatusResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type TradeStatusResultMeta = z.infer<typeof TradeStatusResultMeta>;

/** yeet_portfolio: YEET portfolio. Arguments. */
export const YeetPortfolioInput = z.strictObject({
  card_build: CardBuild.optional(),
});
export type YeetPortfolioInput = z.infer<typeof YeetPortfolioInput>;
/** yeet_portfolio: the `structuredContent` of a successful result. */
export const YeetPortfolioOutput = z.strictObject({
  solana: z.strictObject({
    holdings: z.array(z.strictObject({
      symbol: CoinSymbol,
      amount: Amount,
      usd: z.union([Usdc, z.null()]),
    })).min(0).max(25),
  }),
  base: z.strictObject({
    usdc: z.union([Usdc, z.null()]),
  }),
  total_usd: z.union([Usdc, z.null()]),
  priced_at: Time,
  guidance: Guidance.optional(),
});
export type YeetPortfolioOutput = z.infer<typeof YeetPortfolioOutput>;
/** yeet_portfolio: result `_meta`, read by the card only. */
export const YeetPortfolioResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetPortfolioResultMeta = z.infer<typeof YeetPortfolioResultMeta>;

/** yeet_fund: Fund your YEET account. Arguments. */
export const YeetFundInput = z.strictObject({
  method: z.enum(["crypto", "card"]).optional(),
  card_build: CardBuild.optional(),
});
export type YeetFundInput = z.infer<typeof YeetFundInput>;
/** yeet_fund: the `structuredContent` of a successful result. */
export const YeetFundOutput = z.strictObject({
  usdc: z.union([Usdc, z.null()]),
  presets: z.array(Usdc).min(1).max(6).refine(unique, "items must be unique"),
  method: z.enum(["crypto", "card"]).optional(),
  fund_url: HttpsUrl.optional(),
  methods: z.array(z.enum(["crypto", "card"])).max(2).refine(unique, "items must be unique").optional(),
  watch: DepositWatch.optional(),
  min_deposit_usdc: Usdc.optional(),
  guidance: Guidance.optional(),
});
export type YeetFundOutput = z.infer<typeof YeetFundOutput>;
/** yeet_fund: result `_meta`, read by the card only (yeet/deposit). */
export const YeetFundResultMeta = z.looseObject({
  "yeet/deposit": Deposit.optional(),
  "yeet/build": CardBuild.optional(),
});
export type YeetFundResultMeta = z.infer<typeof YeetFundResultMeta>;

/** skeet_propose: Quote a SKEET. Arguments. */
export const SkeetProposeInput = z.strictObject({
  request_id: RequestId,
  legs: z.array(z.strictObject({
    symbol: CoinSymbol,
    percent: z.int().min(1).max(100),
  })).min(1).max(5),
  card_build: CardBuild.optional(),
});
export type SkeetProposeInput = z.infer<typeof SkeetProposeInput>;
/** skeet_propose: the `structuredContent` of a successful result. */
export const SkeetProposeOutput = Proposal;
export type SkeetProposeOutput = z.infer<typeof SkeetProposeOutput>;
/** skeet_propose: result `_meta`, read by the card only (yeet/confirm). */
export const SkeetProposeResultMeta = z.looseObject({
  "yeet/confirm": ConfirmMeta.optional(),
  "yeet/build": CardBuild.optional(),
});
export type SkeetProposeResultMeta = z.infer<typeof SkeetProposeResultMeta>;

/** yeet_leaderboard: YEET leaderboard. Arguments. */
export const YeetLeaderboardInput = z.strictObject({
  board: z.enum(["xp", "week", "winners", "best_trade", "losers", "coins"]).optional(),
  window: z.enum(["today", "7d", "all"]).optional(),
  card_build: CardBuild.optional(),
});
export type YeetLeaderboardInput = z.infer<typeof YeetLeaderboardInput>;
/** yeet_leaderboard: the `structuredContent` of a successful result. */
export const YeetLeaderboardOutput = z.strictObject({
  rows: z.array(z.strictObject({
    rank: z.union([z.int().min(1), z.null()]),
    name: z.string().min(1).max(32),
    xp: z.int().min(0).optional(),
    usd: SignedUsd.optional(),
    pct: z.number().min(-100).max(1000000).optional(),
    symbol: CoinSymbol.optional(),
    people: z.int().min(0).optional(),
  })).min(0).max(50),
  me: z.strictObject({
    rank: z.union([z.int().min(1), z.null()]),
    xp: z.int().min(0),
    usd: SignedUsd.optional(),
    pct: z.number().min(-100).max(1000000).optional(),
    symbol: CoinSymbol.optional(),
  }),
  board: z.enum(["xp", "winners", "best_trade", "losers", "coins"]).optional(),
  window: z.enum(["today", "7d", "all"]).optional(),
  unit: z.enum(["xp", "usd", "pct"]).optional(),
  measure: z.string().min(1).max(240).optional(),
  guidance: Guidance.optional(),
});
export type YeetLeaderboardOutput = z.infer<typeof YeetLeaderboardOutput>;
/** yeet_leaderboard: result `_meta`, read by the card only. */
export const YeetLeaderboardResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetLeaderboardResultMeta = z.infer<typeof YeetLeaderboardResultMeta>;

/** yeet_checkin: Daily check-in. Arguments. */
export const YeetCheckinInput = z.strictObject({
  card_build: CardBuild.optional(),
});
export type YeetCheckinInput = z.infer<typeof YeetCheckinInput>;
/** yeet_checkin: the `structuredContent` of a successful result. */
export const YeetCheckinOutput = z.strictObject({
  checkin: XpSummary,
  guidance: Guidance.optional(),
});
export type YeetCheckinOutput = z.infer<typeof YeetCheckinOutput>;
/** yeet_checkin: result `_meta`, read by the card only. */
export const YeetCheckinResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetCheckinResultMeta = z.infer<typeof YeetCheckinResultMeta>;

/** daily_spin: Daily XP spin. Arguments. */
export const DailySpinInput = z.strictObject({
  card_build: CardBuild.optional(),
  spin_id: FairSpinId.optional(),
  client_seed: FairClientSeed.optional(),
});
export type DailySpinInput = z.infer<typeof DailySpinInput>;
/** daily_spin: the `structuredContent` of a successful result. */
export const DailySpinOutput = z.strictObject({
  xp_won: z.int().min(0).max(1000),
  draw_xp: z.int().min(0).max(1000),
  streak_xp: z.int().min(0).max(1000),
  total: z.int().min(0),
  streak_days: z.int().min(0),
  next_spin_at: Time,
  wheel: z.array(WheelSlice).min(2).max(26).optional(),
  slice: z.int().min(0).max(25).optional(),
  stamp: z.strictObject({
    coin: CoinSymbol,
    count_after: z.int().min(1),
    slots: z.int().min(1).max(50),
    card: z.int().min(1),
    filled: z.int().min(1).max(50),
    set_completed: z.boolean(),
  }).optional(),
  set_bonus_xp: z.int().min(0).max(1000).optional(),
  stamps: z.array(StampCount).max(64).optional(),
  sets_completed: z.int().min(0).optional(),
  spin_kind: z.enum(["daily", "extra"]).optional(),
  spin_reason: z.union([SpinReason, z.null()]).optional(),
  spins_available: z.int().min(0).max(20).optional(),
  extra_spin_reason: z.union([SpinReason, z.null()]).optional(),
  guidance: Guidance.optional(),
  fair: FairReveal.optional(),
  fair_next: FairNext.optional(),
});
export type DailySpinOutput = z.infer<typeof DailySpinOutput>;
/** daily_spin: result `_meta`, read by the card only. */
export const DailySpinResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type DailySpinResultMeta = z.infer<typeof DailySpinResultMeta>;

/** yeet_profile: YEET profile. Arguments. */
export const YeetProfileInput = z.strictObject({});
export type YeetProfileInput = z.infer<typeof YeetProfileInput>;
/** yeet_profile: the `structuredContent` of a successful result. */
export const YeetProfileOutput = z.strictObject({
  username: z.string().min(1).max(32),
  xp: z.union([z.int().min(0), z.null()]),
  tier: z.enum(["Noob", "Winner", "VIP"]),
  streak_days: z.union([z.int().min(0), z.null()]),
  guidance: Guidance.optional(),
});
export type YeetProfileOutput = z.infer<typeof YeetProfileOutput>;
/** yeet_profile: result `_meta`, read by the card only. */
export const YeetProfileResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetProfileResultMeta = z.infer<typeof YeetProfileResultMeta>;

/** yeet_set_username: Set YEET username. Arguments. */
export const YeetSetUsernameInput = z.strictObject({
  username: z.string().min(3).max(16).regex(new RegExp("^[A-Za-z0-9_]{3,16}$")),
});
export type YeetSetUsernameInput = z.infer<typeof YeetSetUsernameInput>;
/** yeet_set_username: the `structuredContent` of a successful result. */
export const YeetSetUsernameOutput = z.strictObject({
  username: z.string().min(3).max(16),
  guidance: Guidance.optional(),
});
export type YeetSetUsernameOutput = z.infer<typeof YeetSetUsernameOutput>;
/** yeet_set_username: result `_meta`, read by the card only. */
export const YeetSetUsernameResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type YeetSetUsernameResultMeta = z.infer<typeof YeetSetUsernameResultMeta>;

/** lucky_wheel: Lucky wheel. Arguments. */
export const LuckyWheelInput = z.strictObject({
  card_build: CardBuild.optional(),
});
export type LuckyWheelInput = z.infer<typeof LuckyWheelInput>;
/** lucky_wheel: the `structuredContent` of a successful result. */
export const LuckyWheelOutput = z.strictObject({
  lucky: Lucky,
  guidance: Guidance.optional(),
});
export type LuckyWheelOutput = z.infer<typeof LuckyWheelOutput>;
/** lucky_wheel: result `_meta`, read by the card only. */
export const LuckyWheelResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type LuckyWheelResultMeta = z.infer<typeof LuckyWheelResultMeta>;

/** lucky_spin: Spin the lucky wheel. Arguments. */
export const LuckySpinInput = z.strictObject({
  lucky_id: LuckyId,
  card_build: CardBuild.optional(),
});
export type LuckySpinInput = z.infer<typeof LuckySpinInput>;
/** lucky_spin: the `structuredContent` of a successful result. */
export const LuckySpinOutput = z.strictObject({
  lucky: Lucky,
  guidance: Guidance.optional(),
});
export type LuckySpinOutput = z.infer<typeof LuckySpinOutput>;
/** lucky_spin: result `_meta`, read by the card only. */
export const LuckySpinResultMeta = z.looseObject({
  "yeet/build": CardBuild.optional(),
});
export type LuckySpinResultMeta = z.infer<typeof LuckySpinResultMeta>;

/**
 * Every tool of the server. `visible`: the model can see and call it. `widgetAccessible`: the card can call it.
 * `scope`: the OAuth scope it needs. `card`: the card its result is drawn in. `errors`: the codes it may return.
 */
export const tools = {
  yeet_overview: {
    name: "yeet_overview",
    title: "YEET overview",
    priority: "P0",
    scope: "yeet:read",
    card: "overview",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","WALLET_NOT_READY","APP_OUTDATED"],
    metaKeys: [],
    input: YeetOverviewInput,
    output: YeetOverviewOutput,
    meta: YeetOverviewResultMeta,
  },
  yeet_terms: {
    name: "yeet_terms",
    title: "YEET terms",
    priority: "P0",
    scope: "yeet:read",
    card: "terms",
    visible: true,
    widgetAccessible: false,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE"],
    metaKeys: [],
    input: YeetTermsInput,
    output: YeetTermsOutput,
    meta: YeetTermsResultMeta,
  },
  yeet_accept_terms: {
    name: "yeet_accept_terms",
    title: "Accept the YEET terms",
    priority: "P0",
    scope: "yeet:write",
    card: null,
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetAcceptTermsInput,
    output: YeetAcceptTermsOutput,
    meta: YeetAcceptTermsResultMeta,
  },
  yeet_how_it_works: {
    name: "yeet_how_it_works",
    title: "How YEET works",
    priority: "P1",
    scope: "yeet:read",
    card: null,
    visible: true,
    widgetAccessible: false,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE"],
    metaKeys: [],
    input: YeetHowItWorksInput,
    output: YeetHowItWorksOutput,
    meta: YeetHowItWorksResultMeta,
  },
  yeet_referral: {
    name: "yeet_referral",
    title: "Win code",
    priority: "P1",
    scope: "yeet:read",
    card: "referral",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetReferralInput,
    output: YeetReferralOutput,
    meta: YeetReferralResultMeta,
  },
  apply_referral: {
    name: "apply_referral",
    title: "Apply win code",
    priority: "P1",
    scope: "yeet:write",
    card: "referral",
    visible: false,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: ApplyReferralInput,
    output: ApplyReferralOutput,
    meta: ApplyReferralResultMeta,
  },
  yeet_home: {
    name: "yeet_home",
    title: "YEET home",
    priority: "P0",
    scope: "yeet:read",
    card: "home",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetHomeInput,
    output: YeetHomeOutput,
    meta: YeetHomeResultMeta,
  },
  yeet_coins: {
    name: "yeet_coins",
    title: "YEET coins",
    priority: "P0",
    scope: "yeet:read",
    card: null,
    visible: true,
    widgetAccessible: false,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetCoinsInput,
    output: YeetCoinsOutput,
    meta: YeetCoinsResultMeta,
  },
  yeet_coin: {
    name: "yeet_coin",
    title: "YEET coin",
    priority: "P1",
    scope: "yeet:read",
    card: "coin",
    visible: true,
    widgetAccessible: false,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","COIN_NOT_SUPPORTED","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: ["yeet/chart"],
    input: YeetCoinInput,
    output: YeetCoinOutput,
    meta: YeetCoinResultMeta,
  },
  yeet_propose: {
    name: "yeet_propose",
    title: "Quote a YEET basket",
    priority: "P0",
    scope: "yeet:write",
    card: "basket",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","COIN_NOT_SUPPORTED","PARTS_EMPTY","AMOUNT_TOO_SMALL","COST_TOO_HIGH","LIMIT_EXCEEDED","BALANCE_LOW","WALLET_NOT_READY","TRADING_PAUSED","TERMS_REQUIRED"],
    metaKeys: ["yeet/confirm"],
    input: YeetProposeInput,
    output: YeetProposeOutput,
    meta: YeetProposeResultMeta,
  },
  yeet_quote: {
    name: "yeet_quote",
    title: "Refresh a YEET quote",
    priority: "P0",
    scope: "yeet:write",
    card: "basket",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","COIN_NOT_SUPPORTED","PARTS_EMPTY","AMOUNT_TOO_SMALL","COST_TOO_HIGH","LIMIT_EXCEEDED","BALANCE_LOW","WALLET_NOT_READY","TRADING_PAUSED","TERMS_REQUIRED"],
    metaKeys: ["yeet/confirm"],
    input: YeetQuoteInput,
    output: YeetQuoteOutput,
    meta: YeetQuoteResultMeta,
  },
  execute_trade: {
    name: "execute_trade",
    title: "Run a confirmed trade",
    priority: "P0",
    scope: "yeet:prepare",
    card: "receipt",
    visible: false,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","CONFIRMATION_REQUIRED","REQUOTE_REQUIRED","COST_TOO_HIGH","LIMIT_EXCEEDED","BALANCE_LOW","WALLET_NOT_READY","TRADING_PAUSED","TERMS_REQUIRED"],
    metaKeys: ["yeet/confirm"],
    input: ExecuteTradeInput,
    output: ExecuteTradeOutput,
    meta: ExecuteTradeResultMeta,
  },
  submit_trade_signature: {
    name: "submit_trade_signature",
    title: "Send a trade transfer",
    priority: "P0",
    scope: "yeet:prepare",
    card: "receipt",
    visible: false,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","LIMIT_EXCEEDED","TRADING_PAUSED","TERMS_REQUIRED"],
    metaKeys: [],
    input: SubmitTradeSignatureInput,
    output: SubmitTradeSignatureOutput,
    meta: SubmitTradeSignatureResultMeta,
  },
  trade_status: {
    name: "trade_status",
    title: "Trade status",
    priority: "P0",
    scope: "yeet:read",
    card: "receipt",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: TradeStatusInput,
    output: TradeStatusOutput,
    meta: TradeStatusResultMeta,
  },
  yeet_portfolio: {
    name: "yeet_portfolio",
    title: "YEET portfolio",
    priority: "P1",
    scope: "yeet:read",
    card: "portfolio",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetPortfolioInput,
    output: YeetPortfolioOutput,
    meta: YeetPortfolioResultMeta,
  },
  yeet_fund: {
    name: "yeet_fund",
    title: "Fund your YEET account",
    priority: "P0",
    scope: "yeet:read",
    card: "fund",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","WALLET_NOT_READY","TERMS_REQUIRED"],
    metaKeys: ["yeet/deposit"],
    input: YeetFundInput,
    output: YeetFundOutput,
    meta: YeetFundResultMeta,
  },
  skeet_propose: {
    name: "skeet_propose",
    title: "Quote a SKEET",
    priority: "P1",
    scope: "yeet:write",
    card: "basket",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","COIN_NOT_SUPPORTED","AMOUNT_TOO_SMALL","COST_TOO_HIGH","BALANCE_LOW","WALLET_NOT_READY","TRADING_PAUSED","TERMS_REQUIRED"],
    metaKeys: ["yeet/confirm"],
    input: SkeetProposeInput,
    output: SkeetProposeOutput,
    meta: SkeetProposeResultMeta,
  },
  yeet_leaderboard: {
    name: "yeet_leaderboard",
    title: "YEET leaderboard",
    priority: "P2",
    scope: "yeet:read",
    card: "leaderboard",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetLeaderboardInput,
    output: YeetLeaderboardOutput,
    meta: YeetLeaderboardResultMeta,
  },
  yeet_checkin: {
    name: "yeet_checkin",
    title: "Daily check-in",
    priority: "P2",
    scope: "yeet:read",
    card: "wheel",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetCheckinInput,
    output: YeetCheckinOutput,
    meta: YeetCheckinResultMeta,
  },
  daily_spin: {
    name: "daily_spin",
    title: "Daily XP spin",
    priority: "P2",
    scope: "yeet:write",
    card: "wheel",
    visible: false,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: DailySpinInput,
    output: DailySpinOutput,
    meta: DailySpinResultMeta,
  },
  yeet_profile: {
    name: "yeet_profile",
    title: "YEET profile",
    priority: "P1",
    scope: "yeet:read",
    card: null,
    visible: true,
    widgetAccessible: false,
    annotations: {"readOnlyHint":true,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","WALLET_NOT_READY","TERMS_REQUIRED"],
    metaKeys: [],
    input: YeetProfileInput,
    output: YeetProfileOutput,
    meta: YeetProfileResultMeta,
  },
  yeet_set_username: {
    name: "yeet_set_username",
    title: "Set YEET username",
    priority: "P1",
    scope: "yeet:write",
    card: null,
    visible: true,
    widgetAccessible: false,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED","USERNAME_NOT_ALLOWED","USERNAME_TAKEN"],
    metaKeys: [],
    input: YeetSetUsernameInput,
    output: YeetSetUsernameOutput,
    meta: YeetSetUsernameResultMeta,
  },
  lucky_wheel: {
    name: "lucky_wheel",
    title: "Lucky wheel",
    priority: "P2",
    scope: "yeet:read",
    card: "lucky",
    visible: true,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: LuckyWheelInput,
    output: LuckyWheelOutput,
    meta: LuckyWheelResultMeta,
  },
  lucky_spin: {
    name: "lucky_spin",
    title: "Spin the lucky wheel",
    priority: "P2",
    scope: "yeet:write",
    card: "lucky",
    visible: false,
    widgetAccessible: true,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":false},
    errors: ["INVALID_ARGUMENT","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","TERMS_REQUIRED"],
    metaKeys: [],
    input: LuckySpinInput,
    output: LuckySpinOutput,
    meta: LuckySpinResultMeta,
  },
} as const;

// ---- errors, scopes, cards ----

/** Every failure code the server returns (`$defs.failure.properties.error.enum`). */
export const ERROR_CODES = ["INVALID_ARGUMENT","COIN_NOT_SUPPORTED","PARTS_EMPTY","AMOUNT_TOO_SMALL","COST_TOO_HIGH","LIMIT_EXCEEDED","BALANCE_LOW","WALLET_NOT_READY","CONFIRMATION_REQUIRED","REQUOTE_REQUIRED","TRADING_PAUSED","REAUTH_REQUIRED","TEMPORARILY_UNAVAILABLE","USERNAME_TAKEN","USERNAME_NOT_ALLOWED","TERMS_REQUIRED","APP_OUTDATED"] as const;
/** Per code: the card's short title, its one-sentence meaning, and whether the same call may be tried again. */
export const errorCatalog = {
  "INVALID_ARGUMENT": {
    "title": "Check the request",
    "message": "A value in the request is not valid, so check the coins, parts and amount.",
    "retryable": false
  },
  "COIN_NOT_SUPPORTED": {
    "title": "Coin not available",
    "message": "One of these coins can’t be traded on YEET right now, so pick another from the coin list.",
    "retryable": false
  },
  "PARTS_EMPTY": {
    "title": "Pick at least one coin",
    "message": "Every coin is at 0 parts, so give at least one coin 1 or more parts.",
    "retryable": false
  },
  "AMOUNT_TOO_SMALL": {
    "title": "A coin gets too little",
    "message": "Each coin needs at least the minimum per coin (3 USDC), so raise the amount, give the smallest coin more parts or set it to 0.",
    "retryable": false
  },
  "COST_TOO_HIGH": {
    "title": "Fees too high right now",
    "message": "Swap costs for this basket are above the YEET limit, so try a larger amount or fewer coins.",
    "retryable": true
  },
  "LIMIT_EXCEEDED": {
    "title": "Over your limit",
    "message": "This trade would go over the per-trade or daily USDC limit.",
    "retryable": false
  },
  "BALANCE_LOW": {
    "title": "Not enough funds",
    "message": "Your YEET wallet doesn’t hold enough for this trade, so add funds or lower the amount.",
    "retryable": false
  },
  "WALLET_NOT_READY": {
    "title": "Wallet not ready",
    "message": "Your YEET wallet isn’t set up for trading yet, so finish sign-in and try again.",
    "retryable": false
  },
  "CONFIRMATION_REQUIRED": {
    "title": "Quote expired",
    "message": "That quote is old. Refresh it and try again.",
    "retryable": true
  },
  "REQUOTE_REQUIRED": {
    "title": "Price moved",
    "message": "The price moved past your minimum, so refresh the quote to see the new numbers.",
    "retryable": true
  },
  "TRADING_PAUSED": {
    "title": "Trading is paused",
    "message": "YEET has paused trading for now and your funds stay in your wallet.",
    "retryable": true
  },
  "REAUTH_REQUIRED": {
    "title": "Reconnect YEET",
    "message": "ChatGPT needs your permission again, so reconnect YEET when it asks.",
    "retryable": false
  },
  "TEMPORARILY_UNAVAILABLE": {
    "title": "Try again in a minute",
    "message": "YEET could not confirm the result. If you started a trade, check its status before trying again.",
    "retryable": true
  },
  "USERNAME_TAKEN": {
    "title": "Username taken",
    "message": "That username is taken, so pick another one.",
    "retryable": false
  },
  "USERNAME_NOT_ALLOWED": {
    "title": "Username reserved",
    "message": "That username is reserved, so pick another one.",
    "retryable": false
  },
  "TERMS_REQUIRED": {
    "title": "Accept the YEET terms",
    "message": "Accept the YEET terms in the chat to continue.",
    "retryable": false
  },
  "APP_OUTDATED": {
    "title": "Update YEET",
    "message": "Your YEET in ChatGPT is out of date. Refresh it, then start a new chat.",
    "retryable": false
  }
} as const;

/** What each OAuth scope allows. */
export const scopes = {
  "yeet:read": "See your YEET balance, coins, trades and XP.",
  "yeet:write": "Get quotes, spin the daily wheel and record what you confirm in the chat.",
  "yeet:prepare": "Prepare trades for you to confirm yourself."
} as const;
/** Older scope names the server still accepts, and the scope each stands for. */
export const scopeAliases = {
  "yeet:trade": "yeet:prepare"
} as const;
/** Result `_meta` keys. */
export const metaKeys = {
  "confirm": "yeet/confirm",
  "card": "yeet/card",
  "build": "yeet/build",
  "account": "yeet/account",
  "failure": "yeet/failure",
  "chart": "yeet/chart",
  "deposit": "yeet/deposit"
} as const;
/** Card id to its versioned template URI. */
export const cards = {
  "overview": {
    "uri": "ui://yeet/overview-v1.html",
    "title": "Welcome"
  },
  "home": {
    "uri": "ui://yeet/home-v1.html",
    "title": "YEET home"
  },
  "basket": {
    "uri": "ui://yeet/basket-v1.html",
    "title": "YEET basket"
  },
  "receipt": {
    "uri": "ui://yeet/receipt-v1.html",
    "title": "YEET receipt"
  },
  "portfolio": {
    "uri": "ui://yeet/portfolio-v1.html",
    "title": "YEET portfolio"
  },
  "leaderboard": {
    "uri": "ui://yeet/leaderboard-v1.html",
    "title": "YEET leaderboard"
  },
  "wheel": {
    "uri": "ui://yeet/wheel-v1.html",
    "title": "Daily check-in"
  },
  "lucky": {
    "uri": "ui://yeet/lucky-v1.html",
    "title": "Lucky wheel"
  },
  "fund": {
    "uri": "ui://yeet/fund-v1.html",
    "title": "Add funds"
  },
  "referral": {
    "uri": "ui://yeet/referral-v1.html",
    "title": "Win code"
  },
  "coin": {
    "uri": "ui://yeet/coin-v1.html",
    "title": "YEET coin"
  },
  "terms": {
    "uri": "ui://yeet/terms-v1.html",
    "title": "The yeet rules"
  }
} as const;
/** The daily spin's draw table. */
export const spinTable = {
  "base_xp": 5,
  "streak_bonus_xp": 25,
  "streak_draw": true,
  "parts": "xp_won = base_xp + draw_xp + streak_xp; draw_xp is one bonus_xp value; streak_xp is 0, or on a streak milestone streak_bonus_xp plus a second, independent bonus_xp draw",
  "bonus_xp": [
    0,
    2,
    5,
    7,
    9,
    12,
    15,
    19,
    24,
    31,
    40
  ],
  "bonus_weights": [
    23,
    21,
    15,
    10,
    8,
    6,
    5,
    4,
    2,
    2,
    4
  ],
  "fair_version": "yeet-fair-1"
} as const;
