import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { attachUser } from './middleware/auth.js';
import { securityHeaders, sameOriginOnly } from './middleware/security.js';
import { mapUploadError } from './middleware/upload.js';
import { AppError } from './utils/errors.js';
import authRoutes from './routes/auth.js';
import communityRoutes from './routes/community.js';
import itemRoutes from './routes/items.js';
import transactionRoutes from './routes/transactions.js';
import meRoutes from './routes/me.js';
import adminRoutes from './routes/admin.js';
import uploadRoutes from './routes/uploads.js';
import { midtransNotificationRouter, paymentRouter } from './routes/payments.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');
const indexFile = path.join(publicDir, 'index.html');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeaders);

  // Aset statis & unggahan dilayani sebelum parsing body.
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      maxAge: '7d',
      immutable: true,
      fallthrough: true,
    }),
  );
  app.use(
    express.static(publicDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(attachUser);

  // Midtrans menandatangani webhook sendiri; endpoint ini tidak memakai cookie/CSRF.
  app.use('/api/midtrans/notification', midtransNotificationRouter);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'PinjamPakai', time: new Date().toISOString() });
  });

  app.use('/api', sameOriginOnly);
  app.use('/api/auth', authRoutes);
  app.use('/api', paymentRouter);
  app.use('/api', communityRoutes);
  app.use('/api/items', itemRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api', transactionRoutes);
  app.use('/api', meRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Endpoint API tidak ditemukan.' },
    });
  });

  // Fallback SPA (hash router tetap bekerja walau tanpa fallback).
  app.get('*', (req, res, next) => {
    if (req.path.includes('.')) return next();
    res.sendFile(indexFile, (error) => (error ? next(error) : undefined));
  });

  app.use((err, _req, res, _next) => {
    let error = err;
    if (err?.name === 'MulterError') error = mapUploadError(err);
    if (err?.type === 'entity.parse.failed') {
      error = AppError.badRequest('Body JSON tidak valid.');
    }
    if (err?.code === '23505') {
      error = AppError.conflict('Operasi bentrok dengan data lain. Muat ulang lalu coba lagi.');
    }
    if (err?.code === '23503') {
      error = AppError.conflict('Data masih terhubung dengan data lain.');
    }
    if (!(error instanceof AppError)) {
      console.error('[PinjamPakai] Unhandled error:', err);
      error = new AppError(500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada server.');
    }
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
  });

  return app;
}
