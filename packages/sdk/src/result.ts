/** Reading one MCP `tools/call` result against the contract. */
import { z } from "zod";
import { FailureMeta, YeetToolError, YeetValidationError, issuesOf, type ToolName } from "./errors.js";
import { Failure, metaKeys, tools } from "./generated.js";

export type ToolInput<N extends ToolName> = z.input<(typeof tools)[N]["input"]>;
export type ToolOutput<N extends ToolName> = z.output<(typeof tools)[N]["output"]>;
export type ToolResultMeta<N extends ToolName> = z.output<(typeof tools)[N]["meta"]>;

/** An MCP content block. The server answers in text blocks; other kinds pass through untouched. */
export const ContentBlock = z.looseObject({ type: z.string(), text: z.string().optional() });
export type ContentBlock = z.infer<typeof ContentBlock>;

/** The MCP `CallToolResult` envelope. */
export const CallToolResult = z.looseObject({
  content: z.array(ContentBlock).optional(),
  structuredContent: z.unknown().optional(),
  isError: z.boolean().optional(),
  _meta: z.record(z.string(), z.unknown()).optional(),
});
export type CallToolResult = z.infer<typeof CallToolResult>;

export interface ToolResult<N extends ToolName> {
  /** What the model reads, validated against the tool's output schema. */
  structuredContent: ToolOutput<N>;
  /** Card-only values, validated for the keys the contract documents. */
  meta: ToolResultMeta<N>;
  content: ContentBlock[];
}

export const isToolName = (name: string): name is ToolName => Object.hasOwn(tools, name);

/** The failure inside an error result, or null when the result is a success. Throws when it is neither. */
export function failureOf(tool: ToolName, raw: unknown): { failure: Failure; failureMeta?: FailureMeta } | null {
  const env = CallToolResult.safeParse(raw);
  if (!env.success) throw new YeetValidationError("protocol", tool, issuesOf(env.error));
  if (!env.data.isError) return null;
  // An error result has no structuredContent: output schemas describe successes only.
  if (env.data.structuredContent !== undefined) throw new YeetValidationError("failure", tool, ["$.structuredContent: an error result carries none"]);
  const text = (env.data.content ?? []).find((b) => b.type === "text" && typeof b.text === "string")?.text;
  if (text === undefined) throw new YeetValidationError("failure", tool, ["$.content: an error result with no text block"]);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new YeetValidationError("failure", tool, [`$.content: the text is not JSON: ${text.slice(0, 120)}`]);
  }
  const failure = Failure.safeParse(body);
  if (!failure.success) throw new YeetValidationError("failure", tool, issuesOf(failure.error));
  const rawMeta = env.data._meta?.[metaKeys.failure];
  if (rawMeta === undefined) return { failure: failure.data };
  const meta = FailureMeta.safeParse(rawMeta);
  if (!meta.success) throw new YeetValidationError("meta", tool, issuesOf(meta.error).map((i) => i.replace("$", `$._meta["${metaKeys.failure}"]`)));
  return { failure: failure.data, failureMeta: meta.data };
}

/**
 * Validates a `tools/call` result of `tool`. A success comes back typed; a refusal is thrown as `YeetToolError`
 * with the server's code; anything that does not match the contract is thrown as `YeetValidationError`.
 */
export function parseToolResult<N extends ToolName>(tool: N, raw: unknown): ToolResult<N> {
  const failed = failureOf(tool, raw);
  if (failed) throw new YeetToolError(tool, failed.failure, failed.failureMeta);
  const env = CallToolResult.parse(raw);
  const def = tools[tool];
  const output = (def.output as z.ZodType).safeParse(env.structuredContent);
  if (!output.success) throw new YeetValidationError("output", tool, issuesOf(output.error));
  const meta = (def.meta as z.ZodType).safeParse(env._meta ?? {});
  if (!meta.success) throw new YeetValidationError("meta", tool, issuesOf(meta.error).map((i) => i.replace("$", "$._meta")));
  return { structuredContent: output.data as ToolOutput<N>, meta: meta.data as ToolResultMeta<N>, content: env.content ?? [] };
}

/** Validates the arguments of `tool` as the server will. Throws `YeetValidationError` (`where: "input"`). */
export function parseToolInput<N extends ToolName>(tool: N, input: unknown): ToolInput<N> {
  const parsed = (tools[tool].input as z.ZodType).safeParse(input);
  if (!parsed.success) throw new YeetValidationError("input", tool, issuesOf(parsed.error));
  return parsed.data as ToolInput<N>;
}
