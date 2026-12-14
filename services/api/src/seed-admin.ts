import { createDb, eq, user } from "@football-reporter/database";
import { createAuth } from "./auth";

export async function ensureDefaultAdmin() {
  const email = process.env.ADMIN_EMAIL ?? "admin@football-reporter.local";
  const password = process.env.ADMIN_PASSWORD ?? "Admin123456!";
  const name = process.env.ADMIN_NAME ?? "Newsroom Admin";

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
