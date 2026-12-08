import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import { isS3Enabled } from '../services/storage.js';

const ALLOWED = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/avif', '.avif'],
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => {
    const ext = ALLOWED.get(file.mimetype) || path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

export const uploadPhotos = multer({
  // S3 butuh buffer; lokal memakai diskStorage seperti sebelumnya.
  storage: isS3Enabled() ? multer.memoryStorage() : storage,
  limits: { fileSize: config.maxUploadBytes, files: config.maxPhotosPerItem },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.has(file.mimetype)) {
      return cb(AppError.validation('Format foto harus JPG, PNG, WEBP, atau AVIF.', {
        field: 'photos',
      }));
    }
    cb(null, true);
  },
});

export function mapUploadError(error) {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return AppError.validation(
        `Ukuran foto maksimal ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB.`,
        { field: 'photos' },
      );
    }
    if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
      return AppError.validation(
        `Maksimal ${config.maxPhotosPerItem} foto per barang.`,
        { field: 'photos' },
      );
    }
  }
  return error;
}
