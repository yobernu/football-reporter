import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Pure unit tests for the web app's output builders — the Atom feeds, the news sitemap and the
 * JSON-LD payloads. No database, no network and no DOM: these assert the strings we hand to
 * crawlers and feed readers, which is where a silent regression would otherwise live.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["__tests__/**/*.test.ts"],
    environment: "node",
  },
});
