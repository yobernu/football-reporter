import type { Database } from "@football-reporter/database";
import * as schema from "@football-reporter/database/schema";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getAllowedOrigins } from "./middleware/cors";

export function createAuth(db: Database) {
  const secret = process.env.BETTER_AUTH_SECRET ?? "dev-only-change-me-at-least-32-characters-long";
  const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

  return betterAuth({
    secret,
    baseURL,
    trustedOrigins: getAllowedOrigins(),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          defaultValue: "admin",
          input: false,
        },
        isActive: {
          type: "boolean",
          defaultValue: true,
          input: false,
        },
      },
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;
