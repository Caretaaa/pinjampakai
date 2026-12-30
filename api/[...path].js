import fs from 'node:fs/promises';
import path from 'node:path';
import { initDb } from '../server/db/index.js';
import { createApp } from '../server/app.js';

let initialization;
async function ready() {
  if (!initialization) {
    initialization = (async () => {
      // Vercel Functions have an ephemeral filesystem; never create local PGlite here.
      if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL belum dikonfigurasi untuk production.');
      }
      await initDb();
      return createApp();
    })();
  }
  return initialization;
}

export default async function handler(req, res) {
  try {
    const app = await ready();
    return app(req, res);
  } catch (error) {
    console.error('[PinjamPakai] API initialization failed:', error);
    return res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Layanan PinjamPakai sedang menyiapkan database. Coba beberapa saat lagi.',
      },
    });
  }
}
