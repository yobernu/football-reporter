import { APP_NAME, BIG_SIX_CLUBS, utcNowIso } from "@football-reporter/core";
import { Elysia } from "elysia";

/** Root Elysia application for the Football Reporter HTTP API. */
export const app = new Elysia({ prefix: "/api/v1" })
  .get("/health", () => ({
    status: "ok" as const,
    service: "api" as const,
    app: APP_NAME,
    timestamp: utcNowIso(),
  }))
  .get("/teams", () => ({
    teams: BIG_SIX_CLUBS,
  }));

export type ApiApp = typeof app;
