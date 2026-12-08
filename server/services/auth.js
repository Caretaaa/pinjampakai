import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { nowISO } from '../utils/dates.js';
import { one, query, transaction } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import * as validate from '../utils/validate.js';
import { notify } from './notifications.js';
import { recordAudit } from './audit.js';

const USER_SELECT = `
  SELECT u.*, b.name AS block_name
  FROM users u LEFT JOIN blocks b ON b.id = u.block_id`;

export async function findUserById(id) {
  if (!id) return null;
  return one(`${USER_SELECT} WHERE u.id = $1`, [id]);
}

export async function findUserByEmail(email) {
  return one(`${USER_SELECT} WHERE lower(u.email) = lower($1)`, [email]);
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, name: user.name },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn },
  );
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret);
}

export async function register(payload = {}) {
  const name = validate.text(payload.name, 'Nama', { min: 2, max: 60 });
  const email = validate.email(payload.email);
  const password = validate.password(payload.password);
  const blockId = validate.text(payload.block_id, 'Blok', { min: 1, max: 40 });
  const block = await one('SELECT id FROM blocks WHERE id = $1', [blockId]);
  if (!block) {
    throw AppError.validation('Blok komunitas tidak ditemukan.', { field: 'block_id' });
  }

  const wantsAdmin = payload.role === 'admin';
  if (wantsAdmin && payload.admin_code !== config.adminCode) {
    throw AppError.validation('Kode admin komunitas salah.', { field: 'admin_code' });
  }
  if (await findUserByEmail(email)) {
    throw AppError.conflict('Email sudah terdaftar. Coba masuk atau gunakan email lain.');
  }

  const id = newId('usr');
  const passwordHash = await bcrypt.hash(password, 10);
  const createdAt = new Date().toISOString();

  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO users (id, name, email, password_hash, role, block_id, phone, bio,
         avatar_url, rating, review_count, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        id,
        name,
        email,
        passwordHash,
        wantsAdmin ? 'admin' : 'warga',
        blockId,
        null,
        '',
        null,
        5,
        0,
        'active',
        createdAt,
      ],
    );
    await notify(
      {
        userId: id,
        type: 'welcome',
        title: 'Selamat datang di PinjamPakai',
        body: 'Lengkapi profil dan pasang barang pertamamu untuk mulai berbagi dengan tetangga.',
        link: '#/pasang-barang',
      },
      tx,
    );
    await recordAudit(
      {
        actorId: id,
        action: 'user.register',
        entityType: 'user',
        entityId: id,
        description: `${name} mendaftar sebagai ${wantsAdmin ? 'admin komunitas' : 'warga'}`,
      },
      tx,
    );
  });

  const user = await findUserById(id);
  return { user, token: signToken(user) };
}

export async function login(payload = {}) {
  const email = validate.email(payload.email);
  const password = String(payload.password || '');
  const user = await findUserByEmail(email);
  const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi salah.');
  }
  if (user.status !== 'active') {
    throw AppError.forbidden('Akun kamu sedang dinonaktifkan. Hubungi admin komunitas.');
  }
  return { user, token: signToken(user) };
}

export async function updateProfile(userId, payload = {}) {
  const current = await findUserById(userId);
  if (!current) throw AppError.notFound('Pengguna tidak ditemukan.');

  const name = payload.name !== undefined
    ? validate.text(payload.name, 'Nama', { min: 2, max: 60 })
    : current.name;
  const bio = payload.bio !== undefined
    ? validate.text(payload.bio, 'Bio', { min: 0, max: 240, required: false })
    : current.bio;

  let blockId = current.block_id;
  if (payload.block_id !== undefined && payload.block_id !== current.block_id) {
    const block = await one('SELECT id FROM blocks WHERE id = $1', [payload.block_id]);
    if (!block) throw AppError.validation('Blok tidak ditemukan.', { field: 'block_id' });
    blockId = payload.block_id;
  }

  let phone = current.phone;
  if (payload.phone !== undefined) {
    const cleaned = validate.text(payload.phone, 'Nomor telepon', {
      min: 0,
      max: 24,
      required: false,
    });
    if (cleaned && !/^[0-9+\-\s()]{6,24}$/.test(cleaned)) {
      throw AppError.validation('Nomor telepon tidak valid.', { field: 'phone' });
    }
    phone = cleaned || null;
  }

  await query(
    `UPDATE users SET name = $1, bio = $2, block_id = $3, phone = $4 WHERE id = $5`,
    [name, bio, blockId, phone, userId],
  );
  return findUserById(userId);
}

export async function listBlocks() {
  return query(
    `SELECT b.*, COUNT(u.id)::int AS member_count
     FROM blocks b LEFT JOIN users u ON u.block_id = b.id AND u.status = 'active'
     GROUP BY b.id ORDER BY b.name`,
  );
}

/* -------------------------------------------------------------------------- */
/* Atur ulang kata sandi                                                       */
/* -------------------------------------------------------------------------- */

const RESET_WINDOW_MS = 30 * 60 * 1000;

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Membuat kode reset 30 menit. Untuk menjaga enumerasi email, respons selalu
 * sama. Pada lingkungan non-production + DEMO_MODE aktif, kode dikembalikan
 * sebagai `dev_token` karena tidak ada layanan email dalam demo ini.
 */
export async function requestPasswordReset(payload = {}) {
  const email = validate.email(payload.email);
  const user = await findUserByEmail(email);
  const generic = {
    message: 'Jika email terdaftar, kode pengaturan ulang telah dibuat.',
    dev_token: null,
  };
  if (!user || user.status !== 'active') return generic;

  const rawToken = crypto.randomBytes(12).toString('hex').toUpperCase();
  await query(
    `INSERT INTO password_resets (id, user_id, token_hash, expires_at, used, created_at)
     VALUES ($1,$2,$3,$4,FALSE,$5)`,
    [
      newId('rst'),
      user.id,
      hashToken(rawToken),
      new Date(Date.now() + RESET_WINDOW_MS).toISOString(),
      nowISO(),
    ],
  );

  await recordAudit({
    actorId: user.id,
    action: 'password.reset_request',
    entityType: 'user',
    entityId: user.id,
    description: `${user.name} meminta kode pengaturan ulang kata sandi`,
  });
  await notify({
    userId: user.id,
    type: 'info',
    title: 'Permintaan atur ulang kata sandi',
    body: 'Kode reset berlaku 30 menit. Abaikan bila kamu tidak memintanya.',
    link: '#/masuk',
  });

  const showDevToken =
    config.env !== 'production' && process.env.DEMO_MODE !== 'false';
  return {
    ...generic,
    message: showDevToken
      ? 'Kode reset berhasil dibuat. Masukkan kode di bawah untuk mengatur ulang kata sandi.'
      : generic.message,
    dev_token: showDevToken ? rawToken : null,
  };
}

export async function resetPassword(payload = {}) {
  const token = validate
    .text(payload.token, 'Kode reset', { min: 6, max: 64 })
    .trim()
    .toUpperCase();
  const password = validate.password(payload.password);

  const row = await one(
    `SELECT * FROM password_resets
     WHERE token_hash = $1 AND used = FALSE ORDER BY created_at DESC LIMIT 1`,
    [hashToken(token)],
  );
  if (!row) {
    throw AppError.validation('Kode reset tidak valid atau sudah dipakai.', {
      field: 'token',
    });
  }
  if (row.expires_at < nowISO()) {
    throw AppError.validation('Kode reset sudah kedaluwarsa. Minta kode baru.', {
      field: 'token',
    });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await transaction(async (tx) => {
    await tx.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
      passwordHash,
      row.user_id,
    ]);
    await tx.query('UPDATE password_resets SET used = TRUE WHERE id = $1', [row.id]);
    await recordAudit(
      {
        actorId: row.user_id,
        action: 'password.reset',
        entityType: 'user',
        entityId: row.user_id,
        description: 'Kata sandi diatur ulang memakai kode reset',
      },
      tx,
    );
  });

  return { message: 'Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru.' };
}
