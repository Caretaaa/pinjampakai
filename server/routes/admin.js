import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import {
  getAdminOverview,
  listUsers,
  updateUser,
  listAdminItems,
  moderateItem,
  adminCreateCategory,
  adminUpdateCategory,
  adminDeleteCategory,
  listReports,
  resolveReport,
  listBlocksAdmin,
  createBlock,
  updateBlock,
  deleteBlock,
  listBlockEdges,
  createBlockEdge,
  deleteBlockEdge,
  getSettings,
  updateSettings,
  getLateMonitoring,
} from '../services/admin.js';
import { getCategoriesForApi } from '../services/categories.js';
import { deleteItem } from '../services/items.js';
import { listAuditLogs } from '../services/audit.js';
import { undoLast } from '../services/undo.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/overview', asyncHandler(async (_req, res) => res.json(await getAdminOverview())));

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    res.json({
      users: await listUsers({
        q: req.query.q || '',
        role: req.query.role || '',
        status: req.query.status || '',
      }),
    });
  }),
);

router.patch(
  '/users/:id',
  asyncHandler(async (req, res) => {
    res.json(await updateUser(req.user, req.params.id, req.body || {}));
  }),
);

router.get(
  '/items',
  asyncHandler(async (req, res) => {
    res.json({
      items: await listAdminItems({
        status: req.query.status || '',
        q: req.query.q || '',
      }),
    });
  }),
);

router.post(
  '/items/:id/moderate',
  asyncHandler(async (req, res) => {
    res.json(await moderateItem(req.user, req.params.id, req.body?.action));
  }),
);

router.delete(
  '/items/:id',
  asyncHandler(async (req, res) => {
    await deleteItem(req.params.id, req.user);
    res.json({ ok: true });
  }),
);

router.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    res.json(await getCategoriesForApi());
  }),
);

router.post(
  '/categories',
  asyncHandler(async (req, res) => {
    res.status(201).json({ category: await adminCreateCategory(req.user, req.body || {}) });
  }),
);

router.patch(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    res.json({ category: await adminUpdateCategory(req.user, req.params.id, req.body || {}) });
  }),
);

router.delete(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    res.json(await adminDeleteCategory(req.user, req.params.id));
  }),
);

router.get(
  '/blocks',
  asyncHandler(async (_req, res) => {
    res.json({ blocks: await listBlocksAdmin() });
  }),
);

router.post(
  '/blocks',
  asyncHandler(async (req, res) => {
    res.status(201).json({ block: await createBlock(req.user, req.body || {}) });
  }),
);

router.patch(
  '/blocks/:id',
  asyncHandler(async (req, res) => {
    res.json({ block: await updateBlock(req.user, req.params.id, req.body || {}) });
  }),
);

router.delete(
  '/blocks/:id',
  asyncHandler(async (req, res) => {
    res.json(await deleteBlock(req.user, req.params.id));
  }),
);

router.get(
  '/edges',
  asyncHandler(async (_req, res) => {
    res.json({ edges: await listBlockEdges() });
  }),
);

router.post(
  '/edges',
  asyncHandler(async (req, res) => {
    res.status(201).json({ edge: await createBlockEdge(req.user, req.body || {}) });
  }),
);

router.delete(
  '/edges/:id',
  asyncHandler(async (req, res) => {
    res.json(await deleteBlockEdge(req.user, req.params.id));
  }),
);

router.get(
  '/reports',
  asyncHandler(async (req, res) => {
    res.json({ reports: await listReports({ status: req.query.status || '' }) });
  }),
);

router.patch(
  '/reports/:id',
  asyncHandler(async (req, res) => {
    res.json(await resolveReport(req.user, req.params.id, req.body?.status));
  }),
);

router.get(
  '/logs',
  asyncHandler(async (req, res) => {
    res.json({
      logs: await listAuditLogs({
        limit: req.query.limit,
        offset: req.query.offset,
      }),
    });
  }),
);

router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getSettings() });
  }),
);

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    res.json({ settings: await updateSettings(req.user, req.body || {}) });
  }),
);

router.get(
  '/late',
  asyncHandler(async (_req, res) => {
    res.json(await getLateMonitoring());
  }),
);

router.post(
  '/undo',
  asyncHandler(async (req, res) => {
    res.json(await undoLast(req.user));
  }),
);

export default router;
