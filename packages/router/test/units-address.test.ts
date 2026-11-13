import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode, isEvmAddress, isSolanaAddress, randomEvmAddress, randomSolanaAddress } from "../src/address.js";
import { splitByParts } from "../src/plan.js";
import { formatUnits, parseUnits, sumUsd } from "../src/units.js";

describe("splitByParts", () => {
  it("splits 20 USDC 6/4 exactly", () => {
    expect(splitByParts(20_000_000n, [6, 4])).toEqual([12_000_000n, 8_000_000n]);
  });

  it("gives the remainder to the largest leg", () => {
    // 10.000007 USDC over 3/3/4: floors are 3000002,3000002,4000002 (sum 10000006), remainder 1 -> the 4-part leg
    expect(splitByParts(10_000_007n, [3, 3, 4])).toEqual([3_000_002n, 3_000_002n, 4_000_003n]);
  });

  it("breaks ties for the largest leg by order", () => {
    expect(splitByParts(3n, [5, 5])).toEqual([2n, 1n]);
    expect(splitByParts(1_000_001n, [2, 4, 4])).toEqual([200_000n, 400_001n, 400_000n]);
  });

  it("splits any ratio, including sums other than 10 and coins at 0", () => {
    expect(splitByParts(20_000_000n, [3, 1, 1])).toEqual([12_000_000n, 4_000_000n, 4_000_000n]);
    expect(splitByParts(10_000_000n, [1, 2])).toEqual([3_333_333n, 6_666_667n]);
    expect(splitByParts(7_000_000n, [0, 99, 1])).toEqual([0n, 6_930_000n, 70_000n]);
  });

  it("always sums to the total", () => {
    for (let i = 0; i < 500; i++) {
      const total = BigInt(Math.floor(Math.random() * 1e12));
      const parts: number[] = [];
      const n = 1 + Math.floor(Math.random() * 5);
      for (let k = 0; k < n; k++) parts.push(Math.floor(Math.random() * 100));
      if (!parts.some((p) => p > 0)) parts[0] = 1;
      const shares = splitByParts(total, parts);
      expect(shares.reduce((a, b) => a + b, 0n)).toBe(total);
      expect(shares.every((s) => s >= 0n)).toBe(true);
    }
  });
});

describe("units", () => {
  it("parses decimal strings and numbers without float error", () => {
    expect(parseUnits("20", 6)).toBe(20_000_000n);
    expect(parseUnits("0.1", 6)).toBe(100_000n);
    expect(parseUnits(0.1, 6)).toBe(100_000n);
    expect(parseUnits("1.500000", 6)).toBe(1_500_000n);
    expect(parseUnits("123.456789", 9)).toBe(123_456_789_000n);
  });

  it("rejects bad amounts", () => {
    expect(() => parseUnits("0.0000001", 6)).toThrow(/decimal places/);
    expect(() => parseUnits("-1", 6)).toThrow();
    expect(() => parseUnits("1e3", 6)).toThrow();
    expect(() => parseUnits(1e21, 6)).toThrow(/exponent/);
    expect(() => parseUnits("abc", 6)).toThrow();
    expect(() => parseUnits("", 6)).toThrow();
  });

  it("formats smallest units", () => {
    expect(formatUnits(12_000_000n, 6)).toBe("12");
    expect(formatUnits(1n, 6)).toBe("0.000001");
    expect(formatUnits(2842313638923107260411500n, 24)).toBe("2.8423136389231072604115");
  });

  it("sums usd strings exactly", () => {
    expect(sumUsd(["24.986025000000", "73.513000000000"])).toBe("98.499025");
    expect(sumUsd(["0.1", "0.2"])).toBe("0.3");
  });
});

describe("addresses", () => {
  it("round-trips base58 including leading zero bytes", () => {
    for (let i = 0; i < 200; i++) {
      const b = randomBytes(32);
      if (i % 10 === 0) b[0] = 0;
      expect(Buffer.from(base58Decode(base58Encode(b))!)).toEqual(b);
    }
  });

  it("accepts real Solana addresses and rejects malformed ones", () => {
    expect(isSolanaAddress("G4Xr9SPQWYmkXnTB7r4tienHXYU19TYfsff7wfScjNRt")).toBe(true);
    expect(isSolanaAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")).toBe(true); // well-formed (it is a mint; plan.ts rejects it)
    expect(isSolanaAddress("11111111111111111111111111111111")).toBe(true); // system program, 32 zero bytes
    expect(isSolanaAddress("G4Xr9SPQWYmkXnTB7r4tienHXYU19TYfsff7wfScjNR0")).toBe(false); // '0' not base58
    expect(isSolanaAddress("G4Xr9SPQWYmkXnTB7r4tienHXYU19TYfsff7wfScjN")).toBe(false); // 31 bytes
    expect(isSolanaAddress("0x17602fd697f91d31fe551b26a3b12b113789477e")).toBe(false);
    expect(isSolanaAddress("")).toBe(false);
    for (let i = 0; i < 50; i++) expect(isSolanaAddress(randomSolanaAddress())).toBe(true);
  });

  it("checks EVM shape", () => {
    expect(isEvmAddress("0x17602fd697f91d31fe551b26a3b12b113789477e")).toBe(true);
    expect(isEvmAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")).toBe(true);
    expect(isEvmAddress("17602fd697f91d31fe551b26a3b12b113789477e")).toBe(false);
    expect(isEvmAddress("0x17602fd697f91d31fe551b26a3b12b113789477")).toBe(false);
    expect(isEvmAddress("0x17602fd697f91d31fe551b26a3b12b113789477g")).toBe(false);
    expect(isEvmAddress(randomEvmAddress())).toBe(true);
  });
});
