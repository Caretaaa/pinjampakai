/**
 * STACK — riwayat aktivitas (LIFO) untuk fitur undo.
 * Aksi terbaru berada di puncak. Undo hanya boleh membatalkan aksi teratas
 * agar urutan perubahan tetap konsisten dan tidak membatalkan transaksi aktif.
 *
 * push/pop/peek: O(1); find/remove: O(n).
 */
export class ActivityStack {
  constructor(entries = []) {
    // entries diurutkan dari paling lama ke paling baru.
    this._items = Array.isArray(entries) ? [...entries] : [];
  }

  get size() {
    return this._items.length;
  }

  isEmpty() {
    return this._items.length === 0;
  }

  push(action) {
    this._items.push(action);
    return action;
  }

  pop() {
    return this._items.pop() ?? null;
  }

  peek() {
    return this._items.length ? this._items[this._items.length - 1] : null;
  }

  /** Top of stack pertama. */
  toArray() {
    return [...this._items].reverse();
  }

  find(predicateOrId) {
    const predicate =
      typeof predicateOrId === 'function'
        ? predicateOrId
        : (action) => String(action?.id) === String(predicateOrId);
    for (let i = this._items.length - 1; i >= 0; i -= 1) {
      if (predicate(this._items[i])) return this._items[i];
    }
    return null;
  }

  remove(predicateOrId) {
    const predicate =
      typeof predicateOrId === 'function'
        ? predicateOrId
        : (action) => String(action?.id) === String(predicateOrId);
    const index = this._items.findIndex(predicate);
    if (index === -1) return null;
    return this._items.splice(index, 1)[0];
  }

  clear() {
    this._items = [];
  }
}
