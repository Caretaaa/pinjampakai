/**
 * Helper DOM kecil tanpa framework.
 * Semua data pengguna ditulis lewat textContent — tidak ada innerHTML untuk
 * konten dari API. `html` hanya dipakai untuk ikon SVG konstanta internal.
 */

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class' || key === 'className') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  append(node, children);
  return node;
}

export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    parent.appendChild(
      child instanceof Node ? child : document.createTextNode(String(child)),
    );
  }
  return parent;
}

export function frag(...children) {
  const node = document.createDocumentFragment();
  append(node, children);
  return node;
}

export function clear(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function mount(parent, ...children) {
  clear(parent);
  append(parent, children);
  return parent;
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function on(target, type, selector, handler) {
  target.addEventListener(type, (event) => {
    const match = event.target.closest(selector);
    if (match && target.contains(match)) handler(event, match);
  });
}

export function debounce(fn, wait = 260) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/** Fokus ke elemen tanpa memicu scroll halaman. */
export function focusSoft(node) {
  try {
    node?.focus({ preventScroll: true });
  } catch {
    node?.focus?.();
  }
}

export function documentTitle(title) {
  document.title = title ? `${title} · PinjamPakai` : 'PinjamPakai · Perpustakaan Barang Warga';
}
