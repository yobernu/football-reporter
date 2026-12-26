import { describe, expect, it } from "vitest";
import {
  API_ENV_REQUIREMENTS,
  EnvironmentError,
  MINIMUM_AUTH_SECRET_LENGTH,
  WORKER_ENV_REQUIREMENTS,
  assertEnvironment,
  validateEnvironment,
} from "../src";

const VALID = {
  DATABASE_URL: "postgres://user:pw@db.internal:5432/football",
  REDIS_URL: "redis://cache.internal:6379",
  BETTER_AUTH_SECRET: "x".repeat(MINIMUM_AUTH_SECRET_LENGTH),
};

describe("environment validation", () => {
  it("accepts a complete configuration", () => {
    expect(validateEnvironment(API_ENV_REQUIREMENTS, VALID)).toEqual([]);
  });

  it("reports every problem at once rather than stopping at the first", () => {
    const problems = validateEnvironment(API_ENV_REQUIREMENTS, {
      DATABASE_URL: "",
      REDIS_URL: "http://cache.internal",
      BETTER_AUTH_SECRET: "too-short",
    });

    expect(problems).toHaveLength(3);
    expect(problems.join(" ")).toContain("DATABASE_URL is not set");
    expect(problems.join(" ")).toContain("REDIS_URL");
    expect(problems.join(" ")).toContain("BETTER_AUTH_SECRET");
  });

  it("rejects a session secret short enough to guess", () => {
    const problems = validateEnvironment(API_ENV_REQUIREMENTS, {
      ...VALID,
      BETTER_AUTH_SECRET: "x".repeat(MINIMUM_AUTH_SECRET_LENGTH - 1),
    });

    expect(problems).toEqual([
      `BETTER_AUTH_SECRET must be at least ${MINIMUM_AUTH_SECRET_LENGTH} characters (it signs admin sessions)`,
    ]);
  });

  it("never repeats a value back in a problem message", () => {
    const secret = "sup3r-s3cret-value-that-is-long-enough";
    const problems = validateEnvironment(API_ENV_REQUIREMENTS, {
      ...VALID,
      DATABASE_URL: `postgres-wrong://user:${secret}@host/db`,
    });

    expect(problems.join(" ")).not.toContain(secret);
  });

  it("rejects a database URL that is not postgres", () => {
    expect(
      validateEnvironment(API_ENV_REQUIREMENTS, { ...VALID, DATABASE_URL: "mysql://host/db" }),
    ).toEqual(["DATABASE_URL must be a postgres:// or postgresql:// connection URL"]);
  });

  it("does not require an auth secret of the worker, which holds no sessions", () => {
    const { BETTER_AUTH_SECRET: _omitted, ...withoutSecret } = VALID;
    expect(validateEnvironment(WORKER_ENV_REQUIREMENTS, withoutSecret)).toEqual([]);
  });

  it("throws EnvironmentError carrying every problem", () => {
    expect(() => assertEnvironment(API_ENV_REQUIREMENTS, {})).toThrow(EnvironmentError);

    try {
      assertEnvironment(API_ENV_REQUIREMENTS, {});
    } catch (error) {
      expect((error as EnvironmentError).problems).toHaveLength(3);
    }
  });
});
