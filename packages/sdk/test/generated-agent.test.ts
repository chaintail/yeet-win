import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_CONTRACT_PATH, AGENT_GENERATED_PATH, AGENT_GUIDE_PATH, agentCodeMeanings, generateAgent, pascal } from "../scripts/gen.js";
import * as sdk from "../src/index.js";

const contractText = (): string => readFileSync(AGENT_CONTRACT_PATH, "utf8");
const guideText = (): string => readFileSync(AGENT_GUIDE_PATH, "utf8");

describe("generated agent schemas follow contracts/yeet-agent-tools.json", () => {
  const c = JSON.parse(contractText()) as Record<string, any>;
  const names = Object.keys(c.tools);

  it("src/generated-agent.ts is what the generator writes for the current contract and guide (run: npm run gen -w yeet-sdk)", () => {
    expect(readFileSync(AGENT_GENERATED_PATH, "utf8") === generateAgent(contractText(), guideText()), "src/generated-agent.ts is stale").toBe(true);
  });

  it("records the contract hash, version, endpoint and default limits", () => {
    expect(sdk.AGENT_CONTRACT_SHA256).toBe(createHash("sha256").update(contractText()).digest("hex"));
    expect(sdk.AGENT_CONTRACT_VERSION).toBe(c.version);
    expect(sdk.AGENT_ENDPOINT).toEqual(c["x-yeet-endpoint"]);
    expect(sdk.AGENT_DEFAULT_LIMITS).toEqual(c["x-yeet-limits-default"]);
  });

  it("covers every agent tool with its input schema, scope and annotations", () => {
    expect(Object.keys(sdk.agentTools)).toEqual(names);
    for (const name of names) {
      const def = sdk.agentTools[name as keyof typeof sdk.agentTools];
      expect(def.input).toBe((sdk as Record<string, unknown>)[`${pascal(name)}Input`]);
      expect({ title: def.title, scope: def.scope, annotations: def.annotations }).toEqual({ title: c.tools[name].title, scope: c.tools[name].scope, annotations: c.tools[name].annotations });
    }
  });

  it("every agent code has the meaning the agent guide gives it", () => {
    expect([...sdk.AGENT_ERROR_CODES]).toEqual(c["x-yeet-errors"]);
    const meanings = agentCodeMeanings(guideText());
    for (const code of sdk.AGENT_ERROR_CODES) expect(sdk.agentErrorCatalog[code].message).toBe(meanings[code]);
    expect(sdk.agentErrorCatalog.WRONG_ROUTE.message).toMatch(/other endpoint/);
  });

  it("input schemas accept the documented calls and refuse malformed ones", () => {
    expect(sdk.AgentQuoteInput.safeParse({ side: "buy", coins: ["WIF"], amount_usdc: "3" }).success).toBe(true);
    expect(sdk.AgentQuoteInput.safeParse({ side: "sell", coins: ["WIF", "BOME"], percent: 100, account: "owner" }).success).toBe(true);
    expect(sdk.AgentQuoteInput.safeParse({ side: "buy", coins: [], amount_usdc: "3" }).success).toBe(false);
    expect(sdk.AgentQuoteInput.safeParse({ side: "buy", coins: ["WIF"], amount_usdc: 3 }).success).toBe(false);
    expect(sdk.AgentQuoteInput.safeParse({ side: "buy", coins: ["A", "B", "C", "D", "E", "F"].map((x) => x + x) }).success).toBe(false);
    expect(sdk.AgentPrepareTradeInput.safeParse({ quote_id: "p_" + "a".repeat(20), account: "someone" }).success).toBe(false);
    expect(sdk.AgentOverviewInput.safeParse({ extra: 1 }).success).toBe(false);
  });

  it("a guide that drops a code, or a contract that gains output schemas, stops the generator", () => {
    expect(() => generateAgent(contractText(), guideText().replace(/^- `WRONG_ROUTE`.*$/m, ""))).toThrow(/missing WRONG_ROUTE/);
    const edited = JSON.parse(contractText());
    edited.tools.agent_balance.outputSchema = { type: "object" };
    expect(() => generateAgent(JSON.stringify(edited), guideText())).toThrow(/outputSchema is new/);
  });
});
