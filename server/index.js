import fs from 'node:fs/promises';
import { config } from './config.js';
import { createApp } from './app.js';
import { initDb, closeDb, dbKind } from './db/index.js';

await fs.mkdir(config.uploadDir, { recursive: true });

const { seeded } = await initDb();
const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`\n  PinjamPakai berjalan di http://localhost:${config.port}`);
  console.log(`  Database: ${dbKind()}${seeded ? ' (data demo dibuat)' : ''}`);
  console.log('  Akun demo: ratna@warga.id / agus@warga.id / admin@pinjampakai.id');
  console.log('  Kata sandi: demo1234\n');
});

async function shutdown(signal) {
  console.log(`\n[PinjamPakai] ${signal} diterima, menutup server...`);
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export { app, server };
