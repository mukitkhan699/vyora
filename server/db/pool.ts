import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { getRealtimeDatabaseUrl } from '../config.ts';
import { recordMessageStage, MessageStages, monotonicNowMs } from '../lib/messaging/server-message-timing.ts';

let pool: Pool | undefined;
let migrationPool: Pool | undefined;
let realtimeAdapterPool: Pool | undefined;

interface QueryTiming {
  queryText: string;
  durationMs: number;
  timestamp: number;
}

const queryTimings: QueryTiming[] = [];
const MAX_QUERY_TIMINGS = 1000;

function recordQueryTiming(queryText: string, durationMs: number): void {
  const entry: QueryTiming = {
    queryText: queryText.length > 200 ? queryText.slice(0, 200) + '…' : queryText,
    durationMs,
    timestamp: Date.now(),
  };
  if (queryTimings.length < MAX_QUERY_TIMINGS) {
    queryTimings.push(entry);
  } else {
    queryTimings.shift();
    queryTimings.push(entry);
  }
}

export function getQueryTimings(): QueryTiming[] {
  return queryTimings.slice();
}

export function clearQueryTimings(): void {
  queryTimings.length = 0;
}

function getDatabaseUrl(): string {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is required.');
  }
  return connectionString;
}

function getDirectDatabaseUrl(): string {
  const connectionString = process.env.DATABASE_URL_DIRECT?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL_DIRECT is required to run database migrations.');
  }
  return connectionString;
}

function createPool(connectionString: string): Pool {
  const newPool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
    ssl: { rejectUnauthorized: true },
  });
  newPool.on('error', () => {
    console.error('Unexpected error from an idle PostgreSQL connection.');
  });
  return newPool;
}

export function getPool(): Pool {
  if (!pool) {
    pool = createPool(getDatabaseUrl());
  }
  return pool;
}

export function getMigrationPool(): Pool {
  if (!migrationPool) {
    migrationPool = createPool(getDirectDatabaseUrl());
  }
  return migrationPool;
}

export function getRealtimeAdapterPool(): Pool {
  if (!realtimeAdapterPool) {
    realtimeAdapterPool = createPool(getRealtimeDatabaseUrl());
  }
  return realtimeAdapterPool;
}

export function query<Row extends QueryResultRow = QueryResultRow>(
  text: string,
  values?: unknown[],
): Promise<QueryResult<Row>> {
  const start = monotonicNowMs();
  return getPool().query<Row>(text, values).then((result) => {
    recordQueryTiming(text, monotonicNowMs() - start);
    return result;
  });
}

export async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const start = monotonicNowMs();
  const client = await getPool().connect();
  let destroyClient = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    recordQueryTiming('TRANSACTION', monotonicNowMs() - start);
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // If rollback fails, the connection state is unknown; destroy it
      destroyClient = true;
      console.error('Transaction rollback failed; connection will be destroyed:', rollbackError);
    }
    throw error;
  } finally {
    client.release(destroyClient);
  }
}

export async function verifyDatabase(): Promise<void> {
  await query('SELECT 1');
  const schema = await query<{ ready: boolean }>(
    `SELECT
       to_regclass('public.zunari_users') IS NOT NULL
       AND to_regclass('public.zunari_sessions') IS NOT NULL
       AND to_regclass('public.zunari_posts') IS NOT NULL
       AND to_regclass('public.zunari_notifications') IS NOT NULL
       AND to_regclass('public.zunari_messages') IS NOT NULL
       AND to_regclass('public.zunari_media_assets') IS NOT NULL
       AND to_regclass('public.zunari_rate_limits') IS NOT NULL
       AND to_regclass('public.zunari_realtime_event_outbox') IS NOT NULL
       AND to_regclass('public.socket_io_attachments') IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'zunari_conversation_participants'
           AND column_name = 'membership_epoch'
       ) AS ready`,
  );
  if (!schema.rows[0]?.ready) {
    throw new Error('Zunari database schema is not installed. Run the approved migration command.');
  }
}

export async function closeDatabase(): Promise<void> {
  const activePools = [pool, migrationPool, realtimeAdapterPool].filter(
    (activePool): activePool is Pool => Boolean(activePool),
  );
  pool = undefined;
  migrationPool = undefined;
  realtimeAdapterPool = undefined;
  const results = await Promise.allSettled(activePools.map((activePool) => activePool.end()));
  const failures = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (failures.length) {
    throw new AggregateError(failures, 'Unable to close all PostgreSQL connection pools.');
  }
}
