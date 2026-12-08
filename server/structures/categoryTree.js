/**
 * TREE — Kategori barang bertingkat.
 * Data kategori dari database bersifat flat (parent_id). Kelas ini membangun
 * pohon (n-ary tree) dan menyediakan penelusuran, pencarian, dan path kategori.
 *
 * Kompleksitas build: O(n). traverse/search: O(n). getPath/depthOf: O(h).
 */
export class CategoryTree {
  constructor(rows = []) {
    this.byId = new Map();
    this.roots = [];
    this.nodes = [];
    this.build(rows);
  }

  /** Bangun ulang pohon dari baris flat { id, name, slug, parent_id, icon, sort_order }. */
  build(rows) {
    this.byId.clear();
    this.roots = [];

    for (const row of rows) {
      const node = { ...row, children: [] };
      this.byId.set(String(node.id), node);
    }

    for (const node of this.byId.values()) {
      const parent =
        node.parent_id != null ? this.byId.get(String(node.parent_id)) : null;
      // Self-reference atau parent tidak dikenal diperlakukan sebagai root
      // agar struktur tetap valid (mencegah siklus).
      if (parent && parent !== node) parent.children.push(node);
      else this.roots.push(node);
    }

    const sortNodes = (list) => {
      list.sort(
        (a, b) =>
          Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) ||
          String(a.name).localeCompare(String(b.name), 'id'),
      );
      for (const node of list) sortNodes(node.children);
    };
    sortNodes(this.roots);

    this.nodes = [...this.byId.values()];
    return this.roots;
  }

  get size() {
    return this.byId.size;
  }

  getRoots() {
    return this.roots;
  }

  getNode(id) {
    return this.byId.get(String(id)) || null;
  }

  getChildren(id) {
    if (id == null) return this.roots;
    const node = this.getNode(id);
    return node ? node.children : [];
  }

  getPath(id) {
    const path = [];
    const seen = new Set();
    let node = this.getNode(id);
    while (node && !seen.has(node.id)) {
      seen.add(node.id);
      path.unshift(node);
      node = node.parent_id != null ? this.getNode(node.parent_id) : null;
    }
    return path;
  }

  getSubtree(id) {
    const node = this.getNode(id);
    return node ? node : null;
  }

  getDescendantIds(id) {
    const result = [];
    const walk = (node) => {
      if (!node) return;
      result.push(node.id);
      for (const child of node.children) walk(child);
    };
    walk(this.getNode(id));
    return result;
  }

  depthOf(id) {
    return Math.max(this.getPath(id).length - 1, -1);
  }

  /** DFS pre-order. cb(node, depth, parent). */
  traverse(callback) {
    const walk = (node, depth, parent) => {
      callback(node, depth, parent);
      for (const child of node.children) walk(child, depth + 1, node);
    };
    for (const root of this.roots) walk(root, 0, null);
  }

  /** Pencarian case-insensitive pada nama/slug. Hasil menyertakan path. */
  search(term) {
    const query = String(term || '').trim().toLowerCase();
    if (!query) return [];
    return this.nodes
      .filter(
        (node) =>
          String(node.name).toLowerCase().includes(query) ||
          String(node.slug || '').toLowerCase().includes(query),
      )
      .map((node) => ({ ...node, path: this.getPath(node.id) }));
  }

  insert(node) {
    const next = { ...node, children: [] };
    this.byId.set(String(next.id), next);
    const parent =
      next.parent_id != null ? this.getNode(next.parent_id) : null;
    if (parent && parent !== next) parent.children.push(next);
    else this.roots.push(next);
    this.nodes = [...this.byId.values()];
    return next;
  }
}

export function flattenTree(tree) {
  const rows = [];
  const walk = (nodes) => {
    for (const node of nodes) {
      const { children, ...row } = node;
      rows.push(row);
      walk(children || []);
    }
  };
  walk(Array.isArray(tree) ? tree : tree.getRoots());
  return rows;
}

export function toNested(rows) {
  return new CategoryTree(rows).getRoots();
}
