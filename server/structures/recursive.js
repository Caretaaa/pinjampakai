/**
 * REKURSIF — perhitungan dan penelusuran kategori bertingkat.
 * Semua fungsi di sini benar-benar memanggil dirinya sendiri untuk menurunkan
 * subtree, sehingga jumlah barang pada kategori induk mencakup seluruh anak.
 */
import { CategoryTree } from './categoryTree.js';

function isAvailable(item) {
  return (item?.availability || 'available') === 'available';
}

/** Kumpulkan id node + seluruh turunannya secara rekursif. */
export function collectDescendantIds(tree, id, seen = new Set()) {
  const node = tree instanceof CategoryTree ? tree.getNode(id) : tree;
  if (!node || seen.has(String(node.id))) return [];
  seen.add(String(node.id));
  const ids = [node.id];
  for (const child of node.children || []) {
    ids.push(...collectDescendantIds(tree, child.id, seen));
  }
  return ids;
}

/**
 * Hitung barang pada satu kategori + seluruh subkategori.
 * Item hanya dihitung sekali walau fungsi rekursif menyusuri banyak cabang.
 */
export function countItemsRecursive(tree, id, items, { onlyAvailable = false } = {}) {
  const node = tree instanceof CategoryTree ? tree.getNode(id) : tree;
  if (!node) return 0;
  const ids = new Set(collectDescendantIds(tree, node.id));
  let total = 0;
  for (const item of items) {
    if (!ids.has(String(item.category_id))) continue;
    if (onlyAvailable && !isAvailable(item)) continue;
    total += 1;
  }
  return total;
}

export function countAvailableRecursive(tree, id, items) {
  return countItemsRecursive(tree, id, items, { onlyAvailable: true });
}

/** Rincian per kategori: total, tersedia, dan jumlah langsung (tanpa anak). */
export function countCategoryBreakdown(tree, items) {
  const breakdown = {};
  const visit = (node) => {
    const descendantIds = new Set(collectDescendantIds(tree, node.id));
    const inSubtree = items.filter((item) =>
      descendantIds.has(String(item.category_id)),
    );
    breakdown[String(node.id)] = {
      total: inSubtree.length,
      available: inSubtree.filter(isAvailable).length,
      direct: items.filter(
        (item) => String(item.category_id) === String(node.id),
      ).length,
    };
    for (const child of node.children || []) visit(child);
  };
  for (const root of tree.getRoots()) visit(root);
  return breakdown;
}

export function findAllByCategory(
  tree,
  id,
  items,
  { includeDescendants = true } = {},
) {
  const ids = includeDescendants
    ? new Set(collectDescendantIds(tree, id))
    : new Set([String(id)]);
  return items.filter((item) => ids.has(String(item.category_id)));
}

/** Cari node kategori berdasarkan term (rekursif), hasil + path. */
export function searchTree(tree, term) {
  return tree.search(term);
}

/** Statistik ringkas untuk dashboard algoritma. */
export function summarizeTree(tree, items) {
  let categories = 0;
  let leaves = 0;
  tree.traverse((node, _depth, _parent) => {
    categories += 1;
    if (!node.children || node.children.length === 0) leaves += 1;
  });
  const breakdown = countCategoryBreakdown(tree, items);
  const totals = Object.values(breakdown).reduce(
    (acc, row) => ({
      total: acc.total + row.direct,
      available: acc.available + (row.direct > 0 ? row.available : 0),
    }),
    { total: 0, available: 0 },
  );
  return { categories, leaves, totals, breakdown };
}
