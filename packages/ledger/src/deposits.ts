/**
 * Funding a ledger account: the person's permanent deposit addresses, and the keyless one-time address.
 *
 * PERMANENT. One address set per ledger account, made once through 1Click ("reusable deposit addresses",
 * https://docs.near-intents.org/integration/distribution-channels/1click-api/reusable-deposit-addresses.md): an
 * `ANY_INPUT` quote from `1cs_v1:any` to `1cs_v1:original`, `depositType`, `recipientType` and `refundType` all
 * `INTENTS`, deadline 2038-01-01. Whatever is sent to one of its addresses is credited, as the coin it is, to the
 * quote's recipient inside `intents.near`. Recipient and refund account are ALWAYS the account itself.
 * Making a set needs a 1Click partner key, which the caller hands to createOneClick(); this module never reads one.
 * Never made twice: before any create the partner key's own sets are listed and a set that already names the account
 * is taken over, after 1Click's own record of its request is checked to be this one. A create answered HTTP 400 (two
 * creates overlapped) is followed by one more listing and never by a second create.
 *
 * ONE-TIME. A committed same-asset quote without any key: an address on the origin network that is valid until the
 * quote's deadline and credits the ledger account once.
 */
import { LEDGER_ACCOUNT, TOKEN_ID } from "./constants.js";
import type { OneClick, QuoteRequest } from "./oneclick.js";

export const SET_DEADLINE = "2038-01-01T00:00:00.000Z";
export const ANY_ASSET = "1cs_v1:any";
export const SAME_ASSET = "1cs_v1:original";

export interface ChainAddress {
  blockchain: string;
  address: string;
  memo?: string | null;
}
export interface DepositSet {
  /** The ledger account every deposit is credited to. */
  account: string;
  /** One entry per network, as 1Click answered. */
  addresses: ChainAddress[];
  /** 1Click's own account of the set inside the ledger (what `GET /v0/status` is asked with). */
  internal: string;
  correlationId: string | null;
  createdAt: string | null;
  /** `created` by this call, or `adopted`: it existed and was taken over. */
  source: "created" | "adopted";
}

/** The one request a set is made with. `account` is the person's own ledger account, on both sides. */
export function depositSetRequest(account: string): QuoteRequest {
  if (!LEDGER_ACCOUNT.test(account)) throw new Error("the ledger account is 64 hex characters");
  return { dry: false, swapType: "ANY_INPUT", originAsset: ANY_ASSET, depositType: "INTENTS", destinationAsset: SAME_ASSET, amount: "0", slippageTolerance: 50, recipient: account, recipientType: "INTENTS", refundTo: account, refundType: "INTENTS", deadline: SET_DEADLINE };
}

type Listed = Omit<DepositSet, "source" | "account">;
/** A listed or created set, in one shape, when it is a reusable set for exactly `account`; else null. */
function setFor(account: string, a: any): Listed | null {
  if (a?.recipient !== account || a?.refundTo !== account || a?.originAsset !== ANY_ASSET || a?.destinationAsset !== SAME_ASSET) return null;
  const list = a.chainDepositAddresses;
  if (!Array.isArray(list) || !list.length || list.length > 200 || typeof a.depositAddress !== "string" || !a.depositAddress || a.depositAddress.length > 128) return null;
  return { addresses: list, internal: a.depositAddress, correlationId: typeof a.correlationId === "string" ? a.correlationId.slice(0, 80) : null, createdAt: a.createdAt ?? null };
}
/** The request 1Click states for a set: it must be the one made here, for `account`, on both sides, inside the ledger. */
export function requestIsOurs(account: string, r: any): boolean {
  return (
    !!r && r.swapType === "ANY_INPUT" && r.originAsset === ANY_ASSET && r.destinationAsset === SAME_ASSET && r.recipient === account && r.refundTo === account &&
    r.recipientType === "INTENTS" && r.refundType === "INTENTS" && r.depositType === "INTENTS" && r.deadline === SET_DEADLINE && (!Array.isArray(r.appFees) || !r.appFees.length)
  );
}

/** Every reusable set the partner key has made for `account`, oldest first, all pages. null: the list could not be read. */
export async function listDepositSets(client: OneClick, account: string): Promise<Listed[] | null> {
  if (!client.authenticated) throw new Error("listing deposit address sets needs a 1Click partner key");
  const found: Listed[] = [];
  let path: string | null = "/v0/quotes?filter[swapType]=ANY_INPUT&page[size]=500";
  for (let page = 0; page < 40 && path; page++) {
    const r = await client.raw("GET", path);
    if (r.status !== 200 || !Array.isArray(r.json?.data)) return null;
    for (const item of r.json.data) {
      const s = setFor(account, item?.attributes ?? {});
      if (s) found.push(s);
    }
    const next: unknown = r.json.links?.next;
    path = typeof next === "string" && next.startsWith("/v0/quotes?") ? next : null;
    if (page === 39 && path) return null;
  }
  return found.sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
}

export type EnsureResult = { ok: true; set: DepositSet } | { ok: false; why: string };

/**
 * The permanent address set of `account`: the existing one when the key already made it, else a new one (only with
 * `create: true`). Never makes a second set, never throws on an API failure.
 */
export async function ensureDepositSet(o: { client: OneClick; account: string; create?: boolean }): Promise<EnsureResult> {
  const { client, account } = o;
  if (!LEDGER_ACCOUNT.test(account)) return { ok: false, why: "the ledger account is 64 hex characters" };
  if (!client.authenticated) return { ok: false, why: "no partner key" };

  /** A set found in the list is taken over only when 1Click's own record of its request is ours for this account. */
  async function adopt(set: Listed): Promise<EnsureResult> {
    const r = await client.raw("GET", `/v0/status?${new URLSearchParams({ depositAddress: set.internal })}`);
    if (r.status !== 200) return { ok: false, why: `status of the listed set: HTTP ${r.status} ${r.message}`.trim() };
    if (!requestIsOurs(account, r.json?.quoteResponse?.quoteRequest) || r.json?.quoteResponse?.quote?.depositAddress !== set.internal) return { ok: false, why: "the listed set was not made with this request for this account" };
    return { ok: true, set: { ...set, account, correlationId: set.correlationId ?? r.json?.correlationId ?? null, source: "adopted" } };
  }

  const listed = await listDepositSets(client, account);
  if (listed === null) return { ok: false, why: "the list of sets could not be read" };
  if (listed.length) return adopt(listed[0]!);
  if (!o.create) return { ok: false, why: "no set exists for this account yet" };

  const r = await client.raw("POST", "/v0/quote", depositSetRequest(account));
  if (r.status === 200 || r.status === 201) {
    const q = r.json?.quote ?? {};
    const req = r.json?.quoteRequest;
    // 1Click repeats the request it took: it must be ours. When it repeats none, the set is still read from its status.
    if (req !== undefined && !requestIsOurs(account, req)) return { ok: false, why: "the answer names another request than ours" };
    const set = setFor(account, { recipient: account, refundTo: account, originAsset: ANY_ASSET, destinationAsset: SAME_ASSET, chainDepositAddresses: q.chainDepositAddresses, depositAddress: q.depositAddress, correlationId: r.json?.correlationId });
    if (!set) return { ok: false, why: "the answer carries no address set" };
    if (req === undefined) return adopt(set);
    return { ok: true, set: { ...set, account, source: "created" } };
  }
  if (r.status === 400) {
    // two creates overlapped: the set that exists is the one to use; never a second create
    const again = await listDepositSets(client, account);
    if (again?.length) return adopt(again[0]!);
    return { ok: false, why: `create: HTTP 400 ${r.message}`.trim() };
  }
  return { ok: false, why: r.status ? `create: HTTP ${r.status} ${r.message}`.trim() : `create: ${r.message} (outcome unknown)` };
}

/** Network name -> [1Click blockchain name, the address shape]. */
const NETWORKS: Record<string, [string, RegExp]> = { solana: ["sol", /^[1-9A-HJ-NP-Za-km-z]{32,44}$/], base: ["base", /^0x[0-9a-fA-F]{40}$/] };
/**
 * The addresses of a set that are safe to show a person, in `allowed` order: exactly one entry for the network, of
 * that network's address shape, with no memo of any kind. Anything else is never offered.
 */
export function shownAddresses(addresses: ChainAddress[], allowed: string[] = ["solana"]): { network: string; address: string }[] {
  const list = Array.isArray(addresses) ? addresses : [];
  const out: { network: string; address: string }[] = [];
  for (const n of allowed) {
    const d = Object.hasOwn(NETWORKS, n) ? NETWORKS[n]! : null;
    if (!d || out.some((x) => x.network === n)) continue;
    const hits = list.filter((e) => e && typeof e === "object" && e.blockchain === d[0]);
    if (hits.length !== 1) continue;
    const e = hits[0]!;
    if ((e.memo !== undefined && e.memo !== null && e.memo !== "") || typeof e.address !== "string" || !d[1].test(e.address)) continue;
    out.push({ network: n, address: e.address });
  }
  return out;
}

export interface OneTimeDeposit {
  /** The address on the origin network to send exactly `amountIn` to, before `deadline`. */
  depositAddress: string;
  amountIn: string;
  amountOut: string;
  minAmountOut: string;
  deadline: string;
  correlationId: string | null;
  account: string;
}
/**
 * The keyless one-time variant: a committed 1Click quote, the same asset in and out, paid on the origin network and
 * credited to `account` inside the ledger. Asking commits nothing; the address is valid until the quote's deadline.
 * `refundTo` is the sender's address on the origin network.
 */
export async function oneTimeDeposit(o: { client: OneClick; tokenId: string; amount: bigint; account: string; refundTo: string; slippageBps?: number; now?: () => number }): Promise<OneTimeDeposit> {
  if (!LEDGER_ACCOUNT.test(o.account)) throw new Error("the ledger account is 64 hex characters");
  if (!TOKEN_ID.test(o.tokenId)) throw new Error("token id must be nep141:<contract>");
  if (o.amount <= 0n) throw new Error("the amount must be positive");
  const deadline = new Date((o.now ?? Date.now)() + 30 * 60_000).toISOString();
  const r = await o.client.quote({ dry: false, swapType: "EXACT_INPUT", slippageTolerance: o.slippageBps ?? 100, originAsset: o.tokenId, depositType: "ORIGIN_CHAIN", destinationAsset: o.tokenId, amount: o.amount.toString(), refundTo: o.refundTo, refundType: "ORIGIN_CHAIN", recipient: o.account, recipientType: "INTENTS", deadline });
  const q = r.quote;
  if (!q.depositAddress) throw new Error("1Click returned no deposit address");
  if (q.depositMemo) throw new Error("1Click asked for a deposit memo; not supported here");
  if (q.amountIn !== o.amount.toString()) throw new Error("1Click quote amountIn differs from the request");
  if (q.depositAddress === o.refundTo) throw new Error("the deposit address is the sender itself");
  return { depositAddress: q.depositAddress, amountIn: q.amountIn, amountOut: q.amountOut, minAmountOut: q.minAmountOut, deadline: q.deadline ?? deadline, correlationId: r.correlationId ?? null, account: o.account };
}
