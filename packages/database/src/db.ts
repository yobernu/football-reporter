import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

const DEFAULT_DATABASE_URL = "postgres://postgres:postgres@localhost:5432/football_reporter";

export function createDb(connectionString = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL) {
  const client = postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  const db = drizzle(client, { schema });
  return { db, client };
}

export type Database = ReturnType<typeof createDb>["db"];
export { schema };
