/**
 * LINKED LIST — daftar barang yang tersedia (singly linked list).
 * Dipakai sebagai indeks ketersediaan di memori: saat barang dipinjam, node
 * dihapus; saat dikembalikan dan tidak ada antrean, node dimasukkan kembali.
 * Sumber kebenaran tetap database — list dibangun ulang (sync) setelah commit.
 *
 * insert/search/delete: O(n); traversal: O(n).
 */
class ListNode {
  constructor(item) {
    this.item = item;
    this.next = null;
  }
}

export class LinkedList {
  constructor(items = []) {
    this._head = null;
    this._size = 0;
    for (const item of items) this.insert(item);
  }

  get size() {
    return this._size;
  }

  get head() {
    return this._head ? this._head.item : null;
  }

  isEmpty() {
    return this._size === 0;
  }

  /** position: 'tail' (default) atau 'head'. */
  insert(item, position = 'tail') {
    if (item == null) return null;
    const node = new ListNode(item);
    if (!this._head || position === 'head') {
      node.next = this._head;
      this._head = node;
    } else {
      let cursor = this._head;
      while (cursor.next) cursor = cursor.next;
      cursor.next = node;
    }
    this._size += 1;
    return item;
  }

  search(predicateOrValue) {
    const predicate =
      typeof predicateOrValue === 'function'
        ? predicateOrValue
        : (item) => String(item?.id) === String(predicateOrValue);
    let cursor = this._head;
    while (cursor) {
      if (predicate(cursor.item)) return cursor.item;
      cursor = cursor.next;
    }
    return null;
  }

  delete(predicateOrValue) {
    const predicate =
      typeof predicateOrValue === 'function'
        ? predicateOrValue
        : (item) => String(item?.id) === String(predicateOrValue);
    let previous = null;
    let cursor = this._head;
    while (cursor) {
      if (predicate(cursor.item)) {
        if (previous) previous.next = cursor.next;
        else this._head = cursor.next;
        this._size -= 1;
        return cursor.item;
      }
      previous = cursor;
      cursor = cursor.next;
    }
    return null;
  }

  deleteById(id) {
    return this.delete(id);
  }

  traverse(callback) {
    let cursor = this._head;
    let index = 0;
    while (cursor) {
      callback(cursor.item, index);
      cursor = cursor.next;
      index += 1;
    }
  }

  toArray() {
    const items = [];
    this.traverse((item) => items.push(item));
    return items;
  }
}
