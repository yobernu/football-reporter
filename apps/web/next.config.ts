import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const monorepoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const nextConfig: NextConfig = {
  transpilePackages: ["@football-reporter/core", "@football-reporter/eden"],
  // Emit a self-contained server bundle so the runtime image carries the traced
  // dependencies rather than the whole pnpm workspace. Vercel builds its own output and
  // does not want a standalone bundle, so the option is off there.
  ...(process.env.VERCEL ? {} : { output: "standalone" as const }),
  // Tracing starts at the monorepo root; the app's deps are hoisted above apps/web.
  outputFileTracingRoot: monorepoRoot,
};

export default nextConfig;
