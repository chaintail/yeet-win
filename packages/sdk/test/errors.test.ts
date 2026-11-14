import { describe, expect, it } from "vitest";
import { ERROR_CODES, FailureMeta, YeetErrorCode, YeetToolError, YeetValidationError, describeError, errorCatalog, failureOf, isYeetErrorCode, parseToolResult, tools, type ToolName } from "../src/index.js";
import { contract, fixture, fixtures } from "./helpers.js";

describe("error model", () => {
  const c = contract();

  it("the codes are exactly the contract's failure enum and error catalogue", () => {
    expect([...ERROR_CODES]).toEqual(c.$defs.failure.properties.error.enum);
    expect(errorCatalog).toEqual(c["x-yeet-errors"]);
    expect(YeetErrorCode.options).toHaveLength(17);
    expect(isYeetErrorCode("BALANCE_LOW")).toBe(true);
    expect(isYeetErrorCode("NOT_A_CODE")).toBe(false);
  });

  it("every code has a fixture named after it, and no fixture carries a code outside the union", () => {
    const named = fixtures().filter((f) => f.file.startsWith("error-")).map((f) => f.file.slice(6, -5));
    expect(named.sort()).toEqual([...ERROR_CODES].sort());
    for (const f of fixtures().filter((x) => x.result.isError)) {
      const code = failureOf(f.tool as ToolName, f.result)!.failure.error;
      expect(ERROR_CODES).toContain(code);
      if (f.file.startsWith("error-")) expect(code).toBe(f.file.slice(6, -5));
    }
  });

  it("describeError gives the documented meaning and the tools that may return the code", () => {
    const low = describeError("BALANCE_LOW");
    expect(low).toMatchObject({ code: "BALANCE_LOW", title: "Not enough funds", retryable: false });
    expect(low.tools).toEqual(Object.keys(c.tools).filter((n) => c.tools[n].errors.includes("BALANCE_LOW")));
    expect(describeError("CONFIRMATION_REQUIRED").tools).toEqual(["execute_trade"]);
    for (const code of ERROR_CODES) expect(describeError(code).tools.length, code).toBeGreaterThan(0);
  });

  it("a refusal is thrown as YeetToolError with the code, retryable and the extra fields of that code", () => {
    const low = fixture("error-BALANCE_LOW");
    let thrown: unknown;
    try {
      parseToolResult("yeet_propose", low.result);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(YeetToolError);
    const err = thrown as YeetToolError;
    expect(err.code).toBe("BALANCE_LOW");
    expect(err.retryable).toBe(false);
    expect(err.documented).toBe(true);
    expect(err.tool).toBe("yeet_propose");
    expect(err.failure.fund_url).toBe("https://chatgpt.yeet.win/fund");
    expect(err.message).toContain("BALANCE_LOW");
  });

  it("APP_OUTDATED carries where to refresh, and the card-only copy in _meta[\"yeet/failure\"]", () => {
    const failed = failureOf("yeet_overview", fixture("error-APP_OUTDATED").result)!;
    expect(failed.failure.app_refresh).toEqual({ url: c["x-yeet-app"].manage_url, steps: c["x-yeet-app"].refresh_steps });
    expect(failed.failureMeta).toEqual({ error: "APP_OUTDATED", message: errorCatalog.APP_OUTDATED.message });
    expect(FailureMeta.safeParse({ error: "TERMS_REQUIRED", message: "x", terms: { mode: "page", page_url: "https://chatgpt.yeet.win/terms" } }).success).toBe(true);
    expect(FailureMeta.safeParse({ error: "TERMS_REQUIRED", message: "x", guidance: "never in the card copy" }).success).toBe(false);
  });

  it("retryable in each fixture equals the catalogue's", () => {
    for (const f of fixtures().filter((x) => x.result.isError)) {
      const { failure } = failureOf(f.tool as ToolName, f.result)!;
      expect(failure.retryable, f.file).toBe(errorCatalog[failure.error].retryable);
    }
  });

  it("a code the tool does not document is still read, and flagged", () => {
    const result = { isError: true, content: [{ type: "text", text: JSON.stringify({ error: "USERNAME_TAKEN", message: "That username is taken.", retryable: false }) }] };
    expect(tools.yeet_home.errors).not.toContain("USERNAME_TAKEN");
    try {
      parseToolResult("yeet_home", result);
      expect.unreachable();
    } catch (e) {
      expect((e as YeetToolError).documented).toBe(false);
    }
  });

  it("an error result that is not a contract failure is a validation error, never a silent success", () => {
    const bad = (text: string, extra: object = {}) => ({ isError: true, content: [{ type: "text", text }], ...extra });
    expect(() => parseToolResult("yeet_home", bad("Internal Server Error"))).toThrow(YeetValidationError);
    expect(() => parseToolResult("yeet_home", bad(JSON.stringify({ error: "NOT_A_CODE", message: "x", retryable: false })))).toThrow(/failure does not match/);
    expect(() => parseToolResult("yeet_home", bad(JSON.stringify({ error: "BALANCE_LOW", message: "x", retryable: false, confirm: "x" })))).toThrow(YeetValidationError);
    expect(() => parseToolResult("yeet_home", bad(JSON.stringify({ error: "BALANCE_LOW", message: "x", retryable: false }), { structuredContent: {} }))).toThrow(/carries none/);
    expect(() => parseToolResult("yeet_home", { isError: true, content: [] })).toThrow(/no text block/);
  });
});
