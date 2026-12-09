import { el, clear } from '../core/dom.js';
import { lucideIcon } from '../core/lucide.js';
import { themeToggleButton } from '../core/theme.js';
import { getState, isAuthed, isAdmin, selectedBlockLabel } from '../core/store.js';
import { openLocationPicker } from './nav.js';
import { openModal, toast } from './ui.js';
import * as wishlist from '../core/wishlist.js';
import { money } from '../core/format.js';

const NAV = [
  { href: '/', label: 'Jelajah', icon: 'compass' },
  { href: '/kategori', label: 'Kategori', icon: 'grid' },
  { href: '/terdekat', label: 'Terdekat', icon: 'map-pin' },
  { href: '/antrean', label: 'Antrean', icon: 'clock', auth: true },
  { href: '/riwayat', label: 'Riwayat', icon: 'history', auth: true },
  { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', auth: true },
  { href: '/inbox', label: 'Inbox', icon: 'mail', auth: true },
  { href: '/bantuan', label: 'Bantuan', icon: 'help' },
];

let root = null;
let refs = {};
let wired = false;

function build() {
  const searchInput = el('input', {
    class: 'pp-ms-search__input',
    type: 'search',
    placeholder: 'Cari barang di komunitas…',
    'aria-label': 'Cari barang',
  });

  const search = el(
    'form',
    {
      class: 'pp-ms-search',
      onsubmit: (event) => {
        event.preventDefault();
        const term = searchInput.value.trim();
        location.hash = `/?q=${encodeURIComponent(term)}`;
      },
    },
    lucideIcon('search', { size: 17 }),
    searchInput,
  );

  const nav = el('nav', { class: 'pp-ms-nav', 'aria-label': 'Navigasi marketplace' });
  refs.nav = nav;

  const categories = el('div', { class: 'pp-ms-categories' });
  refs.categories = categories;

  const location = el(
    'button',
    { class: 'pp-ms-location', type: 'button', onclick: () => openLocationPicker() },
    lucideIcon('map-pin', { size: 16 }),
    el('span', { class: 'pp-grow' }, el('span', { class: 'pp-ms-location__label', text: 'Lokasi' }), el('strong', { class: 'pp-ms-location__value', text: selectedBlockLabel() })),
    lucideIcon('chevron-right', { size: 14 }),
  );
  refs.location = location;

  const wishCount = el('span', { class: 'pp-ms-wish__count', text: String(wishlist.count()) });
  const wish = el(
    'button',
    { class: 'pp-ms-wish', type: 'button', onclick: openWishlist },
    lucideIcon('heart', { size: 17 }),
    el('span', { text: 'Tersimpan' }),
    wishCount,
  );
  refs.wishCount = wishCount;

  const account = el('div', { class: 'pp-ms-account' });
  refs.account = account;

  root = el(
    'aside',
    { class: 'pp-market-sidebar', id: 'pp-market-sidebar', 'aria-label': 'Marketplace' },
    el(
      'div',
      { class: 'pp-ms-head' },
      el(
        'div',
        { class: 'pp-ms-brand' },
        el('img', { src: '/assets/logo-mark.svg', alt: '', width: 32, height: 32 }),
        el('strong', { text: 'Marketplace' }),
      ),
      themeToggleButton({ className: 'pp-theme-toggle--sidebar' }),
    ),
    search,
    el('div', { class: 'pp-ms-scroll' }, nav, location, categories, wish),
    el(
      'div',
      { class: 'pp-ms-foot' },
      el(
        'a',
        { class: 'pp-btn pp-ms-cta', href: '#/pasang-barang' },
        lucideIcon('plus', { size: 18 }),
        el('span', { text: 'Pasang barang' }),
      ),
      account,
    ),
  );

  if (!wired) {
    wired = true;
    window.addEventListener('pp:route', () => updateActive());
    window.addEventListener('pp:wishlist', (event) => {
      if (refs.wishCount) refs.wishCount.textContent = String(event.detail?.items?.length ?? 0);
    });
  }
  return root;
}

function navItem(item) {
  return el(
    'a',
    { class: 'pp-ms-nav__item', href: `#${item.href}`, 'data-nav': item.href },
    lucideIcon(item.icon, { size: 19 }),
    el('span', { text: item.label }),
  );
}

function catItem(category) {
  return el(
    'a',
    {
      class: 'pp-ms-cat',
      href: `#/?kategori=${encodeURIComponent(category.slug || category.id)}`,
    },
    el('span', { class: 'pp-ms-cat__dot' }),
    el('span', { class: 'pp-grow pp-truncate', text: category.name }),
    category.item_count ? el('span', { class: 'pp-ms-cat__count', text: String(category.item_count) }) : null,
  );
}

export function updateMarketSidebar() {
  if (!root) return;
  const state = getState();
  const authed = isAuthed();

  clear(refs.nav);
  for (const item of NAV) {
    if (item.auth && !authed) continue;
    refs.nav.appendChild(navItem(item));
  }
  if (isAdmin()) refs.nav.appendChild(navItem({ href: '/admin', label: 'Admin RT', icon: 'shield' }));

  refs.location.querySelector('.pp-ms-location__value').textContent = selectedBlockLabel();

  clear(refs.categories);
  refs.categories.appendChild(
    el('div', { class: 'pp-ms-section-label', text: 'KATEGORI' }),
  );
  const roots = (state.categories || []).slice(0, 6);
  if (roots.length) {
    refs.categories.appendChild(el('div', {}, roots.map(catItem)));
    refs.categories.appendChild(
      el('a', { class: 'pp-ms-more', href: '#/kategori' }, el('span', { text: 'Semua kategori' }), lucideIcon('chevron-right', { size: 13 })),
    );
  } else {
    refs.categories.appendChild(el('p', { class: 'pp-ms-hint', text: 'Memuat kategori…' }));
  }

  clear(refs.account);
  if (authed) {
    refs.account.appendChild(
      el(
        'div',
        { class: 'pp-ms-user' },
        el('span', { class: 'pp-avatar pp-avatar--sm', text: (state.user.name || 'W').slice(0, 1).toUpperCase() }),
        el(
          'div',
          { class: 'pp-grow' },
          el('div', { class: 'pp-truncate', style: { fontWeight: '700' }, text: state.user.name || 'Warga' }),
          el('div', { class: 'pp-xs', text: state.user.block_name || 'Warga komunitas' }),
        ),
        el('a', { class: 'pp-btn pp-btn--icon', href: '#/dashboard', 'aria-label': 'Buka dashboard' }, lucideIcon('chevron-right', { size: 16 })),
      ),
    );
  } else {
    refs.account.appendChild(
      el('div', { class: 'pp-ms-auth' },
        el('a', { class: 'pp-btn pp-btn--secondary pp-btn--sm pp-grow', href: '#/masuk', text: 'Masuk' }),
        el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm pp-grow', href: '#/daftar', text: 'Daftar' }),
      ),
    );
  }

  refs.wishCount.textContent = String(wishlist.count());
  updateActive();
}

function updateActive() {
  if (!refs.nav) return;
  const path = (location.hash.replace(/^#/, '').split('?')[0] || '/').replace(/\/+$/, '') || '/';
  refs.nav.querySelectorAll('[data-nav]').forEach((link) => {
    const href = link.dataset.nav;
    const active = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
    link.classList.toggle('is-active', active);
  });
}

function openWishlist() {
  const saved = wishlist.list();
  const body = el('div', { class: 'pp-stack' });
  if (!saved.length) {
    body.appendChild(el('p', { class: 'pp-small pp-muted', text: 'Belum ada barang tersimpan. Ketuk ikon hati pada kartu barang untuk menyimpannya.' }));
  } else {
    for (const item of saved) {
      body.appendChild(
        el('div', { class: 'pp-mod-row' },
          el('img', { class: 'pp-mod-row__thumb', src: item.photo, alt: item.name, onerror: (e) => { e.currentTarget.src = '/assets/item-fallback.svg'; } }),
          el('div', { class: 'pp-grow' },
            el('div', { class: 'pp-mod-row__title', text: item.name }),
            el('div', { class: 'pp-mod-row__meta', text: item.price ? money(item.price) : 'Gratis' }),
          ),
          el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${item.id}`, text: 'Lihat' }),
          el('button', { class: 'pp-btn pp-btn--icon', type: 'button', 'aria-label': 'Hapus', onclick: (e) => { wishlist.toggle(item); e.currentTarget.closest('.pp-mod-row').remove(); } }, lucideIcon('x', { size: 15 })),
        ),
      );
    }
  }

  const modal = openModal({
    title: 'Barang tersimpan',
    subtitle: `${saved.length} barang dalam wishlist kamu`,
    body,
    footer: [
      saved.length ? el('button', { class: 'pp-btn pp-btn--ghost', type: 'button', text: 'Kosongkan', onclick: () => { wishlist.clear(); body.replaceChildren(el('p', { class: 'pp-small pp-muted', text: 'Wishlist sudah dikosongkan.' })); } }) : null,
      el('button', { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Tutup', onclick: () => modal.close() }),
    ],
  });
}

export function mountMarketSidebar(container) {
  if (!root) build();
  container.appendChild(root);
  updateMarketSidebar();
  return root;
}
