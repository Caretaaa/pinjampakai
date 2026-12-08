/**
 * Abstraksi penyimpanan foto.
 *
 * - Jika kredensial S3-compatible lengkap (Neon Storage), foto diunggah ke
 *   bucket dan disajikan kembali lewat proxy `/api/uploads/storage/<key>`
 *   karena bucket bersifat privat (tidak mendukung ACL/policy publik).
 * - Jika tidak, foto disimpan di `public/uploads` seperti sebelumnya.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

let s3Client = null;

export function isS3Enabled() {
  const s3 = config.s3;
  return Boolean(
    s3.endpoint && s3.region && s3.accessKeyId && s3.secretAccessKey && s3.bucket,
  );
}

async function client() {
  if (!s3Client) {
    const { S3Client } = await import('@aws-sdk/client-s3');
    s3Client = new S3Client({
      endpoint: config.s3.endpoint,
      region: config.s3.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.s3.accessKeyId,
        secretAccessKey: config.s3.secretAccessKey,
      },
      maxAttempts: 3,
    });
  }
  return s3Client;
}

function safeFilename(name) {
  return String(name || 'photo').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
}

/** Simpan semua file hasil multer. Mengembalikan URL publik yang dipakai UI. */
export async function saveUploadedFiles(files = []) {
  if (!isS3Enabled()) {
    return files.map((file) => `/uploads/${file.filename}`);
  }

  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = await client();
  const urls = [];

  for (const file of files) {
    const key = `uploads/${Date.now()}-${crypto.randomBytes(5).toString('hex')}-${safeFilename(file.originalname)}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: config.s3.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype || 'application/octet-stream',
        ContentLength: file.size,
      }),
    );
    urls.push(`${config.s3.publicPath}${key}`);
  }
  return urls;
}

/**
 * Ambil objek untuk proxy publik. `key` berasal dari URL, jadi divalidasi
 * ketat agar tidak bisa keluar dari prefix `uploads/`.
 */
export async function readStoredObject(key) {
  const normalized = String(key || '').replace(/\\/g, '/');
  if (
    !normalized.startsWith('uploads/') ||
    normalized.includes('..') ||
    !/^[a-zA-Z0-9._/-]+$/.test(normalized)
  ) {
    return null;
  }

  if (isS3Enabled()) {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    const s3 = await client();
    try {
      const result = await s3.send(
        new GetObjectCommand({ Bucket: config.s3.bucket, Key: normalized }),
      );
      return {
        stream: result.Body,
        contentType: result.ContentType || 'application/octet-stream',
        contentLength: result.ContentLength,
      };
    } catch {
      return null;
    }
  }

  const filePath = path.resolve(config.uploadDir, normalized.slice('uploads/'.length));
  if (!filePath.startsWith(path.resolve(config.uploadDir))) return null;
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return null;
    return {
      stream: (await import('node:fs')).createReadStream(filePath),
      contentType: 'application/octet-stream',
      contentLength: stat.size,
    };
  } catch {
    return null;
  }
}
