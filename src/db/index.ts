import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import { LOCAL_POSTGRES_BOOTSTRAP_SQL } from './bootstrap-local.ts';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _remoteSchemaBootstrapped: boolean | undefined;
  var _pgliteClient: PGlite | undefined;
  var _pgliteBootstrapped: boolean | undefined;
}

function isRemoteOrAvailablePostgres(): boolean {
  if (process.env.DATABASE_URL?.trim()) {
    return true;
  }
  const host = process.env.SQL_HOST?.trim();
  if (!host || !process.env.SQL_DB_NAME) {
    return false;
  }
  // Unix domain socket path (e.g. Cloud SQL Auth Proxy): check socket presence locally
  if (host.startsWith('/')) {
    return fs.existsSync(path.join(host, '.s.PGSQL.5432'));
  }
  return true;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    global._postgresPool = databaseUrl
      ? new Pool({
          connectionString: databaseUrl,
          ssl: databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1')
            ? undefined
            : { rejectUnauthorized: false },
          max: 10,
          connectionTimeoutMillis: 15_000,
        })
      : new Pool({
          host: process.env.SQL_HOST,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          max: 10,
          connectionTimeoutMillis: 15_000,
        });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });

    if (databaseUrl && !global._remoteSchemaBootstrapped) {
      global._remoteSchemaBootstrapped = true;
      void global._postgresPool.query(LOCAL_POSTGRES_BOOTSTRAP_SQL).catch((err) => {
        global._remoteSchemaBootstrapped = false;
        console.error('[DB] Failed to bootstrap PostgreSQL schema via DATABASE_URL:', err);
      });
    }
  }
  return global._postgresPool;
};

function resolveWritableDataDir(): string {
  const preferred = path.resolve(process.cwd(), 'workspace', 'pgdata');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'enterpriseiq-pgdata');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function createLocalPostgresDb(): NodePgDatabase<typeof schema> {
  if (!global._pgliteClient) {
    const isTestProcess = process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
    if (isTestProcess) {
      global._pgliteClient = new PGlite({ extensions: { vector } });
    } else {
      const dataDir = resolveWritableDataDir();
      global._pgliteClient = new PGlite(dataDir, { extensions: { vector } });
    }
  }

  if (!global._pgliteBootstrapped) {
    global._pgliteBootstrapped = true;
    void global._pgliteClient.exec(LOCAL_POSTGRES_BOOTSTRAP_SQL).catch((err) => {
      global._pgliteBootstrapped = false;
      console.error('[DB] Failed to bootstrap embedded PostgreSQL schema:', err);
    });
  }

  return drizzlePglite(global._pgliteClient, { schema }) as unknown as NodePgDatabase<
    typeof schema
  >;
}

function createDatabase(): NodePgDatabase<typeof schema> {
  if (isRemoteOrAvailablePostgres()) {
    const pool = createPool();
    return drizzlePg(pool, { schema });
  }
  return createLocalPostgresDb();
}

export const db: NodePgDatabase<typeof schema> = createDatabase();
