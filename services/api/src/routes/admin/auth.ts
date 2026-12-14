import { DomainError } from "@football-reporter/core";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import type { RateLimiter } from "../../middleware/rate-limit";
import { requireAdminSession } from "../../middleware/require-admin";
import { loginSchema } from "../../schemas/admin.schemas";

export function createAdminAuthRoutes(auth: AuthInstance, loginLimiter: RateLimiter) {
  return new Elysia({ prefix: "/admin/auth" })
    .post("/login", async ({ body, request }) => {
      const ip = request.headers.get("x-forwarded-for") ?? "local";
      if (!loginLimiter.check(`login:${ip}`)) {
        throw new DomainError("RATE_LIMITED", "Too many login attempts. Please wait.", 429);
      }

      const parsed = loginSchema.parse(body);
      return auth.api.signInEmail({
        body: {
          email: parsed.email,
          password: parsed.password,
        },
        headers: request.headers,
        asResponse: true,
      });
    })
    .post("/logout", async ({ request }) =>
      auth.api.signOut({
        headers: request.headers,
        asResponse: true,
      }),
    )
    .get("/session", async ({ request }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return { user: admin };
    });
}
