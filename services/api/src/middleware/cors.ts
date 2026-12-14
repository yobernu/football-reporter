const DEFAULT_DEV_ORIGINS = [
  "http://localhost:31302",
  "http://127.0.0.1:31302",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
  "http://localhost:3000",
];

/** Returns deduplicated allowed origins for public web, admin web, and Better Auth. */
export function getAllowedOrigins(): string[] {
  const configured = [
    process.env.WEB_URL,
    process.env.ADMIN_URL,
    ...(process.env.CORS_ORIGINS ?? "").split(","),
  ]
    .map((entry) => entry?.trim())
    .filter((entry): entry is string => Boolean(entry));

  const origins =
    process.env.NODE_ENV === "production" ? configured : [...configured, ...DEFAULT_DEV_ORIGINS];

  return Array.from(new Set(origins));
}

export function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) {
    return null;
  }
  const normalized = origin.trim();
  const allowed = getAllowedOrigins();
  return allowed.includes(normalized) ? normalized : null;
}

export function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowedOrigin = resolveAllowedOrigin(origin);
  if (!allowedOrigin) {
    return { Vary: "Origin" };
  }

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Request-Id",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export function applyCorsHeadersToResponse(response: Response, origin: string | null): Response {
  const headers = buildCorsHeaders(origin);
  const nextHeaders = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) {
    if (key === "Vary") {
      const existing = nextHeaders.get("Vary");
      if (!existing) {
        nextHeaders.set("Vary", value);
      } else if (
        !existing
          .split(",")
          .map((v) => v.trim())
          .includes("Origin")
      ) {
        nextHeaders.set("Vary", `${existing}, Origin`);
      }
    } else {
      nextHeaders.set(key, value);
    }
  }
  const body = response.status === 204 || response.status === 304 ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}
