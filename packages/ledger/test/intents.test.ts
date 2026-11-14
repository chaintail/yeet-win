/**
 * The fee arithmetic and the person's side of a trade, held against the receipts this repository publishes and
 * against what the chain recorded for the same trades (test/fixtures/near-tx-*.json).
 */
import { describe, expect, it } from "vitest";
import { contractOf, feeCeil, giveFor, OMNI_BRIDGE, omniWithdrawToSolana, payloadString, poaWithdraw, receivedFor, tokenDiff, transferIntent } from "../src/intents.js";
import { BOME, chainTx, receiptLines, TRUMP, USDC, USER_ACCOUNT, USER_ADDRESS, WIF } from "./helpers.js";

const FEE = 1; // the ledger's fee in pips, as `fee` answers on mainnet
const TOKEN: Record<string, string> = { WIF, BOME, TRUMP };

describe("fee arithmetic", () => {
  it("the contract takes ceil(amount * pips / 1e6) from what is given", () => {
    expect(feeCeil(3_000_000n, 1)).toBe(3n);
    expect(feeCeil(1n, 1)).toBe(1n);
    expect(feeCeil(1_000_000n, 1)).toBe(1n);
    expect(feeCeil(1_000_001n, 1)).toBe(2n);
    expect(receivedFor(3_000_000n, 1)).toBe(2_999_997n);
    expect(feeCeil(5n, 0)).toBe(0n);
  });
  it("giveFor is the smallest amount whose counterparty receives exactly the wanted one", () => {
    for (const fee of [0, 1, 3, 100, 2500]) {
      for (const want of [1n, 2n, 999n, 999_999n, 1_000_000n, 1_000_001n, 21_174_196n, 1_721_210_595n, 10n ** 18n + 7n]) {
        const g = giveFor(want, fee);
        expect(receivedFor(g, fee)).toBe(want);
        if (g > 1n) expect(receivedFor(g - 1n, fee)).toBeLessThan(want);
      }
    }
    expect(() => giveFor(0n, 1)).toThrow();
  });


describe("intent builders", () => {
  it("token_diff: sorted keys, string amounts, nothing else", () => {
    const it0 = tokenDiff({ [WIF]: 21_174_196n, [USDC]: -3_000_000n });
    expect(JSON.stringify(it0)).toBe(`{"intent":"token_diff","diff":{"${USDC}":"-3000000","${WIF}":"21174196"}}`);
    expect(() => tokenDiff({})).toThrow();
    expect(() => tokenDiff({ "usdc.near": 1n })).toThrow(/nep141/);
    expect(() => tokenDiff({ [USDC]: 0n })).toThrow(/zero/);
  });
  it("transfer: a positive amount to an account id", () => {
    expect(transferIntent({ receiverId: USER_ACCOUNT, tokens: { [WIF]: 199_132n } })).toEqual({ intent: "transfer", receiver_id: USER_ACCOUNT, tokens: { [WIF]: "199132" } });
    expect(() => transferIntent({ receiverId: "Not An Account", tokens: { [WIF]: 1n } })).toThrow(/account/);
    expect(() => transferIntent({ receiverId: USER_ACCOUNT, tokens: { [WIF]: 0n } })).toThrow(/positive/);
    expect(() => transferIntent({ receiverId: USER_ACCOUNT, tokens: {} })).toThrow();
  });
});
});

describe("the person's buy, against docs/receipts/intents-live/06-jit-buy-inside.jsonl and its settlement on chain", () => {
  const lines = receiptLines("intents-live/06-jit-buy-inside.jsonl");
  const signedStep = lines.find((l) => l.stage === "user_signed");
  const tx = chainTx("spike-buy");

  it("the receipt and the fixture are the same trade", () => {
    expect(tx.executed.map((e) => e.intent_hash)).toContain(signedStep.user_intent_hash);
  });
  it("the person signs for each quote's minimum less the ledger fee", () => {
    expect(signedStep.legs.map((l: any) => receivedFor(l.min_out, FEE).toString())).toEqual(signedStep.legs.map((l: any) => l.user_signs_for_at_least));
  });
  it("one token_diff, nothing else: the payload the chain executed", () => {
    const user = JSON.parse((tx.signed[1] as any).payload);
    const diff: Record<string, bigint> = { [USDC]: -(signedStep.legs.reduce((a: bigint, l: any) => a + BigInt(l.usdc_in), 0n) as bigint) };
    for (const l of signedStep.legs) diff[TOKEN[l.symbol]!] = BigInt(l.user_signs_for_at_least);
    expect(user.intents).toEqual([tokenDiff(diff)]);
    expect(payloadString({ signerId: USER_ACCOUNT, deadline: user.deadline, nonce: user.nonce, intents: [tokenDiff(diff)] })).toBe((tx.signed[1] as any).payload);
  });
});

describe("the person's sell, against docs/receipts/intents-live/07-jit-sell.jsonl", () => {
  it("gives the coin, receives at least the floor in USDC, in one token_diff", () => {
    const sim = receiptLines("intents-live/07-jit-sell.jsonl").find((l) => l.stage === "simulated");
    const user = JSON.parse((chainTx("spike-sell").signed[1] as any).payload);
    expect(user.intents).toEqual([tokenDiff({ [WIF]: -BigInt(sim.user_gives), [USDC]: BigInt(sim.user_signs_for_at_least) })]);
    // the counterparty holds the coin less the ledger fee: that is what is priced
    expect(receivedFor(sim.user_gives, FEE).toString()).toBe(sim.solver_unloads);
  });
});

describe("withdrawal to Solana, against the user withdrawal in docs/receipts/intents-live/12-withdraw-all-user.jsonl", () => {
  const tx = chainTx("withdraw-user");
  const signed = tx.signed[0] as any;
  const onChain = JSON.parse(signed.payload);
  it("the receipt and the fixture are the same transaction", () => {
    const result = receiptLines("intents-live/12-withdraw-all-user.jsonl").find((l) => l.stage === "result");
    expect(tx.raw.transaction.hash).toBe(result.tx_hash);
    expect(onChain.signer_id).toBe(USER_ACCOUNT);
  });
  it("the Omni ft_withdraw builder writes the payload the chain executed, byte for byte", () => {
    const intents = onChain.intents.map((i: any) => {
      const m = JSON.parse(i.msg);
      return omniWithdrawToSolana({ tokenId: `nep141:${i.token}`, amount: i.amount, recipient: USER_ADDRESS, nativeFee: m.native_token_fee, externalId: m.external_id });
    });
    expect(payloadString({ signerId: USER_ACCOUNT, deadline: onChain.deadline, nonce: onChain.nonce, intents })).toBe(signed.payload);
    expect(intents.every((i: any) => i.receiver_id === OMNI_BRIDGE)).toBe(true);
  });
  it("refuses a bad recipient, amount or id", () => {
    const ok = { tokenId: WIF, amount: 1n, recipient: USER_ADDRESS, nativeFee: 1n, externalId: "x" };
    expect(() => omniWithdrawToSolana({ ...ok, recipient: "not-base58!" })).toThrow();
    expect(() => omniWithdrawToSolana({ ...ok, amount: 0n })).toThrow(/positive/);
    expect(() => omniWithdrawToSolana({ ...ok, externalId: "" })).toThrow(/external_id/);
    expect(() => contractOf("wif")).toThrow(/nep141/);
  });
  it("PoA withdrawal: memo WITHDRAW_TO, only for omft tokens", () => {
    expect(poaWithdraw({ tokenId: USDC, amount: 5n, address: USER_ADDRESS })).toMatchObject({ intent: "ft_withdraw", receiver_id: contractOf(USDC), memo: `WITHDRAW_TO:${USER_ADDRESS}` });
    expect(() => poaWithdraw({ tokenId: "nep141:wrap.near", amount: 5n, address: USER_ADDRESS })).toThrow(/PoA/);
  });
});
