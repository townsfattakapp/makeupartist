import 'server-only';
import { Pool, type PoolClient, type QueryResultRow, types } from 'pg';

// Return DATE columns as 'YYYY-MM-DD' strings (studio-local calendar dates, no timezone shifts)
// and NUMERIC/BIGINT as JS numbers. Money stays exact in SQL; values here are display-sized.
types.setTypeParser(1082, (v) => v); // date
types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // numeric
types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // int8 (count(*))

export type Queryable = Pick<PoolClient, 'query'>;

function createPool(): Pool {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error('DATABASE_URL is not configured. Copy .env.example to .env.local and set it.');
  }
  const url = new URL(raw);
  const sslmode = url.searchParams.get('sslmode');
  url.searchParams.delete('sslmode');
  // CURRENT_DATE, date_trunc() and ::date casts must follow the studio's clock, not the server's,
  // so the session timezone is set as a startup parameter on every connection.
  const tz = (process.env.NEXT_PUBLIC_STUDIO_TIMEZONE || 'Asia/Kolkata').replace(/[^\w/+-]/g, '');
  const pool = new Pool({
    connectionString: url.toString(),
    options: `-c TimeZone=${tz}`,
    ssl:
      sslmode && sslmode !== 'disable'
        ? { rejectUnauthorized: sslmode === 'verify-full' || sslmode === 'verify-ca' }
        : undefined,
    max: Number(process.env.DATABASE_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  });
  pool.on('error', (err) => console.error('[db] idle client error', err));
  return pool;
}

// Reuse one pool across hot reloads in development.
const globalForDb = globalThis as unknown as { __studioPool?: Pool };

export function getPool(): Pool {
  if (!globalForDb.__studioPool) globalForDb.__studioPool = createPool();
  return globalForDb.__studioPool;
}

export async function many<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
  db: Queryable = getPool(),
): Promise<T[]> {
  const res = await db.query<T>(sql, params);
  return res.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
  db: Queryable = getPool(),
): Promise<T | null> {
  const res = await db.query<T>(sql, params);
  return res.rows[0] ?? null;
}

export async function exec(sql: string, params: unknown[] = [], db: Queryable = getPool()): Promise<number> {
  const res = await db.query(sql, params);
  return res.rowCount ?? 0;
}

/** Run fn inside a transaction. Rolls back on any thrown error. */
export async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
