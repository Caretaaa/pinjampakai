/**
 * QUEUE — antrean peminjaman FIFO.
 * Entri paling depan adalah peminjam yang berhak mendapat giliran berikutnya.
 * Operasi inti: enqueue O(1), dequeue O(1) (indeks kepala, tanpa shift array),
 * peek O(1), removeById O(n) untuk pembatalan antrean.
 */
export class Queue {
  constructor(entries = []) {
    this._items = Array.isArray(entries) ? [...entries] : [];
    this._head = 0;
  }

  get size() {
    return this._items.length - this._head;
  }

  isEmpty() {
    return this.size === 0;
  }

  enqueue(entry) {
    this._items.push(entry);
    return entry;
  }

  dequeue() {
    if (this.isEmpty()) return null;
    const entry = this._items[this._head];
    this._items[this._head] = undefined;
    this._head += 1;
    if (this._head > 32 && this._head * 2 > this._items.length) this._compact();
    return entry;
  }

  peek() {
    return this.isEmpty() ? null : this._items[this._head];
  }

  toArray() {
    return this._items.slice(this._head);
  }

  removeById(id) {
    const list = this.toArray();
    const index = list.findIndex((entry) => String(entry.id) === String(id));
    if (index === -1) return null;
    const [removed] = list.splice(index, 1);
    this._items = list;
    this._head = 0;
    return removed;
  }

  clear() {
    this._items = [];
    this._head = 0;
  }

  _compact() {
    this._items = this.toArray();
    this._head = 0;
  }

  [Symbol.iterator]() {
    return this.toArray()[Symbol.iterator]();
  }
}
