import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from "../shared/schema.js";

// Serverless-friendly: initialize only when DATABASE_URL is available
const DATABASE_URL = process.env.DATABASE_URL || '';
const databaseTls = process.env.DATABASE_CA
  ? { ca: process.env.DATABASE_CA, rejectUnauthorized: true }
  : undefined;

// Drizzle and the session store share one connection per serverless instance.
// PostgreSQL closes idle sockets even when Vercel suspends the JS runtime.
export const pool = DATABASE_URL
  ? new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: databaseTls,
      max: process.env.VERCEL ? 1 : 5,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: process.env.VERCEL ? 1000 : 10000,
      ...(process.env.VERCEL && databaseTls ? {
        application_name: "fornecedor-vercel",
        options: "-c idle_session_timeout=15000",
      } : {}),
    })
  : null;

pool?.on("error", (err) => console.error("Idle database connection closed", err.message));

export const db = pool ? drizzle(pool, { schema }) : null as any;

let schemaEnsurePromise: Promise<void> | null = null;

export function ensureSchemaColumns(): Promise<void> {
  // Production uses a restricted role. Apply schema migrations before deployment.
  if (!pool || process.env.VERCEL) return Promise.resolve();
  if (!schemaEnsurePromise) {
    schemaEnsurePromise = (async () => {
      try {
        await pool.query(`
          ALTER TABLE users
            ADD COLUMN IF NOT EXISTS approval_status VARCHAR DEFAULT 'approved',
            ADD COLUMN IF NOT EXISTS requested_plan VARCHAR,
            ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT false,
            ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
            ADD COLUMN IF NOT EXISTS registration_ip VARCHAR(64)
        `);
        await pool.query(`ALTER TABLE users ALTER COLUMN api_limit SET DEFAULT 5`);
      } catch (error) {
        console.error('⚠️ Failed ensuring schema columns:', error);
        schemaEnsurePromise = null;
      }
    })();
  }
  return schemaEnsurePromise;
}
