import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('initDb can use in-memory PGlite without touching a data directory', async () => {
  const dataPath = await fs.mkdtemp(path.join(os.tmpdir(), 'pinjampakai-db-test-'));
  const previous = {
    PGLITE_MEMORY: process.env.PGLITE_MEMORY,
    PGLITE_PATH: process.env.PGLITE_PATH,
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    DEMO_MODE: process.env.DEMO_MODE,
  };
  process.env.PGLITE_MEMORY = 'true';
  process.env.PGLITE_PATH = dataPath;
  process.env.DATABASE_URL = '';
  process.env.JWT_SECRET = 'test-secret-pinjampakai';
  process.env.DEMO_MODE = 'true';

  const db = await import('../server/db/index.js');
  try {
    await db.initDb({ reset: true });
    assert.equal(db.dbKind(), 'pglite');
    assert.deepEqual(await db.query('SELECT COUNT(*)::int AS count FROM users'), [{ count: 19 }]);
    assert.deepEqual(await fs.readdir(dataPath), []);
  } finally {
    await db.closeDb();
    await fs.rm(dataPath, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
