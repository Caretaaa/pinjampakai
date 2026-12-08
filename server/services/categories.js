import { one, query } from '../db/index.js';
import { CategoryTree } from '../structures/categoryTree.js';
import { countCategoryBreakdown, countItemsRecursive } from '../structures/recursive.js';
import { AppError } from '../utils/errors.js';
import * as validate from '../utils/validate.js';

export async function loadCategoryData(tx = null) {
  const q = tx ? tx.query.bind(tx) : query;
  const [rows, itemRows] = await Promise.all([
    q('SELECT * FROM categories ORDER BY sort_order, name'),
    q(`SELECT id, category_id, availability FROM items WHERE moderation_status = 'active'`),
  ]);
  const tree = new CategoryTree(rows);
  const breakdown = countCategoryBreakdown(tree, itemRows);

  const serialize = (node) => ({
    id: node.id,
    name: node.name,
    slug: node.slug,
    icon: node.icon,
    parent_id: node.parent_id,
    sort_order: node.sort_order,
    item_count: breakdown[node.id]?.total ?? 0,
    available_count: breakdown[node.id]?.available ?? 0,
    children: (node.children || []).map(serialize),
  });

  return {
    rows,
    tree,
    items: itemRows,
    breakdown,
    nested: tree.getRoots().map(serialize),
  };
}

export async function getCategoriesForApi() {
  const { nested, tree } = await loadCategoryData();
  return {
    categories: nested,
    flat: tree.nodes.map(({ children, ...node }) => node),
  };
}

export async function getCategoryTreeOrThrow() {
  const data = await loadCategoryData();
  return data;
}

export function resolveCategory(tree, value) {
  if (!value) return null;
  return (
    tree.getNode(value) ||
    tree.nodes.find((node) => node.slug === String(value).toLowerCase()) ||
    null
  );
}

export function categoryStatsFor(tree, items, categoryId) {
  return {
    total: countItemsRecursive(tree, categoryId, items),
    available: countItemsRecursive(tree, categoryId, items, { onlyAvailable: true }),
  };
}

async function assertBlock(blockId) {
  const block = await one('SELECT id FROM blocks WHERE id = $1', [blockId]);
  if (!block) throw AppError.validation('Blok tidak ditemukan.', { field: 'block_id' });
  return blockId;
}

/** Kategori induk tidak bisa dipilih sebagai kategori barang (harus daun). */
export async function validateCategoryLeaf(categoryId, tx = null) {
  const q = tx ? tx.query.bind(tx) : query;
  const rows = await q('SELECT id, name, parent_id FROM categories WHERE id = $1', [categoryId]);
  const category = rows[0];
  if (!category) {
    throw AppError.validation('Kategori tidak ditemukan.', { field: 'category_id' });
  }
  const children = await q('SELECT id FROM categories WHERE parent_id = $1 LIMIT 1', [categoryId]);
  if (children.length) {
    throw AppError.validation('Pilih subkategori yang lebih spesifik.', {
      field: 'category_id',
    });
  }
  return category;
}

export async function createCategory(payload, actorId) {
  const name = validate.text(payload.name, 'Nama kategori', { min: 2, max: 50 });
  const slug = validate
    .text(payload.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'Slug', {
      min: 2,
      max: 60,
    })
    .replace(/^-+|-+$/g, '');
  const parentId = payload.parent_id || null;
  if (parentId) {
    const parent = await one('SELECT id FROM categories WHERE id = $1', [parentId]);
    if (!parent) throw AppError.validation('Kategori induk tidak ditemukan.', { field: 'parent_id' });
  }
  if (await one('SELECT id FROM categories WHERE slug = $1', [slug])) {
    throw AppError.conflict('Slug kategori sudah dipakai.');
  }
  const id = `cat_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await query(
    `INSERT INTO categories (id, name, slug, parent_id, icon, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, name, slug, parentId, payload.icon || 'box', Number(payload.sort_order) || 0],
  );
  return { id, name, slug, parent_id: parentId, icon: payload.icon || 'box' };
}

export async function updateCategory(id, payload) {
  const current = await one('SELECT * FROM categories WHERE id = $1', [id]);
  if (!current) throw AppError.notFound('Kategori tidak ditemukan.');
  const name = payload.name !== undefined
    ? validate.text(payload.name, 'Nama kategori', { min: 2, max: 50 })
    : current.name;
  const icon = payload.icon !== undefined ? String(payload.icon).slice(0, 30) : current.icon;
  const sortOrder = payload.sort_order !== undefined
    ? validate.integer(payload.sort_order, 'Urutan', { min: 0, max: 999 })
    : current.sort_order;
  const parentId = payload.parent_id !== undefined ? payload.parent_id || null : current.parent_id;
  if (parentId === id) throw AppError.validation('Kategori tidak bisa menjadi induk dirinya sendiri.');
  if (parentId) {
    const parent = await one('SELECT id FROM categories WHERE id = $1', [parentId]);
    if (!parent) throw AppError.validation('Kategori induk tidak ditemukan.');
  }
  await query(
    `UPDATE categories SET name = $1, icon = $2, sort_order = $3, parent_id = $4 WHERE id = $5`,
    [name, icon, sortOrder, parentId, id],
  );
  return one('SELECT * FROM categories WHERE id = $1', [id]);
}

export async function deleteCategory(id) {
  const used = await one('SELECT id FROM items WHERE category_id = $1 LIMIT 1', [id]);
  if (used) throw AppError.conflict('Kategori masih dipakai barang. Pindahkan barang terlebih dahulu.');
  const children = await one('SELECT id FROM categories WHERE parent_id = $1 LIMIT 1', [id]);
  if (children) throw AppError.conflict('Hapus subkategori terlebih dahulu.');
  const category = await one('SELECT * FROM categories WHERE id = $1', [id]);
  if (!category) throw AppError.notFound('Kategori tidak ditemukan.');
  await query('DELETE FROM categories WHERE id = $1', [id]);
  return category;
}

export { assertBlock };
