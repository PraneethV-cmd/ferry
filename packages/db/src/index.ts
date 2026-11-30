import { drizzle } from "drizzle-orm/bun-sql/postgres";
import { migrate } from "drizzle-orm/bun-sql/postgres/migrator";

import type { DatabaseConfig } from "./config";
import { relations } from "./relations";

export function createDb(env: DatabaseConfig) {
  return drizzle(env.DATABASE_URL, { relations });
}

export type Database = ReturnType<typeof createDb>;

export function migrateDb(db: Database) {
  return migrate(db, { migrationsFolder: `${import.meta.dir}/migrations` });
}
