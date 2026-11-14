import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CONTRACT_URL = new URL("../../../contracts/yeet-tools.json", import.meta.url);
export const FIXTURE_DIR = fileURLToPath(new URL("../../widget/fixtures/", import.meta.url));

export const contractText = (): string => readFileSync(CONTRACT_URL, "utf8");
export const contract = (): Record<string, any> => JSON.parse(contractText());

export interface Fixture {
  file: string;
  tool: string;
  result: Record<string, any>;
}

/** Every card fixture of packages/widget: `{tool, result}`, the result as the server sends it. */
export function fixtures(): Fixture[] {
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => ({ file, ...(JSON.parse(readFileSync(FIXTURE_DIR + file, "utf8")) as { tool: string; result: Record<string, any> }) }));
}

export const fixture = (name: string): Fixture => fixtures().find((f) => f.file === `${name}.json`) ?? (() => { throw new Error(`no fixture ${name}`); })();

/** contracts/validate.mjs, the repo's own validator for the contract's JSON-schema subset. */
export async function contractValidator(): Promise<{ validate: (schema: unknown, value: unknown) => string[]; toolsHash: () => string }> {
  const url = new URL("../../../contracts/validate.mjs", import.meta.url).href;
  return (await import(url)) as { validate: (schema: unknown, value: unknown) => string[]; toolsHash: () => string };
}
