import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { b58bytes, base58Decode, base58Encode, hex, u128, unb64, uncurved } from "../src/codec.js";
import { addressOfAccount, ledgerAccountOf } from "../src/sign.js";
import { formatAmount, parseAmount, tokenById, tokenBySymbol, TOKENS, USDC_BASE, USDC_SOL } from "../src/tokens.js";
import { SOLVER_ADDRESS, USER_ACCOUNT, USER_ADDRESS, SOLVER_ACCOUNT } from "./helpers.js";

describe("codec", () => {
  it("base58 round trips, leading zeros included", () => {
    for (const bytes of [Uint8Array.of(), Uint8Array.of(0), Uint8Array.of(0, 0, 1), Uint8Array.from({ length: 32 }, (_, i) => (i * 37) % 256), new Uint8Array(64).fill(255)]) {
      expect(hex(base58Decode(base58Encode(bytes)))).toBe(hex(bytes));
    }
    expect(base58Encode(new Uint8Array(32))).toBe("1".repeat(32));
    expect(() => base58Decode("0OIl")).toThrow(/base58/);
  });
  it("b58bytes and uncurved refuse another length or curve", () => {
    expect(b58bytes(USER_ADDRESS, 32)).toHaveLength(32);
    expect(() => b58bytes(USER_ADDRESS, 64)).toThrow(/64 bytes/);
    expect(() => uncurved("ed25519", `secp256k1:${USER_ADDRESS}`, 32)).toThrow(/ed25519/);
    expect(() => unb64("not base64!")).toThrow(/base64/);
  });
  it("u128 is little-endian", () => {
    expect(hex(u128(2865329513034496051232n))).toBe("20882340f05a6f549b00000000000000");
    expect(() => u128(-1n)).toThrow();
  });
});

describe("ledger accounts", () => {
  it("the account of an ed25519 key is the hex of its 32 bytes: the accounts of the public receipts", () => {
    expect(ledgerAccountOf(USER_ADDRESS)).toBe(USER_ACCOUNT);
    expect(ledgerAccountOf(SOLVER_ADDRESS)).toBe(SOLVER_ACCOUNT);
    expect(addressOfAccount(USER_ACCOUNT)).toBe(USER_ADDRESS);
    expect(() => ledgerAccountOf("0x8dc686928241e69d693a7a7a7270429e3c6c509c")).toThrow();
    expect(() => addressOfAccount("solver.near")).toThrow();
  });
});

describe("token ids", () => {
  it("the table is the router catalogue's Solana side plus Base USDC, id for id", () => {
    const catalog: { symbol: string; chain: string; assetId: string; decimals: number }[] = JSON.parse(readFileSync(fileURLToPath(new URL("../../router/src/catalog.json", import.meta.url)), "utf8"));
    const want = catalog.filter((e) => e.chain === "solana" || e.assetId === USDC_BASE).map((e) => `${e.assetId} ${e.decimals}`).sort();
    expect(TOKENS.map((t) => `${t.tokenId} ${t.decimals}`).sort()).toEqual(want);
    for (const e of catalog.filter((c) => c.chain === "solana")) expect(tokenBySymbol(e.symbol)?.tokenId).toBe(e.assetId);
    expect(new Set(TOKENS.map((t) => t.symbol)).size).toBe(TOKENS.length);
  });
  it("looks up by symbol and id", () => {
    expect(tokenBySymbol("usdc")?.tokenId).toBe(USDC_SOL);
    expect(tokenBySymbol("USDC.base")?.tokenId).toBe(USDC_BASE);
    expect(tokenById(USDC_SOL)?.symbol).toBe("USDC");
    expect(tokenBySymbol("NOPE")).toBeUndefined();
  });
  it("amounts", () => {
    expect(parseAmount("1.5", 6)).toBe(1_500_000n);
    expect(parseAmount("21.373328", 6)).toBe(21_373_328n);
    expect(() => parseAmount("1.0000001", 6)).toThrow(/decimals/);
    expect(() => parseAmount("-1", 6)).toThrow();
    expect(formatAmount(21_373_328n, 6)).toBe("21.373328");
    expect(formatAmount(3_000_000n, 6)).toBe("3");
    expect(formatAmount(0n, 6)).toBe("0");
  });
});
