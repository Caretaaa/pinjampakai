import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { listBlocks } from '../services/auth.js';
import { getCategoriesForApi, loadCategoryData } from '../services/categories.js';
import { getNeighborhood } from '../services/neighborhood.js';
import { getStructuresOverview } from '../services/structures.js';
import { getSettings } from '../services/admin.js';
import { query } from '../db/index.js';

const router = Router();

router.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    res.json(await getCategoriesForApi());
  }),
);

router.get(
  '/categories/:id/items',
  asyncHandler(async (req, res) => {
    const { tree, items } = await loadCategoryData();
    const node = tree.getNode(req.params.id) || tree.nodes.find((n) => n.slug === req.params.id);
    if (!node) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const ids = new Set(tree.getDescendantIds(node.id));
    res.json({
      category: { id: node.id, name: node.name },
      items: items.filter((item) => ids.has(item.category_id)),
    });
  }),
);

router.get(
  '/blocks',
  asyncHandler(async (_req, res) => {
    res.json({ blocks: await listBlocks() });
  }),
);

router.get(
  '/community',
  asyncHandler(async (_req, res) => {
    const [settings, blocks, counts] = await Promise.all([
      getSettings(),
      listBlocks(),
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM users WHERE status = 'active') AS members,
           (SELECT COUNT(*)::int FROM items WHERE moderation_status = 'active') AS items,
           (SELECT COUNT(*)::int FROM loans) AS loans,
           (SELECT COUNT(*)::int FROM items WHERE availability = 'available' AND moderation_status = 'active') AS available`,
      ),
    ]);
    res.json({
      name: settings.community_name,
      city: settings.city,
      address: settings.address,
      allow_queue: settings.allow_queue !== false,
      contact_policy: settings.contact_policy,
      blocks,
      counts: counts[0] || {},
    });
  }),
);

router.get(
  '/nearby',
  asyncHandler(async (req, res) => {
    const fromBlockId = req.query.block_id || req.user?.block_id || null;
    res.json(
      await getNeighborhood({
        fromBlockId,
        categoryId: req.query.category || null,
        limit: req.query.limit,
      }),
    );
  }),
);

router.get(
  '/structures',
  asyncHandler(async (req, res) => {
    res.json(await getStructuresOverview(req.user));
  }),
);

export default router;
