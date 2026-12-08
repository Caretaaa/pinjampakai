/**
 * Reset database demo lalu isi ulang dengan data contoh.
 * PGlite: menghapus direktori data agar skema benar-benar bersih.
 * PostgreSQL: menjalankan schema + seed dengan transaksi (TRUNCATE di seed).
 *
 *   npm run seed
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../server/config.js';
import { initDb, closeDb, dbKind } from '../server/db/index.js';

const reset = process.argv.includes('--reset') || true;

if (!config.databaseUrl) {
  await fs.rm(config.pglitePath, { recursive: true, force: true });
  await fs.mkdir(path.dirname(config.pglitePath), { recursive: true });
}

try {
  const result = await initDb({ reset, forceSeed: true });
  console.log(`Database ${result.kind} berhasil di-reset dan diisi data demo.`);
} catch (error) {
  console.error('Gagal mengisi database:', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
