/** Wishlist lokal (localStorage) — tidak mengubah data/API server. */
const KEY = 'pp_wishlist';

function load() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

let items = load();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* abaikan bila storage penuh/diblokir */
  }
  window.dispatchEvent(new CustomEvent('pp:wishlist', { detail: { items: [...items] } }));
}

export function list() {
  return [...items];
}

export function count() {
  return items.length;
}

export function has(id) {
  return items.some((item) => item.id === id);
}

export function toggle(item) {
  if (!item?.id) return { added: false, item };
  const exists = has(item.id);
  if (exists) items = items.filter((entry) => entry.id !== item.id);
  else {
    items = [
      {
        id: item.id,
        name: item.name || 'Barang',
        photo: item.photos?.[0] || '/assets/item-fallback.svg',
        price: item.deposit || item.fee || 0,
      },
      ...items,
    ];
  }
  save();
  return { added: !exists, item };
}

export function clear() {
  items = [];
  save();
}
