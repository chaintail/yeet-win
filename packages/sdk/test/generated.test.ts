import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GENERATED_PATH, generate, pascal } from "../scripts/gen.js";
import * as sdk from "../src/index.js";
import { contract, contractText, contractValidator } from "./helpers.js";

describe("generated schemas follow contracts/yeet-tools.json", () => {
  const c = contract();
  const names = Object.keys(c.tools);

  it("src/generated.ts is what the generator writes for the current contract (run: npm run generate -w @yeet/sdk)", () => {
    expect(readFileSync(GENERATED_PATH, "utf8") === generate(contractText()), "src/generated.ts is stale").toBe(true);
  });

  it("records the hash of the contract it was generated from, the tools version and the tools hash", async () => {
    expect(sdk.CONTRACT_SHA256).toBe(createHash("sha256").update(contractText()).digest("hex"));
    expect(sdk.TOOLS_VERSION).toBe(c["x-yeet-app"].tools_version);
    expect(sdk.TOOLS_HASH).toBe((await contractValidator()).toolsHash());
  });

  it("covers every tool of the contract: 24, each with input, output and result _meta schemas", () => {
    expect(names).toHaveLength(24);
    expect(Object.keys(sdk.tools)).toEqual(names);
    const exported = sdk as Record<string, unknown>;
    for (const name of names) {
      const def = sdk.tools[name as sdk.ToolName];
      for (const suffix of ["Input", "Output", "ResultMeta"]) expect(exported[`${pascal(name)}${suffix}`], `${name} ${suffix}`).toBeDefined();
      expect(def.input).toBe(exported[`${pascal(name)}Input`]);
      expect(def.output).toBe(exported[`${pascal(name)}Output`]);
      expect(def.meta).toBe(exported[`${pascal(name)}ResultMeta`]);
    }
  });

  it("carries each tool's scope, card, visibility, annotations and error codes unchanged", () => {
    for (const name of names) {
      const t = c.tools[name];
      const def = sdk.tools[name as sdk.ToolName];
      expect({ title: def.title, priority: def.priority, scope: def.scope, card: def.card, visible: def.visible, widgetAccessible: def.widgetAccessible, annotations: def.annotations, errors: def.errors, metaKeys: def.metaKeys }).toEqual({
        title: t.title, priority: t.priority, scope: t.scope, card: t.card, visible: t.visible, widgetAccessible: t.widgetAccessible, annotations: t.annotations, errors: t.errors, metaKeys: Object.keys(t.resultMeta ?? {}),
      });
    }
    expect(sdk.scopes).toEqual(c["x-yeet-scopes"]);
    expect(sdk.scopeAliases).toEqual(c["x-yeet-scope-aliases"]);
    expect(sdk.spinTable).toEqual(c["x-yeet-spin"]);
    expect(Object.keys(sdk.cards)).toEqual(Object.keys(c["x-yeet-cards"]));
  });

  it("has one schema per $defs entry", () => {
    const exported = sdk as Record<string, unknown>;
    for (const name of Object.keys(c.$defs)) expect(exported[pascal(name)], name).toBeDefined();
  });

  it("the trade tools stay card-only and no output schema accepts a confirm code", () => {
    expect(sdk.tools.execute_trade.visible).toBe(false);
    expect(sdk.tools.submit_trade_signature.visible).toBe(false);
    expect(sdk.tools.execute_trade.scope).toBe("yeet:prepare");
    const code = "LUAOPkTEnNxnZAiF64GzUIXLZmxkxRQsVN3tbGYmhZ8";
    for (const name of names) {
      const out = sdk.tools[name as sdk.ToolName].output.safeParse({ confirm: code });
      expect(out.success, name).toBe(false);
    }
  });

  it("the generator stops on a keyword outside the contract's subset instead of dropping it", () => {
    const edited = JSON.parse(contractText());
    edited.$defs.usdc.multipleOf = 1;
    expect(() => generate(JSON.stringify(edited))).toThrow(/#\/\$defs\/usdc: keyword multipleOf/);
    const dangling = JSON.parse(contractText());
    dangling.tools.yeet_home.outputSchema.properties.usdc = { $ref: "#/$defs/nope" };
    expect(() => generate(JSON.stringify(dangling))).toThrow(/unresolved \$ref/);
  });

  it("a change to the contract changes the generated file", () => {
    const edited = JSON.parse(contractText());
    edited.tools.yeet_home.outputSchema.properties.usdc = { type: "string", maxLength: 3 };
    expect(generate(JSON.stringify(edited))).not.toBe(generate(contractText()));
  });
});
