/**
 * Token ids inside the ledger for the assets the route uses. A balance in `intents.near` is keyed by
 * `nep141:<token contract>`; the Solana coins are the bridged `sol-<hex of the mint>.omft.near` tokens. The table is
 * the Solana side of the router's catalogue plus Base USDC (test/tokens.test.ts holds the two equal).
 */
export interface LedgerToken {
  symbol: string;
  tokenId: string;
  decimals: number;
  /** The network the token came from. */
  chain: "solana" | "base";
}

export const USDC_SOL = "nep141:sol-5ce3bf3a31af18be40ba30f721101b4341690186.omft.near";
export const USDC_BASE = "nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near";

export const TOKENS: readonly LedgerToken[] = Object.freeze([
  { symbol: "USDC", tokenId: USDC_SOL, decimals: 6, chain: "solana" },
  { symbol: "USDC.base", tokenId: USDC_BASE, decimals: 6, chain: "base" },
  { symbol: "SOL", tokenId: "nep141:sol.omft.near", decimals: 9, chain: "solana" },
  { symbol: "WIF", tokenId: "nep141:sol-b9c68f94ec8fd160137af8cdfe5e61cd68e2afba.omft.near", decimals: 6, chain: "solana" },
  { symbol: "BOME", tokenId: "nep141:sol-57d087fd8c460f612f8701f5499ad8b2eec5ab68.omft.near", decimals: 6, chain: "solana" },
  { symbol: "TRUMP", tokenId: "nep141:sol-c58e6539c2f2e097c251f8edf11f9c03e581f8d4.omft.near", decimals: 6, chain: "solana" },
  { symbol: "PENGU", tokenId: "nep141:sol-0xaad74c68eecfc9f8c5bdcea614f6167048c795ef.omdep.near", decimals: 6, chain: "solana" },
  { symbol: "MELANIA", tokenId: "nep141:sol-d600e625449a4d9380eaf5e3265e54c90d34e260.omft.near", decimals: 6, chain: "solana" },
  { symbol: "SPX", tokenId: "nep141:sol-c634d063ceff771aff0c972ec396fd915a6bbd0e.omft.near", decimals: 8, chain: "solana" },
  { symbol: "TURBO", tokenId: "nep141:sol-df27d7abcc1c656d4ac3b1399bbfbba1994e6d8c.omft.near", decimals: 8, chain: "solana" },
  { symbol: "LOUD", tokenId: "nep141:sol-bb27241c87aa401cc963c360c175dd7ca7035873.omft.near", decimals: 6, chain: "solana" },
  { symbol: "NEARKAT", tokenId: "nep141:sol-0x4629c2e57ccb57f0a21e04f5b5449ef251932cec.omdep.near", decimals: 6, chain: "solana" },
]);

/** The token of a symbol (case-insensitive), or undefined. */
export const tokenBySymbol = (symbol: string): LedgerToken | undefined => TOKENS.find((t) => t.symbol.toLowerCase() === String(symbol).toLowerCase());
/** The token of a ledger token id, or undefined. */
export const tokenById = (tokenId: string): LedgerToken | undefined => TOKENS.find((t) => t.tokenId === tokenId);

/** "1.5" with 6 decimals -> 1500000n. Refuses more fractional digits than the token has. */
export function parseAmount(text: string, decimals: number): bigint {
  const m = /^(\d{1,30})(?:\.(\d+))?$/.exec(String(text).trim());
  if (!m) throw new Error(`not an amount: ${text}`);
  const frac = m[2] ?? "";
  if (frac.length > decimals) throw new Error(`${text} has more than ${decimals} decimals`);
  return BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}
/** 1500000n with 6 decimals -> "1.5". */
export function formatAmount(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${v / base}${frac ? `.${frac}` : ""}`;
}
