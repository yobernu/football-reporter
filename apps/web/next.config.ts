import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@football-reporter/core", "@football-reporter/eden"],
};

export default nextConfig;
