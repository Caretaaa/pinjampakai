import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export const config = {
  rootDir,
  port: Number(process.env.PORT || 3000),
  env: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',

  // Demo defaults keep the project runnable without any external service.
  // In production set a long random JWT_SECRET and DATABASE_URL (Supabase/Neon).
  jwtSecret: process.env.JWT_SECRET || 'pinjampakai-dev-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: 'pp_session',

  databaseUrl: process.env.DATABASE_URL || '',
  pglitePath: process.env.PGLITE_PATH || path.join(rootDir, '.data', 'pglite'),
  adminCode: process.env.ADMIN_REGISTRATION_CODE || 'PINJAM-ADMIN',
  midtrans: {
    serverKey: process.env.MIDTRANS_SERVER_KEY || '',
    environment: process.env.MIDTRANS_ENV ||
      (process.env.MIDTRANS_SERVER_KEY?.startsWith('SB-') ? 'sandbox' : 'production'),
    appBaseUrl: process.env.APP_BASE_URL || '',
  },

  uploadDir: process.env.UPLOAD_DIR || path.join(rootDir, 'public', 'uploads'),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
  maxPhotosPerItem: 6,

  // Penyimpanan foto: S3-compatible (Neon Storage) bila lengkap, lokal jika tidak.
  s3: {
    endpoint: process.env.AWS_ENDPOINT_URL_S3 || '',
    region: process.env.AWS_REGION || '',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    bucket: process.env.S3_BUCKET || 'foto-barang',
    // Objek bersifat privat, jadi foto disajikan lewat proxy backend ini.
    publicPath: '/api/uploads/storage/',
  },

  community: {
    name: process.env.COMMUNITY_NAME || 'RT 05 / RW 08 Sukamaju',
    city: 'Bandung',
  },
};

if (config.isProduction && config.jwtSecret.includes('dev-secret')) {
  console.warn('[PinjamPakai] PERINGATAN: JWT_SECRET default dipakai di production. Set JWT_SECRET.');
}
