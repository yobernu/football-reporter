import { resolve } from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./db";

export async function runMigrations(connectionString?: string) {
  const { db, client } = createDb(connectionString);
  try {
    const migrationsFolder = resolve(import.meta.dirname, "../drizzle");
    console.log(`Running migrations from folder: ${migrationsFolder}`);
    await migrate(db, { migrationsFolder });
    console.log("Migration has been applied successfully.");
    console.info(JSON.stringify({ level: "info", pkg: "database", msg: "migrations applied" }));
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  await runMigrations();
}
