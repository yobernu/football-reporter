import { createDb, eq, user } from "@football-reporter/database";
import { createAuth } from "./auth";

/** Better Auth's own minimum; keep the two in step so a bad value fails here, not mid-signup. */
const MINIMUM_PASSWORD_LENGTH = 8;

export async function ensureDefaultAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME ?? "Newsroom Admin";

  // No fallbacks here on purpose. A default administrator password is public knowledge
  // the moment it is committed, so refuse to create the account rather than guess one.
  if (!email) {
    throw new Error("ADMIN_EMAIL is required to seed the first administrator.");
  }
  if (!password || password.length < MINIMUM_PASSWORD_LENGTH) {
    throw new Error(
      `ADMIN_PASSWORD is required and must be at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
    );
  }

  const { db, client } = createDb();
  try {
    const existing = await db.select().from(user).where(eq(user.email, email)).limit(1);
    if (existing.length > 0) {
      console.info(
        JSON.stringify({ level: "info", service: "api", msg: "admin user already exists", email }),
      );
      return;
    }

    const auth = createAuth(db);
    await auth.api.signUpEmail({
      body: {
        email,
        password,
        name,
      },
    });
    console.info(
      JSON.stringify({ level: "info", service: "api", msg: "admin user seeded", email }),
    );
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  await ensureDefaultAdmin();
}
