/**
 * Opt-in: RUN_LIVE=1 npx vitest run test/live.test.ts   (npm run test:live -w @yeet/sdk)
 * Reads the public surface of https://chatgpt.yeet.win only: no token, no account, nothing is written.
 * A test is skipped, not failed, when the network cannot be reached.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_BASE_URL, YeetAuthError, YeetError, createYeetClient, scopes } from "../src/index.js";

/** Runs `fn`; a failure to reach the network at all (not an HTTP answer) skips the test. */
async function reach<T>(skip: (note?: string) => never, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof YeetError) throw e;
    if (e instanceof TypeError || (e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name))) return skip(`network not reachable: ${e.message}`);
    throw e;
  }
}

describe.runIf(process.env.RUN_LIVE === "1")("YEET server live (public endpoints only; skipped unless RUN_LIVE=1, needs network)", () => {
  const client = createYeetClient({ baseUrl: DEFAULT_BASE_URL, timeoutMs: 15_000 });

  it("GET /version validates: commits, trading state, limits and the three tiers", async ({ skip }) => {
    const v = await reach(skip, () => client.getVersion());
    expect(v.service).toBe("yeet");
    expect(v.limits.tiers.map((t) => t.name)).toEqual(["Noob", "Winner", "VIP"]);
    expect(v.limits.tiers[0]!.min_xp).toBe(0);
  }, 30_000);

  it("an MCP initialize without sign-in gets the documented 401, and the metadata it points to advertises the YEET scopes", async ({ skip }) => {
    const err = await reach(skip, () => client.initialize().then(() => null, (e: unknown) => { if (e instanceof YeetAuthError) return e; throw e; }));
    expect(err, "initialize without a token was accepted").toBeInstanceOf(YeetAuthError);
    expect(err!.status).toBe(401);
    expect(err!.resourceMetadataUrl).toBe(`${DEFAULT_BASE_URL}/.well-known/oauth-protected-resource`);
    const meta = await reach(skip, () => client.getProtectedResource());
    expect(meta.resource).toBe(DEFAULT_BASE_URL);
    expect(meta.scopes_supported).toEqual(expect.arrayContaining(Object.keys(scopes)));
    expect(meta.scopes_supported).toContain("yeet:prepare");
  }, 30_000);
});
