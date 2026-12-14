import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from "../shared/schema.js";

// Serverless-friendly: initialize only when DATABASE_URL is available
const DATABASE_URL = process.env.DATABASE_URL || '';

// Create connection only if DATABASE_URL exists (runtime check)
export const pool = DATABASE_URL
  ? postgres(DATABASE_URL, { prepare: false })
  : null as any; // Will throw proper error on first use if null

export const db = pool ? drizzle(pool, { schema }) : null as any;

let schemaEnsurePromise: Promise<void> | null = null;

export function ensureSchemaColumns(): Promise<void> {
  if (!pool) return Promise.resolve();
  if (!schemaEnsurePromise) {
    schemaEnsurePromise = (async () => {
      try {
        await pool`
          ALTER TABLE users
            ADD COLUMN IF NOT EXISTS approval_status VARCHAR DEFAULT 'approved',
            ADD COLUMN IF NOT EXISTS requested_plan VARCHAR,
            ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT false,
            ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP
        `;
        await pool`ALTER TABLE users ALTER COLUMN api_limit SET DEFAULT 5`;
      } catch (error) {
        console.error('⚠️ Failed ensuring schema columns:', error);
        schemaEnsurePromise = null;
      }
    })();
  }
  return schemaEnsurePromise;
}