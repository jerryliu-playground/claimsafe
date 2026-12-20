import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Unit tests: pure code only (schemas, rules layer). No network, no env vars.
 * Model calls are covered by `npm run eval`, not here.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts"],
      reporter: ["text"],
      // SPEC §7 Day 2, item 3a: the rules layer stays at >= 90% line coverage.
      thresholds: { "lib/compliance/rules.ts": { lines: 90 } },
    },
  },
});
