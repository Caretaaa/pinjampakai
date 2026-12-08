import { Router } from 'express';
import { config } from '../config.js';
import { asyncHandler } from '../utils/errors.js';
import { setAuthCookie, clearAuthCookie } from '../utils/cookies.js';
import { privateView } from '../utils/views.js';
import { authRateLimit } from '../middleware/security.js';
import { requireAuth } from '../middleware/auth.js';
import {
  register,
  login,
  updateProfile,
  listBlocks,
  findUserById,
  requestPasswordReset,
  resetPassword,
} from '../services/auth.js';
import { unreadCount } from '../services/notifications.js';
import { getSettings } from '../services/admin.js';
import { query } from '../db/index.js';

const router = Router();
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function sessionPayload(user) {
  return {
    user: privateView(user),
    expires_in: COOKIE_MAX_AGE,
  };
}

router.post(
  '/register',
  authRateLimit({ max: 20 }),
  asyncHandler(async (req, res) => {
    const { user, token } = await register(req.body || {});
    setAuthCookie(res, token, {
      maxAgeMs: COOKIE_MAX_AGE,
      isProduction: config.isProduction,
      name: config.cookieName,
    });
    res.status(201).json(sessionPayload(await findUserById(user.id)));
  }),
);

router.post(
  '/login',
  authRateLimit({ max: 30 }),
  asyncHandler(async (req, res) => {
    const { user, token } = await login(req.body || {});
    setAuthCookie(res, token, {
      maxAgeMs: COOKIE_MAX_AGE,
      isProduction: config.isProduction,
      name: config.cookieName,
    });
    res.json(sessionPayload(user));
  }),
);

router.post(
  '/forgot-password',
  authRateLimit({ max: 10 }),
  asyncHandler(async (req, res) => {
    res.json(await requestPasswordReset(req.body || {}));
  }),
);

router.post(
  '/reset-password',
  authRateLimit({ max: 10 }),
  asyncHandler(async (req, res) => {
    res.json(await resetPassword(req.body || {}));
  }),
);

router.post('/logout', (req, res) => {
  clearAuthCookie(res, {
    name: config.cookieName,
    isProduction: config.isProduction,
  });
  res.json({ ok: true });
});

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    // Blok & info komunitas selalu tersedia agar form registrasi dan pemilih
    // lokasi bisa dirender sebelum pengguna masuk.
    const [settings, blocks] = await Promise.all([getSettings(), listBlocks()]);
    const community = {
      name: settings.community_name,
      city: settings.city,
      address: settings.address,
    };
    if (!req.user) {
      return res.json({
        user: null,
        blocks,
        unread_notifications: 0,
        community,
      });
    }
    const unread = await unreadCount(req.user.id);
    res.json({
      user: privateView(req.user),
      blocks,
      unread_notifications: unread,
      community,
    });
  }),
);

router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await updateProfile(req.user.id, req.body || {});
    res.json({ user: privateView(user) });
  }),
);

/** Hanya untuk demo lokal; matikan dengan DEMO_MODE=false di production. */
router.get(
  '/demo-accounts',
  asyncHandler(async (_req, res) => {
    if (process.env.DEMO_MODE === 'false') return res.json({ accounts: [] });
    const rows = await query(
      `SELECT name, email, role FROM users WHERE email IN
        ('ratna@warga.id','agus@warga.id','admin@pinjampakai.id') ORDER BY role`,
    );
    res.json({
      password: 'demo1234',
      accounts: rows,
    });
  }),
);

export default router;
