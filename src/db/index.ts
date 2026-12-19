import fs from 'fs';
import path from 'path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function resolveSqlHost(rawHost: string | undefined): string | undefined {
  if (!rawHost) return rawHost;
  const trimmed = rawHost.trim();
  if (!trimmed.startsWith('/app/cloudsql/')) {
    return trimmed;
  }
  if (fs.existsSync(trimmed)) {
    return trimmed;
  }
  try {
    const entries = fs.readdirSync('/app/cloudsql');
    if (entries.length === 0) return trimmed;
    const requestedInstance = trimmed.split(':').pop() || '';
    const exactSuffixMatch = entries.find(
      (entry) => requestedInstance && entry.endsWith(`:${requestedInstance}`),
    );
    const chosen = exactSuffixMatch || entries[0];
    if (chosen) {
      return path.join('/app/cloudsql', chosen);
    }
  } catch {
    // Fallback to original host if /app/cloudsql cannot be inspected
  }
  return trimmed;
}

export function getDatabaseConnectionDiagnostics() {
  const configuredHost = (process.env.SQL_HOST || '').trim();
  const resolvedHost = resolveSqlHost(configuredHost) || '';
  const configuredExists = Boolean(configuredHost && fs.existsSync(configuredHost));
  const resolvedExists = Boolean(resolvedHost && fs.existsSync(resolvedHost));
  return {
    configuredHostSet: configuredHost.length > 0,
    configuredHostExists: configuredExists,
    resolvedHostExists: resolvedExists,
    socketMismatch: Boolean(configuredHost && resolvedHost && configuredHost !== resolvedHost),
    databaseNameSet: Boolean((process.env.SQL_DB_NAME || '').trim()),
    adminCredentialsSet: Boolean(
      (process.env.SQL_ADMIN_USER || '').trim() && (process.env.SQL_ADMIN_PASSWORD || '').trim(),
    ),
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const resolvedHost = resolveSqlHost(process.env.SQL_HOST);
    const isUnixSocket = Boolean(resolvedHost && resolvedHost.startsWith('/'));
    global._postgresPool = new Pool({
      host: resolvedHost,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      keepAlive: true,
      ...(isUnixSocket ? { ssl: false } : {}),
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
