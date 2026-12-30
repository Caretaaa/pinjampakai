import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { ensureCatalogCategories, runSeed } from './seed.js';

let driver = null;
let driverKind = 'unknown';

async function createPgliteDriver() {
  const { PGlite } = await import('@electric-sql/pglite');
  const inMemory = process.env.PGLITE_MEMORY === 'true';
  if (!inMemory) await fs.mkdir(config.pglitePath, { recursive: true });
  // PGlite = PostgreSQL (WASM) embedded, sehingga demo berjalan tanpa server DB.
  const pglite = inMemory ? new PGlite() : new PGlite(config.pglitePath);
  await pglite.waitReady;
  return {
    kind: 'pglite',
    query: (sql, params) => pglite.query(sql, params),
    exec: (sql) => pglite.exec(sql),
    withTransaction: (fn) =>
      pglite.transaction((tx) =>
        fn({ query: (sql, params = []) => tx.query(sql, params) }),
      ),
    close: () => pglite.close(),
  };
}

async function createPostgresDriver() {
  const pgModule = await import('pg');
  const Pool = pgModule.default?.Pool || pgModule.Pool;
  const pool = new Pool({
    connectionString: config.databaseUrl.replace(/([?&])sslmode=[^&]+&?/, (match, prefix) => prefix === '?' ? '?' : '').replace(/[?&]$/, ''),
    // Gunakan TLS dengan verifikasi sertifikat; sslmode di URL dibuang agar
    // pg-connection-string tidak menimpa opsi SSL eksplisit ini.
    ssl: config.isProduction ? { rejectUnauthorized: true } : undefined,
    // Beberapa jaringan hanya bisa menjangkau IPv4 pooler Neon.
    family: 4,
    max: Number(process.env.PG_POOL_MAX || 5),
    connectionTimeoutMillis: 20_000,
    idleTimeoutMillis: 60_000,
  });
  return {
    kind: 'postgres',
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
    withTransaction: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (sql, params = []) => client.query(sql, params),
        });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export async function initDb({ forceSeed = false, reset = false } = {}) {
  driver = config.databaseUrl
    ? await createPostgresDriver()
    : await createPgliteDriver();
  driverKind = driver.kind;

  const schemaSql = await fs.readFile(
    new URL('./schema.sql', import.meta.url),
    'utf8',
  );
  await driver.exec(schemaSql);

  const { rows } = await driver.query('SELECT COUNT(*)::int AS count FROM users');
  const hasUsers = Number(rows[0]?.count || 0) > 0;
  if (reset || forceSeed || !hasUsers) {
    await driver.withTransaction(async (tx) => {
      await runSeed(tx, { reset });
    });
  }
  await driver.withTransaction((tx) => ensureCatalogCategories(tx));
  return { kind: driverKind, seeded: reset || forceSeed || !hasUsers };
}

function requireDriver() {
  if (!driver) throw new Error('Database belum diinisialisasi. Panggil initDb().');
  return driver;
}

/** Kembalikan array baris (bukan objek result) agar service ringkas. */
export async function query(sql, params = []) {
  const result = await requireDriver().query(sql, params);
  return result.rows;
}

export async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

/**
 * Transaksi database. Callback menerima objek { query, one }.
 * Gunakan untuk operasi multi-tabel: setujui pinjaman, pengembalian, antrean.
 */
export async function transaction(fn) {
  return requireDriver().withTransaction(async (tx) => {
    const t = {
      query: async (sql, params = []) => (await tx.query(sql, params)).rows,
      one: async (sql, params = []) => {
        const rows = (await tx.query(sql, params)).rows;
        return rows[0] || null;
      },
    };
    return fn(t);
  });
}

export function dbKind() {
  return driverKind;
}

export async function closeDb() {
  if (driver) await driver.close();
  driver = null;
}
