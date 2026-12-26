/**
 * Boot-time configuration checks.
 *
 * Without these, a missing DATABASE_URL surfaces as a connection error on the first request
 * that needs it, and a weak BETTER_AUTH_SECRET surfaces as nothing at all — the service starts,
 * serves traffic, and signs sessions with a guessable key. Both are deployment mistakes worth
 * catching while someone is still watching the deploy, so the process refuses to start.
 *
 * Messages name the variable and what is wrong with it, never its value: these land in logs
 * that are not treated as secret.
 */

export const MINIMUM_AUTH_SECRET_LENGTH = 32;

export interface EnvRequirement {
  name: string;
  /** Validates the value; returns a problem description, or null when acceptable. */
  check?: (value: string) => string | null;
}

export class EnvironmentError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Invalid configuration:\n  - ${problems.join("\n  - ")}`);
    this.name = "EnvironmentError";
    this.problems = problems;
  }
}

function isUrlWithScheme(value: string, schemes: readonly string[]): boolean {
  try {
    return schemes.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export const DATABASE_URL_REQUIREMENT: EnvRequirement = {
  name: "DATABASE_URL",
  check: (value) =>
    isUrlWithScheme(value, ["postgres:", "postgresql:"])
      ? null
      : "must be a postgres:// or postgresql:// connection URL",
};

export const REDIS_URL_REQUIREMENT: EnvRequirement = {
  name: "REDIS_URL",
  check: (value) =>
    isUrlWithScheme(value, ["redis:", "rediss:"]) ? null : "must be a redis:// or rediss:// URL",
};

export const AUTH_SECRET_REQUIREMENT: EnvRequirement = {
  name: "BETTER_AUTH_SECRET",
  check: (value) =>
    value.length < MINIMUM_AUTH_SECRET_LENGTH
      ? `must be at least ${MINIMUM_AUTH_SECRET_LENGTH} characters (it signs admin sessions)`
      : null,
};

/** Every variable the API process needs before it can serve a request. */
export const API_ENV_REQUIREMENTS: readonly EnvRequirement[] = [
  DATABASE_URL_REQUIREMENT,
  REDIS_URL_REQUIREMENT,
  AUTH_SECRET_REQUIREMENT,
];

/** The worker holds no sessions, so it needs the stores but not the auth secret. */
export const WORKER_ENV_REQUIREMENTS: readonly EnvRequirement[] = [
  DATABASE_URL_REQUIREMENT,
  REDIS_URL_REQUIREMENT,
];

/** Collects every problem rather than stopping at the first, so one restart reveals them all. */
export function validateEnvironment(
  requirements: readonly EnvRequirement[],
  env: Record<string, string | undefined> = process.env,
): string[] {
  const problems: string[] = [];

  for (const requirement of requirements) {
    const value = env[requirement.name]?.trim();
    if (!value) {
      problems.push(`${requirement.name} is not set`);
      continue;
    }
    const problem = requirement.check?.(value);
    if (problem) {
      problems.push(`${requirement.name} ${problem}`);
    }
  }

  return problems;
}

/** Throws EnvironmentError when anything is missing or malformed. */
export function assertEnvironment(
  requirements: readonly EnvRequirement[],
  env: Record<string, string | undefined> = process.env,
): void {
  const problems = validateEnvironment(requirements, env);
  if (problems.length > 0) {
    throw new EnvironmentError(problems);
  }
}
