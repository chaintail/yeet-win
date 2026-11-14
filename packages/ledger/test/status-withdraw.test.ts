/** Status of a settlement and of a deposit, and the withdrawal plan, against recorded chain data. */
import { describe, expect, it } from "vitest";
import { createLedger, createNearRpc } from "../src/near.js";
import { readTxStatus } from "../src/near-tx.js";
import { createOneClick } from "../src/oneclick.js";
import { signerFromSeed } from "../src/keyfile.js";
import { verifySignedPayload } from "../src/sign.js";
import { depositStatus, readSettlement } from "../src/status.js";
import { createOmni, planWithdraw, senderShortfall, signWithdraw } from "../src/withdraw.js";
import { chainTx, fakeFetch, USER_ACCOUNT, viewOf, viewResult, WIF } from "./helpers.js";

describe("readSettlement", () => {
  it("a buy: settled, both intents executed, the coin moved to the person", () => {
    const tx = chainTx("ledger-buy");
    const s = readSettlement(tx.raw.transaction.hash, readTxStatus(tx.raw));
    expect(s.settled).toBe(true);
    expect(s.executed.map((e) => e.intentHash).sort()).toEqual(tx.executed.map((e) => e.intent_hash).sort());
    expect(s.moved.some((m) => m.to === USER_ACCOUNT && m.tokenId === WIF)).toBe(true);
  });
  it("a withdrawal: the person's balance burnt toward the bridge", () => {
    const tx = chainTx("withdraw-user");
    const s = readSettlement(tx.raw.transaction.hash, readTxStatus(tx.raw));
    expect(s.settled).toBe(true);
    expect(s.withdrawn.filter((w) => w.owner === USER_ACCOUNT).length).toBe(JSON.parse((tx.signed[0] as any).payload).intents.length);
  });
  it("a failed receipt is not settled", () => {
    const tx = chainTx("ledger-sell");
    const raw = structuredClone(tx.raw);
    raw.receipts_outcome[0].outcome.status = { Failure: { ActionError: { kind: "x" } } };
    expect(readSettlement("h", readTxStatus(raw)).settled).toBe(false);
  });
});

describe("depositStatus", () => {
  it("reads 1Click's status of a deposit address", async () => {
    const f = fakeFetch(() => ({ status: 200, body: { status: "SUCCESS", updatedAt: "2026-11-14T10:00:00Z", swapDetails: { amountIn: "1000000", amountOut: "1000000", originChainTxHashes: [{ hash: "abc" }] } } }));
    const s = await depositStatus(createOneClick({ fetch: f.fn }), "Dep1");
    expect(f.calls[0]!.url).toContain("/v0/status?depositAddress=Dep1");
    expect(s).toMatchObject({ status: "SUCCESS", amountOut: "1000000", originTxs: ["abc"] });
  });
});

describe("planWithdraw", () => {
  const onChain = JSON.parse((chainTx("withdraw-user").signed[0] as any).payload);
  const wif = onChain.intents.find((i: any) => i.token === WIF.slice(7));
  const nativeFee = JSON.parse(wif.msg).native_token_fee as string;
  const key = signerFromSeed(new Uint8Array(32).fill(7));
  function world(o: { balance: string; storage: { total: string; available: string } | null }) {
    return fakeFetch((call) => {
      if (call.url.includes("/api/v3/transfer-fee")) return { status: 200, body: { native_token_fee: nativeFee, usd_fee: 0.01 } };
      const v = viewOf(call);
      if (v?.method === "mt_batch_balance_of") return viewResult([o.balance]);
      if (v?.method === "current_salt") return viewResult("2a7d9e01");
      if (v?.method === "storage_balance_of") return viewResult(o.storage);
      if (v?.method === "required_balance_for_init_transfer") return viewResult("1000000000000000000000");
      return { status: 500, body: {} };
    });
  }
  it("builds one Omni ft_withdraw for the person's own account, signs it as raw_ed25519", async () => {
    const f = world({ balance: "6678290", storage: { total: "10", available: "10" } });
    const rpc = createNearRpc({ fetch: f.fn, retries: 0 });
    const omni = createOmni({ rpc, fetch: f.fn });
    const plan = await planWithdraw({ ledger: createLedger({ rpc }), omni, address: key.address, tokenId: WIF, amount: 6_678_290n, recipient: "3pdbUF2a37ANMsnvCHK4PdtvHCnxobF81ULE3rht8mVq", deadlineMs: Date.parse("2026-11-14T12:00:00Z"), externalId: "e1" });
    const p = JSON.parse(plan.message);
    expect(p.intents).toEqual([{ intent: "ft_withdraw", token: wif.token, receiver_id: "omni.bridge.near", amount: "6678290", msg: JSON.stringify({ recipient: "sol:3pdbUF2a37ANMsnvCHK4PdtvHCnxobF81ULE3rht8mVq", fee: "0", native_token_fee: nativeFee, external_id: "e1" }), min_gas: "37400000000000" }]);
    const signed = await signWithdraw(key, plan);
    expect(verifySignedPayload(signed).accountId).toBe(plan.account);
    const short = await senderShortfall({ omni, sender: plan.account, nativeFee: BigInt(nativeFee) });
    expect(short.registered).toBe(true);
    expect(short.short).toBe(10n ** 21n + BigInt(nativeFee) - 10n);
  });
  it("refuses more than the account holds; an unregistered sender is reported short", async () => {
    const f = world({ balance: "5", storage: null });
    const rpc = createNearRpc({ fetch: f.fn, retries: 0 });
    const omni = createOmni({ rpc, fetch: f.fn });
    await expect(planWithdraw({ ledger: createLedger({ rpc }), omni, address: key.address, tokenId: WIF, amount: 6n, recipient: "3pdbUF2a37ANMsnvCHK4PdtvHCnxobF81ULE3rht8mVq", deadlineMs: Date.now() + 60_000 })).rejects.toThrow(/less than/);
    expect((await senderShortfall({ omni, sender: "a".repeat(64), nativeFee: 1n })).registered).toBe(false);
  });
});
