import { Router } from 'express';
import { asyncHandler, AppError } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { getSummary, getOwnerPanel, getBorrowerPanel, getDeadlines } from '../services/dashboard.js';
import { listHistory } from '../services/requests.js';
import { listNotifications, markRead, markAllRead, unreadCount } from '../services/notifications.js';
import { listContacts, respondContact } from '../services/contact.js';
import { listInbox, getConversation, sendMessage } from '../services/messages.js';
import { createReport } from '../services/admin.js';
import { getUndoState, undoLast } from '../services/undo.js';

const router = Router();

router.get(
  '/dashboard/summary',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getSummary(req.user));
  }),
);

router.get(
  '/dashboard/owner',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getOwnerPanel(req.user));
  }),
);

router.get(
  '/dashboard/borrower',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getBorrowerPanel(req.user));
  }),
);

router.get(
  '/dashboard/deadlines',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ deadlines: await getDeadlines(req.user) });
  }),
);

router.get(
  '/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const filter = ['all', 'completed', 'active', 'cancelled', 'late', 'rejected'].includes(
      req.query.filter,
    )
      ? req.query.filter
      : 'all';
    res.json({
      filter,
      entries: await listHistory(req.user.id, filter),
    });
  }),
);

router.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({
      notifications: await listNotifications(req.user.id, { limit: req.query.limit }),
      unread: await unreadCount(req.user.id),
    });
  }),
);

router.get(
  '/notifications/unread-count',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ unread: await unreadCount(req.user.id) });
  }),
);

router.post(
  '/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await markAllRead(req.user.id);
    res.json({ ok: true, unread: 0 });
  }),
);

router.post(
  '/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await markRead(req.user.id, req.params.id);
    if (!updated) throw AppError.notFound('Notifikasi tidak ditemukan.');
    res.json({ ok: true, unread: await unreadCount(req.user.id) });
  }),
);

router.get(
  '/inbox',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ threads: await listInbox(req.user) });
  }),
);

router.get(
  '/inbox/:requestId',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getConversation(req.user, req.params.requestId));
  }),
);

router.post(
  '/inbox/:requestId',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(201).json({ message: await sendMessage(req.user, req.params.requestId, req.body || {}) });
  }),
);

router.get(
  '/contacts',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ contacts: await listContacts(req.user.id) });
  }),
);

router.post(
  '/contacts/:id/respond',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await respondContact(req.user, req.params.id, req.body?.status));
  }),
);

router.post(
  '/reports',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(201).json(await createReport(req.user, req.body || {}));
  }),
);

router.get(
  '/undo',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getUndoState());
  }),
);

router.post(
  '/undo',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await undoLast(req.user));
  }),
);

export default router;
