import { config } from '../config.js';
import { parseCookies } from '../utils/cookies.js';
import { AppError } from '../utils/errors.js';
import { findUserById, verifyToken } from '../services/auth.js';

/** Melampirkan req.user bila cookie JWT valid. Tidak mewajibkan login. */
export async function attachUser(req, _res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie || '');
    let token = cookies[config.cookieName];
    const header = req.headers.authorization || '';
    if (!token && header.startsWith('Bearer ')) token = header.slice(7).trim();
    if (token) {
      try {
        const payload = verifyToken(token);
        const user = await findUserById(payload.sub);
        if (user && user.status === 'active') req.user = user;
      } catch {
        // Token kedaluwarsa/rusak diperlakukan sebagai tamu.
      }
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuth(req, _res, next) {
  if (!req.user) {
    return next(
      new AppError(401, 'UNAUTHORIZED', 'Silakan masuk untuk melanjutkan.'),
    );
  }
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Silakan masuk sebagai admin.'));
  }
  if (req.user.role !== 'admin') {
    return next(AppError.forbidden('Halaman ini hanya untuk admin komunitas.'));
  }
  next();
}
