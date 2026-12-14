import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import type { DatabaseConfig } from "./config";
import { relations } from "./relations";
import * as schema from "./schema";

function requiresSsl(connectionString: string): boolean {
  return (
    connectionString.includes("supabase.com") ||
    connectionString.includes("supabase.co") ||
    connectionString.includes("sslmode=require") ||
    process.env.NODE_ENV === "production"
  );
}

export function createPool(env: DatabaseConfig): Pool {
  const ssl = requiresSsl(env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined;
  return new Pool({
    connectionString: env.DATABASE_URL,
    ssl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

export function createDb(env: DatabaseConfig) {
  const pool = createPool(env);
  const db = drizzle({ client: pool, relations });
  const sandboxUrl = process.env.SANDBOX_DATABASE_URL;
  const sandboxPool = sandboxUrl && sandboxUrl !== env.DATABASE_URL
    ? createPool({ DATABASE_URL: sandboxUrl }) : null;
  return Object.assign(db, { $pool: pool, $sandboxPool: sandboxPool });
}

export type Database = ReturnType<typeof createDb>;
export { schema };
export * from "./schema";
export * from "./lab-queries";
export * from "./auth";
