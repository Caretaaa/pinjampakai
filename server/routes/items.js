import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { listItems, getItemDetail, createItem, updateItem, deleteItem, listMyItems } from '../services/items.js';
import { getItemQueue } from '../services/requests.js';
import { requestContact } from '../services/contact.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await listItems({ viewer: req.user, filters: req.query }));
  }),
);

router.get(
  '/mine',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ items: await listMyItems(req.user.id) });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ item: await getItemDetail(req.params.id, req.user) });
  }),
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const item = await createItem(req.user, req.body || {});
    res.status(201).json({ item });
  }),
);

router.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const item = await updateItem(req.params.id, req.user, req.body || {});
    res.json({ item });
  }),
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await deleteItem(req.params.id, req.user);
    res.json({ ok: true });
  }),
);

router.get(
  '/:id/queue',
  asyncHandler(async (req, res) => {
    res.json(await getItemQueue(req.params.id, req.user));
  }),
);

router.post(
  '/:id/contact',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(201).json(await requestContact(req.user, req.params.id, req.body || {}));
  }),
);

export default router;
