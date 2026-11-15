/**
 * Generates src/generated.ts from contracts/yeet-tools.json: one Zod schema per `$defs` entry, and per tool its
 * input, its structured output and its card-only result `_meta`, plus the error catalogue, scopes and cards.
 *
 * It also writes src/generated-agent.ts from contracts/yeet-agent-tools.json (the agent endpoint, mcp.yeet.win): per
 * tool its input schema, scope and annotations, the agent failure codes with the meaning the agent guide
 * (apps/landing/agents.md, "### Codes") gives each, and the default limits. That contract has no output schemas.
 *
 *   npm run gen -w yeet-sdk
 *
 * The contract uses a small JSON-schema subset (contracts/README.md "Schema subset"). Anything outside it stops the
 * generator with the path of the node, so a keyword is never silently dropped. test/generated.test.ts runs
 * `generate()` and compares the result with the committed file.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CONTRACT_PATH = fileURLToPath(new URL("../../../contracts/yeet-tools.json", import.meta.url));
export const GENERATED_PATH = fileURLToPath(new URL("../src/generated.ts", import.meta.url));
export const AGENT_CONTRACT_PATH = fileURLToPath(new URL("../../../contracts/yeet-agent-tools.json", import.meta.url));
export const AGENT_GUIDE_PATH = fileURLToPath(new URL("../../../apps/landing/agents.md", import.meta.url));
export const AGENT_GENERATED_PATH = fileURLToPath(new URL("../src/generated-agent.ts", import.meta.url));

type Node = Record<string, unknown>;

const KEYWORDS = new Set([
  "$ref", "description", "const", "enum", "oneOf", "anyOf", "type", "properties", "required", "additionalProperties",
  "items", "minItems", "maxItems", "uniqueItems", "minLength", "maxLength", "pattern", "format", "minimum", "maximum",
]);
const BY_TYPE: Record<string, string[]> = {
  object: ["properties", "required", "additionalProperties"],
  array: ["items", "minItems", "maxItems", "uniqueItems"],
  string: ["minLength", "maxLength", "pattern", "format"],
  integer: ["minimum", "maximum"],
  number: ["minimum", "maximum"],
  boolean: [],
  null: [],
};

/** `$defs` entries whose plain name would shadow a JavaScript global. */
const RENAMED: Record<string, string> = { symbol: "CoinSymbol" };
export const pascal = (name: string): string => {
  const id = RENAMED[name] ?? name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((p) => p[0]!.toUpperCase() + p.slice(1)).join("");
  if (id in globalThis) throw new Error(`${name}: ${id} would shadow a global; add it to RENAMED`);
  return id;
};
const lit = (v: unknown): string => JSON.stringify(v);
const key = (k: string): string => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : lit(k));
const refName = (ref: unknown, path: string): string => {
  const m = /^#\/\$defs\/([A-Za-z0-9_]+)$/.exec(String(ref));
  if (!m) throw new Error(`${path}: unsupported $ref ${String(ref)}`);
  return m[1]!;
};

/** The Zod expression for one schema node. */
function expr(s: Node, path: string, defs: Record<string, Node>, pad = "", nameOf: (def: string) => string = pascal): string {
  if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error(`${path}: not a schema`);
  for (const k of Object.keys(s)) if (!KEYWORDS.has(k)) throw new Error(`${path}: keyword ${k} is outside the contract's subset`);
  const rest = Object.keys(s).filter((k) => k !== "description");

  if (s.$ref !== undefined) {
    if (rest.length !== 1) throw new Error(`${path}: $ref next to ${rest.filter((k) => k !== "$ref").join(", ")}`);
    const name = refName(s.$ref, path);
    if (!Object.hasOwn(defs, name)) throw new Error(`${path}: unresolved $ref ${String(s.$ref)}`);
    return nameOf(name);
  }

  const types = s.type === undefined ? [] : ([s.type].flat() as string[]);
  for (const t of types) if (!BY_TYPE[t]) throw new Error(`${path}: type ${t}`);
  const allowed = new Set(types.flatMap((t) => BY_TYPE[t]!));
  const typeOf = (v: unknown): string => (v === null ? "null" : Number.isInteger(v) ? "integer" : typeof v);
  const fits = (v: unknown): boolean => types.length === 0 || types.includes(typeOf(v)) || (typeOf(v) === "integer" && types.includes("number"));

  if (s.const !== undefined || s.enum !== undefined || s.anyOf !== undefined || s.oneOf !== undefined) {
    const own = rest.filter((k) => k !== "type");
    if (own.length !== 1) throw new Error(`${path}: ${own.join(" + ")} together`);
    if (s.const !== undefined) {
      if (!fits(s.const)) throw new Error(`${path}: const does not fit type`);
      return `z.literal(${lit(s.const)})`;
    }
    if (s.enum !== undefined) {
      const values = s.enum as unknown[];
      if (!Array.isArray(values) || !values.length || values.some((v) => typeof v !== "string" || !fits(v))) throw new Error(`${path}: enum must be strings`);
      return `z.enum([${values.map(lit).join(", ")}])`;
    }
    if (types.length) throw new Error(`${path}: type next to anyOf/oneOf`);
    const word = s.anyOf !== undefined ? "anyOf" : "oneOf";
    const subs = (s[word] as Node[]).map((sub, i) => expr(sub, `${path}/${word}/${i}`, defs, pad + "  ", nameOf));
    if (subs.length === 1) return subs[0]!;
    return word === "anyOf" ? `z.union([${subs.join(", ")}])` : `exactlyOne([${subs.join(", ")}])`;
  }

  if (!types.length) throw new Error(`${path}: a schema with no type, const, enum, anyOf, oneOf or $ref`);
  for (const k of rest) if (k !== "type" && !allowed.has(k)) throw new Error(`${path}: ${k} does not apply to type ${types.join("|")}`);

  const one = (t: string): string => {
    switch (t) {
      case "null": return "z.null()";
      case "boolean": return "z.boolean()";
      case "integer":
      case "number": {
        let out = t === "integer" ? "z.int()" : "z.number()";
        if (s.minimum !== undefined) out += `.min(${lit(s.minimum)})`;
        if (s.maximum !== undefined) out += `.max(${lit(s.maximum)})`;
        return out;
      }
      case "string": {
        if (s.format !== undefined && s.format !== "uuid") throw new Error(`${path}: format ${String(s.format)}`);
        let out = s.format === "uuid" ? "z.guid()" : "z.string()";
        if (s.minLength !== undefined) out += `.min(${lit(s.minLength)})`;
        if (s.maxLength !== undefined) out += `.max(${lit(s.maxLength)})`;
        if (s.pattern !== undefined) {
          new RegExp(String(s.pattern));
          out += `.regex(new RegExp(${lit(s.pattern)}))`;
        }
        return out;
      }
      case "array": {
        if (!s.items) throw new Error(`${path}: array without items`);
        let out = `z.array(${expr(s.items as Node, `${path}/items`, defs, pad, nameOf)})`;
        if (s.minItems !== undefined) out += `.min(${lit(s.minItems)})`;
        if (s.maxItems !== undefined) out += `.max(${lit(s.maxItems)})`;
        if (s.uniqueItems) out += `.refine(unique, "items must be unique")`;
        return out;
      }
      default: {
        if (s.additionalProperties !== undefined && s.additionalProperties !== false) throw new Error(`${path}: additionalProperties must be false`);
        const props = (s.properties ?? {}) as Record<string, Node>;
        const required = new Set((s.required ?? []) as string[]);
        for (const r of required) if (!Object.hasOwn(props, r)) throw new Error(`${path}: required ${r} has no property`);
        const ctor = s.additionalProperties === false ? "z.strictObject" : "z.looseObject";
        const names = Object.keys(props);
        if (!names.length) return `${ctor}({})`;
        const inner = pad + "  ";
        const lines = names.map((k) => `${inner}${key(k)}: ${expr(props[k]!, `${path}/properties/${k}`, defs, inner, nameOf)}${required.has(k) ? "" : ".optional()"},`);
        return `${ctor}({\n${lines.join("\n")}\n${pad}})`;
      }
    }
  };
  return types.length === 1 ? one(types[0]!) : `z.union([${types.map(one).join(", ")}])`;
}

/** `$defs` names a schema refers to, directly. */
function refsOf(s: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(s)) for (const v of s) refsOf(v, out);
  else if (s && typeof s === "object") {
    for (const [k, v] of Object.entries(s)) {
      if (k === "$ref") out.add(refName(v, "$defs"));
      else refsOf(v, out);
    }
  }
  return out;
}

/** `$defs` ordered so that every schema comes after the ones it refers to. */
function ordered(defs: Record<string, Node>): string[] {
  const done: string[] = [];
  const state = new Map<string, "open" | "done">();
  const visit = (name: string, from: string): void => {
    if (!Object.hasOwn(defs, name)) throw new Error(`${from}: unresolved $ref #/$defs/${name}`);
    if (state.get(name) === "done") return;
    if (state.get(name) === "open") throw new Error(`$defs/${name}: recursive schemas are outside the contract's subset`);
    state.set(name, "open");
    for (const r of refsOf(defs[name])) visit(r, `$defs/${name}`);
    state.set(name, "done");
    done.push(name);
  };
  for (const name of Object.keys(defs)) visit(name, "$defs");
  return done;
}

const doc = (text: unknown): string => (typeof text === "string" && text ? `/** ${text.replaceAll("*/", "* /")} */\n` : "");

export function generate(contractText: string = readFileSync(CONTRACT_PATH, "utf8")): string {
  const c = JSON.parse(contractText) as Record<string, any>;
  const defs = c.$defs as Record<string, Node>;
  const tools = c.tools as Record<string, Record<string, any>>;
  const metaKeys = c["x-yeet-meta"] as Record<string, string>;
  const codes = (defs.failure as any).properties.error.enum as string[];
  const catalog = c["x-yeet-errors"] as Record<string, unknown>;
  if (JSON.stringify(Object.keys(catalog)) !== JSON.stringify(codes)) throw new Error("x-yeet-errors keys differ from $defs.failure error enum");

  const out: string[] = [];
  out.push(
    "// GENERATED from contracts/yeet-tools.json by scripts/gen.ts. Do not edit by hand.",
    "// Regenerate: npm run gen -w yeet-sdk   (test/generated.test.ts fails when this file is stale)",
    'import { z } from "zod";',
    "@@RUNTIME@@",
    "",
    "/** sha256 of the contracts/yeet-tools.json this file was generated from. */",
    `export const CONTRACT_SHA256 = ${lit(createHash("sha256").update(contractText).digest("hex"))};`,
    `export const CONTRACT_VERSION = ${lit(c.version)};`,
    "/** The tool list the server advertises (`x-yeet-app.tools_version`) and the hash of its shape. */",
    `export const TOOLS_VERSION = ${lit(c["x-yeet-app"].tools_version)};`,
    `export const TOOLS_HASH = ${lit(c["x-yeet-app"].tools_hash)};`,
    "",
    "// ---- $defs: the shared pieces ----",
    "",
  );
  for (const name of ordered(defs)) {
    const id = pascal(name);
    out.push(`${doc(defs[name]!.description)}export const ${id} = ${expr(defs[name]!, `#/$defs/${name}`, defs)};`, `export type ${id} = z.infer<typeof ${id}>;`, "");
  }

  out.push("// ---- tools: input, structured output, card-only result _meta ----", "");
  const entries: string[] = [];
  for (const [name, t] of Object.entries(tools)) {
    const id = pascal(name);
    if (Object.hasOwn(defs, name) || Object.keys(defs).some((d) => [`${id}Input`, `${id}Output`, `${id}ResultMeta`].includes(pascal(d)))) throw new Error(`tools/${name}: name collides with a $defs entry`);
    for (const e of t.errors as string[]) if (!codes.includes(e)) throw new Error(`tools/${name}: error ${e} is not in the catalogue`);
    const meta = (t.resultMeta ?? {}) as Record<string, Node>;
    for (const k of Object.keys(meta)) if (!Object.values(metaKeys).includes(k)) throw new Error(`tools/${name}/resultMeta: ${k} is not in x-yeet-meta`);
    // `_meta` is an open bag in MCP (the host and the server add their own keys), so the object is loose; the keys the
    // contract documents for this tool are typed. Every result may carry the server's card build.
    const metaProps: Record<string, Node> = { ...meta };
    if (metaKeys.build && !Object.hasOwn(metaProps, metaKeys.build)) metaProps[metaKeys.build] = { $ref: "#/$defs/card_build" };
    out.push(
      `/** ${name}: ${String(t.title)}. Arguments. */`,
      `export const ${id}Input = ${expr(t.inputSchema, `#/tools/${name}/inputSchema`, defs)};`,
      `export type ${id}Input = z.infer<typeof ${id}Input>;`,
      `/** ${name}: the \`structuredContent\` of a successful result. */`,
      `export const ${id}Output = ${expr(t.outputSchema, `#/tools/${name}/outputSchema`, defs)};`,
      `export type ${id}Output = z.infer<typeof ${id}Output>;`,
      `/** ${name}: result \`_meta\`, read by the card only${Object.keys(meta).length ? ` (${Object.keys(meta).join(", ")})` : ""}. */`,
      `export const ${id}ResultMeta = ${expr({ type: "object", properties: metaProps }, `#/tools/${name}/resultMeta`, defs)};`,
      `export type ${id}ResultMeta = z.infer<typeof ${id}ResultMeta>;`,
      "",
    );
    entries.push(
      [
        `  ${key(name)}: {`,
        `    name: ${lit(name)},`,
        `    title: ${lit(t.title)},`,
        `    priority: ${lit(t.priority)},`,
        `    scope: ${lit(t.scope)},`,
        `    card: ${lit(t.card)},`,
        `    visible: ${lit(t.visible)},`,
        `    widgetAccessible: ${lit(t.widgetAccessible)},`,
        `    annotations: ${lit(t.annotations)},`,
        `    errors: ${lit(t.errors)},`,
        `    metaKeys: ${lit(Object.keys(meta))},`,
        `    input: ${id}Input,`,
        `    output: ${id}Output,`,
        `    meta: ${id}ResultMeta,`,
        "  },",
      ].join("\n"),
    );
  }
  out.push(
    "/**",
    " * Every tool of the server. `visible`: the model can see and call it. `widgetAccessible`: the card can call it.",
    " * `scope`: the OAuth scope it needs. `card`: the card its result is drawn in. `errors`: the codes it may return.",
    " */",
    `export const tools = {\n${entries.join("\n")}\n} as const;`,
    "",
    "// ---- errors, scopes, cards ----",
    "",
    "/** Every failure code the server returns (`$defs.failure.properties.error.enum`). */",
    `export const ERROR_CODES = ${lit(codes)} as const;`,
    "/** Per code: the card's short title, its one-sentence meaning, and whether the same call may be tried again. */",
    `export const errorCatalog = ${JSON.stringify(catalog, null, 2)} as const;`,
    "",
    "/** What each OAuth scope allows. */",
    `export const scopes = ${JSON.stringify(c["x-yeet-scopes"], null, 2)} as const;`,
    "/** Older scope names the server still accepts, and the scope each stands for. */",
    `export const scopeAliases = ${JSON.stringify(c["x-yeet-scope-aliases"] ?? {}, null, 2)} as const;`,
    "/** Result `_meta` keys. */",
    `export const metaKeys = ${JSON.stringify(metaKeys, null, 2)} as const;`,
    "/** Card id to its versioned template URI. */",
    `export const cards = ${JSON.stringify(Object.fromEntries(Object.entries(c["x-yeet-cards"] as Record<string, any>).map(([id, card]) => [id, { uri: card.uri, title: card.title }])), null, 2)} as const;`,
    "/** The daily spin's draw table. */",
    `export const spinTable = ${JSON.stringify(c["x-yeet-spin"], null, 2)} as const;`,
    "",
  );
  const body = out.join("\n");
  const helpers = ["exactlyOne", "unique"].filter((h) => new RegExp(`\\b${h}\\b`).test(body));
  return body.replace('"@@RUNTIME@@"\n', "").replace("@@RUNTIME@@\n", helpers.length ? `import { ${helpers.join(", ")} } from "./runtime.js";\n` : "");
}

/** The agent guide's meaning of each agent failure code: the `- \`CODE\`: meaning` lines under "### Codes". */
export function agentCodeMeanings(guideText: string): Record<string, string> {
  const start = guideText.indexOf("\n### Codes\n");
  if (start < 0) throw new Error("apps/landing/agents.md: no ### Codes section");
  const rest = guideText.slice(start + 1);
  const section = rest.slice(0, rest.slice(1).search(/\n#{1,3} /) + 1 || undefined);
  const out: Record<string, string> = {};
  for (const m of section.matchAll(/^- `([A-Z_]+)`: (.+)$/gm)) out[m[1]!] = m[2]!.trim();
  return out;
}

/** Agent `$defs` names carry an `Agent` prefix, so they never collide with the ChatGPT contract's. */
const agentName = (def: string): string => `Agent${pascal(def === "symbol" ? "coin_symbol" : def)}`;

export function generateAgent(contractText: string = readFileSync(AGENT_CONTRACT_PATH, "utf8"), guideText: string = readFileSync(AGENT_GUIDE_PATH, "utf8")): string {
  const c = JSON.parse(contractText) as Record<string, any>;
  const defs = c.$defs as Record<string, Node>;
  const tools = c.tools as Record<string, Record<string, any>>;
  const codes = c["x-yeet-errors"] as string[];
  const meanings = agentCodeMeanings(guideText);
  const missing = codes.filter((k) => !meanings[k]);
  const extra = Object.keys(meanings).filter((k) => !codes.includes(k));
  if (missing.length || extra.length) throw new Error(`agent codes and apps/landing/agents.md "Codes" differ: missing ${missing.join(", ") || "none"}, extra ${extra.join(", ") || "none"}`);

  const out: string[] = [
    "// GENERATED from contracts/yeet-agent-tools.json and apps/landing/agents.md (\"### Codes\") by scripts/gen.ts.",
    "// Do not edit by hand. Regenerate: npm run gen -w yeet-sdk   (test/generated.test.ts fails when this file is stale)",
    'import { z } from "zod";',
    "@@RUNTIME@@",
    "",
    "/** sha256 of the contracts/yeet-agent-tools.json this file was generated from. */",
    `export const AGENT_CONTRACT_SHA256 = ${lit(createHash("sha256").update(contractText).digest("hex"))};`,
    `export const AGENT_CONTRACT_VERSION = ${lit(c.version)};`,
    "/** The agent endpoint: URL, transport, sign-in and the guide. */",
    `export const AGENT_ENDPOINT = ${JSON.stringify(c["x-yeet-endpoint"], null, 2)} as const;`,
    "",
    "// ---- $defs: the shared pieces ----",
    "",
  ];
  for (const name of ordered(defs)) {
    const id = agentName(name);
    out.push(`${doc(defs[name]!.description)}export const ${id} = ${expr(defs[name]!, `#/$defs/${name}`, defs, "", agentName)};`, `export type ${id} = z.infer<typeof ${id}>;`, "");
  }
  out.push("// ---- tools: input (the agent contract has no output schemas) ----", "");
  const entries: string[] = [];
  const defIds = new Set(Object.keys(defs).map(agentName));
  for (const [name, t] of Object.entries(tools)) {
    const id = `${pascal(name)}Input`;
    if (defIds.has(id)) throw new Error(`tools/${name}: ${id} collides with a $defs entry`);
    if (t.outputSchema !== undefined) throw new Error(`tools/${name}: outputSchema is new in the agent contract; teach scripts/gen.ts to write it`);
    out.push(`/** ${name}: ${String(t.title)}. Arguments. */`, `export const ${id} = ${expr(t.inputSchema, `#/tools/${name}/inputSchema`, defs, "", agentName)};`, `export type ${id} = z.infer<typeof ${id}>;`, "");
    entries.push([`  ${key(name)}: {`, `    name: ${lit(name)},`, `    title: ${lit(t.title)},`, `    scope: ${lit(t.scope)},`, `    annotations: ${lit(t.annotations)},`, `    input: ${id},`, "  },"].join("\n"));
  }
  out.push(
    "/** Every tool of the agent endpoint. `scope`: the OAuth scope it needs. */",
    `export const agentTools = {\n${entries.join("\n")}\n} as const;`,
    "",
    "// ---- errors, limits ----",
    "",
    "/** Every failure code of the agent endpoint (`x-yeet-errors`). */",
    `export const AGENT_ERROR_CODES = ${lit(codes)} as const;`,
    "/** Per code: its meaning, from the agent guide. */",
    `export const agentErrorCatalog = ${JSON.stringify(Object.fromEntries(codes.map((k) => [k, { message: meanings[k] }])), null, 2)} as const;`,
    "/** The agent route's default limits (`x-yeet-limits-default`). `agent_overview` reports the values in force. */",
    `export const AGENT_DEFAULT_LIMITS = ${JSON.stringify(c["x-yeet-limits-default"], null, 2)} as const;`,
    "",
  );
  const body = out.join("\n");
  const helpers = ["exactlyOne", "unique"].filter((h) => new RegExp(`\\b${h}\\b`).test(body));
  return body.replace("@@RUNTIME@@\n", helpers.length ? `import { ${helpers.join(", ")} } from "./runtime.js";\n` : "");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = generate();
  writeFileSync(GENERATED_PATH, text);
  console.log(`wrote src/generated.ts (${text.length} bytes, ${(text.match(/^export const \w+Input = /gm) ?? []).length} tools)`);
  const agent = generateAgent();
  writeFileSync(AGENT_GENERATED_PATH, agent);
  console.log(`wrote src/generated-agent.ts (${agent.length} bytes, ${(agent.match(/^export const \w+Input = /gm) ?? []).length} tools)`);
}
