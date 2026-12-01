import dotenv from 'dotenv';
if (!process.env.VERCEL) {
  dotenv.config({ override: true });
}
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = () => {
  const useCloudSql = Boolean(process.env.SQL_HOST && !process.env.VERCEL);
  return useCloudSql || Boolean(process.env.SUPABASE_DB_URL?.trim());
};

export const createPool = () => {
  if (!global._postgresPool) {
    const useCloudSql = Boolean(process.env.SQL_HOST && !process.env.VERCEL);
    const supabaseDbUrl = process.env.SUPABASE_DB_URL?.trim();
    console.log(
      useCloudSql
        ? '[DB] Initializing Cloud SQL PostgreSQL pool'
        : '[DB] Initializing Supabase PostgreSQL pool',
    );
    global._postgresPool = useCloudSql
      ? new Pool({
          host: process.env.SQL_HOST,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          max: 10,
          connectionTimeoutMillis: 15000,
        })
      : new Pool({
          connectionString: supabaseDbUrl,
          ssl: { rejectUnauthorized: false },
          max: process.env.VERCEL ? 3 : 10,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 10000,
        });

    global._postgresPool.on('error', (err) => {
      // Benign remote connection drop or idle timeout on pooler; pg automatically reconnects on next query
      console.warn('Notice: Idle PostgreSQL pool client disconnected:', err instanceof Error ? err.message : String(err));
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
