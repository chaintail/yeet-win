import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // The agent imports the router by its package name; tests and tsx read its TypeScript source, so no build is needed.
    alias: { "@yeet/router": fileURLToPath(new URL("../../packages/router/src/index.ts", import.meta.url)) },
  },
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 10_000,
  },
});
