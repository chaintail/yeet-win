/**
 * Every card fixture of packages/widget is a result as the server sends it. Each one must validate against the
 * generated schema of its tool: structured output, card-only _meta, or the failure body of an error result.
 */
import { describe, expect, it } from "vitest";
import { Failure, YeetToolError, YeetValidationError, failureOf, isToolName, metaKeys, parseToolResult, tools, type ToolName } from "../src/index.js";
import { contract, contractValidator, fixtures } from "./helpers.js";

const all = fixtures();
const successes = all.filter((f) => !f.result.isError);
const failures = all.filter((f) => f.result.isError);

describe("card fixtures validate against the generated schemas", () => {
  it("there are fixtures, and each names a tool of the contract", () => {
    expect(all.length).toBeGreaterThanOrEqual(57);
    for (const f of all) expect(isToolName(f.tool), `${f.file}: ${f.tool}`).toBe(true);
  });

  it.each(successes.map((f) => [f.file, f] as const))("%s: structuredContent and _meta match its tool", (_file, f) => {
    const parsed = parseToolResult(f.tool as ToolName, f.result);
    expect(parsed.structuredContent).toEqual(f.result.structuredContent);
    expect(parsed.meta).toEqual(f.result._meta ?? {});
  });

  it.each(failures.map((f) => [f.file, f] as const))("%s: an error result with a failure the tool documents", (_file, f) => {
    const tool = f.tool as ToolName;
    const failed = failureOf(tool, f.result);
    expect(failed).not.toBeNull();
    expect(tools[tool].errors, `${f.tool} does not list ${failed!.failure.error}`).toContain(failed!.failure.error);
    expect(f.result.structuredContent).toBeUndefined();
    if (f.result._meta?.[metaKeys.failure]) expect(failed!.failureMeta).toEqual(f.result._meta[metaKeys.failure]);
    expect(() => parseToolResult(tool, f.result)).toThrow(YeetToolError);
  });

  it("every documented card-only _meta payload is seen in a fixture and typed: confirm, chart, deposit, failure", () => {
    const seen = new Set(all.flatMap((f) => Object.keys(f.result._meta ?? {})));
    expect([...seen].sort()).toEqual([metaKeys.chart, metaKeys.confirm, metaKeys.deposit, metaKeys.failure].sort());
    for (const f of successes) for (const k of Object.keys(f.result._meta ?? {})) expect(tools[f.tool as ToolName].metaKeys, `${f.file}: ${k}`).toContain(k);
  });

  it("a malformed card-only _meta payload is refused", () => {
    const basket = structuredClone(successes.find((f) => f.file === "basket.json")!);
    basket.result._meta[metaKeys.confirm].code = "short";
    expect(() => parseToolResult("yeet_propose", basket.result)).toThrow(YeetValidationError);
    const fund = structuredClone(successes.find((f) => f.file === "fund.json")!);
    fund.result._meta[metaKeys.deposit].networks[0].address = "0xnot-an-address";
    expect(() => parseToolResult("yeet_fund", fund.result)).toThrow(YeetValidationError);
  });

  it("agrees with contracts/validate.mjs on every fixture, and on every fixture with one required field removed or one unknown field added", async () => {
    const { validate } = await contractValidator();
    const c = contract();
    let mutated = 0;
    for (const f of successes) {
      const schema = c.tools[f.tool].outputSchema;
      const zod = tools[f.tool as ToolName].output;
      const body = f.result.structuredContent as Record<string, unknown>;
      expect(validate(schema, body), f.file).toEqual([]);
      expect(zod.safeParse(body).success, f.file).toBe(true);
      const variants: Record<string, unknown>[] = [{ ...body, not_in_the_contract: 1 }];
      for (const key of Object.keys(body)) {
        const { [key]: _dropped, ...rest } = body;
        variants.push(rest);
      }
      for (const v of variants) {
        mutated += 1;
        expect(zod.safeParse(v).success, `${f.file}: ${JSON.stringify(Object.keys(v))}`).toBe(validate(schema, v).length === 0);
      }
    }
    for (const f of failures) {
      const body = JSON.parse(f.result.content[0].text);
      expect(Failure.safeParse(body).success, f.file).toBe(validate(c.$defs.failure, body).length === 0);
    }
    expect(mutated).toBeGreaterThan(300);
  });
});
