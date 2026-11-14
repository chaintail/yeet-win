// A small validator for the JSON-schema subset the YEET contract uses. The same subset is what the
// connector turns into runtime schemas, so anything outside it is reported, never silently ignored.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const contract = JSON.parse(readFileSync(new URL('./yeet-tools.json', import.meta.url), 'utf8'));

/** Keywords a schema node may carry. `format` is allowed only as "uuid". */
export const KEYWORDS = new Set([
  '$ref', 'description', 'const', 'enum', 'oneOf', 'anyOf', 'type', 'properties', 'required', 'additionalProperties',
  'items', 'minItems', 'maxItems', 'uniqueItems', 'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum',
]);
export const TYPES = new Set(['object', 'array', 'string', 'boolean', 'null', 'integer', 'number']);

export function deref(schema, root = contract) {
  if (!schema?.$ref) return schema;
  const m = /^#\/\$defs\/([A-Za-z0-9_]+)$/.exec(schema.$ref);
  if (!m || !Object.hasOwn(root.$defs, m[1])) throw new Error(`unresolved $ref ${schema.$ref}`);
  const {$ref, ...rest} = schema;
  return {...deref(root.$defs[m[1]], root), ...rest};
}

/** Every keyword problem in a schema tree, as "path: reason" strings. */
export function lint(schema, path = '#', root = contract, out = []) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) { out.push(`${path}: not a schema`); return out; }
  for (const k of Object.keys(schema)) if (!KEYWORDS.has(k)) out.push(`${path}: keyword ${k}`);
  if (schema.$ref) { try { deref(schema, root); } catch (e) { out.push(`${path}: ${e.message}`); } }
  if (schema.format !== undefined && schema.format !== 'uuid') out.push(`${path}: format ${schema.format}`);
  for (const t of [schema.type].flat().filter((t) => t !== undefined)) if (!TYPES.has(t)) out.push(`${path}: type ${t}`);
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== false) out.push(`${path}: additionalProperties must be false`);
  if (schema.pattern !== undefined) { try { new RegExp(schema.pattern); } catch { out.push(`${path}: bad pattern`); } }
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || !schema.enum.length || schema.enum.some((v) => typeof v !== 'string'))) out.push(`${path}: enum must be strings`);
  for (const key of Object.keys(schema.properties ?? {})) lint(schema.properties[key], `${path}/properties/${key}`, root, out);
  for (const r of schema.required ?? []) if (!Object.hasOwn(schema.properties ?? {}, r)) out.push(`${path}: required ${r} has no property`);
  if (schema.items) lint(schema.items, `${path}/items`, root, out);
  for (const key of ['oneOf', 'anyOf']) (schema[key] ?? []).forEach((s, i) => lint(s, `${path}/${key}/${i}`, root, out));
  return out;
}

const typeOk = (t, v) => t === 'null' ? v === null : t === 'array' ? Array.isArray(v) : t === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v)
  : t === 'integer' ? Number.isInteger(v) : t === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === t;

/** Validates a value; returns a list of "path: reason" strings (empty when valid). */
export function validate(schema, value, path = '$', root = contract, out = []) {
  const s = deref(schema, root);
  if (s.const !== undefined && value !== s.const) out.push(`${path}: expected ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.includes(value)) out.push(`${path}: ${JSON.stringify(value)} not in enum`);
  for (const key of ['oneOf', 'anyOf']) if (s[key]) {
    const passing = s[key].filter((sub) => validate(sub, value, path, root).length === 0).length;
    if (key === 'oneOf' ? passing !== 1 : passing === 0) out.push(`${path}: matches ${passing} of ${key}`);
  }
  if (s.type !== undefined) {
    const types = [s.type].flat();
    const t = types.find((x) => typeOk(x, value));
    if (!t) { out.push(`${path}: expected ${types.join('|')}`); return out; }
    if (t === 'object') {
      for (const r of s.required ?? []) if (!Object.hasOwn(value, r)) out.push(`${path}: missing ${r}`);
      for (const [k, v] of Object.entries(value)) {
        if (Object.hasOwn(s.properties ?? {}, k)) validate(s.properties[k], v, `${path}.${k}`, root, out);
        else if (s.additionalProperties === false) out.push(`${path}: unexpected ${k}`);
      }
    }
    if (t === 'array') {
      if (s.minItems !== undefined && value.length < s.minItems) out.push(`${path}: fewer than ${s.minItems}`);
      if (s.maxItems !== undefined && value.length > s.maxItems) out.push(`${path}: more than ${s.maxItems}`);
      if (s.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) out.push(`${path}: duplicates`);
      value.forEach((v, i) => validate(s.items, v, `${path}[${i}]`, root, out));
    }
    if (t === 'string') {
      if (s.minLength !== undefined && value.length < s.minLength) out.push(`${path}: shorter than ${s.minLength}`);
      if (s.maxLength !== undefined && value.length > s.maxLength) out.push(`${path}: longer than ${s.maxLength}`);
      if (s.pattern && !new RegExp(s.pattern).test(value)) out.push(`${path}: does not match ${s.pattern}`);
    }
    if (t === 'integer' || t === 'number') {
      if (s.minimum !== undefined && value < s.minimum) out.push(`${path}: below ${s.minimum}`);
      if (s.maximum !== undefined && value > s.maximum) out.push(`${path}: above ${s.maximum}`);
    }
  }
  return out;
}

/** A schema with every `$ref` resolved and every `description` text dropped (wording is not part of the shape). */
function shape(schema, root) {
  if (Array.isArray(schema)) return schema.map((v) => shape(v, root));
  if (!schema || typeof schema !== 'object') return schema;
  const s = deref(schema, root);
  return Object.fromEntries(Object.keys(s).sort().filter((k) => !(k === 'description' && typeof s[k] === 'string')).map((k) => [k, shape(s[k], root)]));
}
/**
 * What ChatGPT keeps of the tool list, as one sha256: per tool its name, input and output shape, annotations, scope,
 * card and who may call it, plus each card's template URI. Titles and descriptions are left out: a change of wording
 * needs no refresh, and neither do the status lines (`invocation`). `x-yeet-app.tools_hash` records it next to
 * `x-yeet-app.tools_version`; when this value changes, the version is raised (docs/CARDS.md "Tools version").
 */
export function toolsHash(root = contract) {
  const tools = Object.entries(root.tools).map(([name, t]) => ({name, priority: t.priority, input: shape(t.inputSchema, root), output: shape(t.outputSchema, root),
    annotations: shape(t.annotations, root), scope: t.scope, card: t.card, visible: t.visible, widgetAccessible: t.widgetAccessible}));
  const cards = Object.entries(root['x-yeet-cards']).map(([id, c]) => [id, c.uri]);
  return createHash('sha256').update(JSON.stringify({tools, cards})).digest('hex');
}
