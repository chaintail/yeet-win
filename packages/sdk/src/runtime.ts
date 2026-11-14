/** Small helpers the generated schemas use for the two JSON-schema keywords Zod has no direct counterpart for. */
import { z } from "zod";

/** `uniqueItems`: no two items are the same JSON value. */
export const unique = (items: readonly unknown[]): boolean => new Set(items.map((v) => JSON.stringify(v))).size === items.length;

/** `oneOf`: the value matches exactly one of the schemas. */
export function exactlyOne<const T extends readonly [z.ZodType, z.ZodType, ...z.ZodType[]]>(options: T) {
  return z.union(options).refine((value) => options.filter((o) => o.safeParse(value).success).length === 1, "must match exactly one schema");
}
