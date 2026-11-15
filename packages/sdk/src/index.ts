/**
 * yeet-sdk: the public, typed description of the YEET MCP server's interface.
 *
 * - `generated.ts`: Zod schemas and types for every tool of contracts/yeet-tools.json (input, structured output,
 *   card-only result `_meta`), the error catalogue, scopes and cards.
 * - `errors.ts`: the error model.
 * - `client.ts`: `createYeetClient`, a small MCP client that validates what it sends and what it gets back.
 * - `version.ts`: the public `GET /version` and the OAuth protected-resource metadata.
 */
export * from "./generated.js";
export * from "./generated-agent.js";
export * from "./errors.js";
export * from "./result.js";
export * from "./version.js";
export * from "./client.js";
export * from "./agent.js";
