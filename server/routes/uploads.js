import { Router } from 'express';
import { asyncHandler, AppError } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { uploadPhotos } from '../middleware/upload.js';
import { recordAudit } from '../services/audit.js';
import { saveUploadedFiles, readStoredObject } from '../services/storage.js';

const router = Router();

// Unggah foto barang (multipart). Foto masuk S3-compatible storage bila
// kredensial tersedia, dan public/uploads untuk demo lokal.
router.post(
  '/photos',
  requireAuth,
  uploadPhotos.array('photos', 6),
  asyncHandler(async (req, res) => {
    const files = req.files || [];
    if (!files.length) throw AppError.validation('Pilih minimal satu foto.', { field: 'photos' });
    const urls = await saveUploadedFiles(files);
    await recordAudit({
      actorId: req.user.id,
      action: 'upload.photos',
      entityType: 'upload',
      entityId: files[0].filename || files[0].originalname,
      description: `${req.user.name} mengunggah ${files.length} foto barang`,
    });
    res.status(201).json({ urls });
  }),
);

/**
 * Proxy publik untuk objek privat di S3. Browser memuat <img src="...">
 * lewat endpoint ini, sehingga tidak perlu ACL publik maupun URL presigned
 * yang kedaluwarsa.
 */
router.get(
  '/storage/*',
  asyncHandler(async (req, res) => {
    const key = req.params[0] || '';
    const object = await readStoredObject(key);
    if (!object) throw AppError.notFound('Foto tidak ditemukan.');
    res.setHeader('Content-Type', object.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (object.contentLength) res.setHeader('Content-Length', String(object.contentLength));
    object.stream.on?.('error', () => {
      if (!res.headersSent) res.status(404).end();
      else res.destroy();
    });
    object.stream.pipe(res);
  }),
);

export default router;
