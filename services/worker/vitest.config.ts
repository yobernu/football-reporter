import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // These are integration tests against one shared PostgreSQL database, and some of them
    // change global singleton rows (editorial policies, the kill switch). Running the files
    // in parallel would let one suite's policy changes leak into another's assertions.
    fileParallelism: false,
  },
});
