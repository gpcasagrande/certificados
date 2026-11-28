import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { SCHEMA_SQL } from "./schema";

/**
 * Conexão com o Postgres do ecossistema (Railway). O app só usa o schema
 * `certificados`: não lê nem altera tabelas de outros sistemas.
 */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

let pool: Pool | null = null;
let ready: Promise<void> | null = null;

function createPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não configurada");
  // Na rede privada do Railway não há SSL; uma URL pública exige (sslmode=require na URL).
  return new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 5), idleTimeoutMillis: 30_000 });
}

/** Pool pronto, com o schema criado/atualizado (uma vez por processo). */
export async function db(): Promise<Pool> {
  pool ??= createPool();
  ready ??= migrate(pool).catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return pool;
}

export async function migrate(q: Queryable): Promise<void> {
  // Trava de migração: dois processos subindo juntos não criam as tabelas ao mesmo tempo.
  await q.query("SELECT pg_advisory_lock(hashtext('moura-certificados-schema'))");
  try {
    await q.query(SCHEMA_SQL);
  } finally {
    await q.query("SELECT pg_advisory_unlock(hashtext('moura-certificados-schema'))");
  }
}

export async function withTransaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const p = await db();
  const c = await p.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
