import { el, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import {
  getState,
  isAuthed,
  isAdmin,
  selectedBlockId,
  selectedBlockLabel,
  setSelectedBlock,
  communityName,
  loadSession,
  setUnread,
} from '../core/store.js';
import { meApi, authApi } from '../core/api.js';
import { themeToggleButton } from '../core/theme.js';
import { avatar, badge, toast, toastError, openModal } from './ui.js';
import { timeAgo } from '../core/format.js';

let chromeRoot = null;
let wired = false;

const NAV_LINKS = [
  { href: '/', label: 'Jelajah', icon: 'compass' },
  { href: '/kategori', label: 'Kategori', icon: 'grid' },
  { href: '/terdekat', label: 'Terdekat', icon: 'map' },
  { href: '/antrean', label: 'Antrean', icon: 'clock', auth: true },
  { href: '/riwayat', label: 'Riwayat', icon: 'history', auth: true },
  { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', auth: true },
  { href: '/barang-saya', label: 'Barang saya', icon: 'box', auth: true },
  { href: '/permintaan-saya', label: 'Permintaan saya', icon: 'inbox', auth: true },
  { href: '/inbox', label: 'Inbox', icon: 'mail', auth: true },
  { href: '/bantuan', label: 'Bantuan', icon: 'help' },
  { href: '/struktur', label: 'Struktur data', icon: 'list' },
];

const TYPE_ICONS = {
  request: 'inbox',
  queue: 'clock',
  late: 'alert',
  contact: 'phone',
  chat: 'mail',
  approval: 'checkCircle',
  rejection: 'alert',
  payment: 'checkCircle',
  due: 'calendar',
  welcome: 'sparkles',
  moderation: 'shield',
  return: 'checkCircle',
  info: 'bell',
};

function currentPath() {
  return (location.hash.replace(/^#/, '').split('?')[0] || '/').replace(/\/+$/, '') || '/';
}

function isActive(href) {
  const path = currentPath();
  if (href === '/') return path === '/';
  return path === href || path.startsWith(`${href}/`);
}

function markActive(root) {
  root.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('is-active', isActive(link.dataset.nav));
  });
}

function brandLockup() {
  return el(
    'a',
    { class: 'pp-brand', href: '#/', 'aria-label': 'PinjamPakai — beranda' },
    el('img', { class: 'pp-brand__mark', src: '/assets/logo-mark.svg', alt: '', width: 38, height: 38 }),
    el(
      'span',
      { class: 'pp-brand__text' },
      el('span', { class: 'pp-brand__name' }, 'Pinjam', el('span', { text: 'Pakai' })),
      el('span', { class: 'pp-brand__tagline pp-hide-mobile', text: 'Barang rumah, dipakai bersama' }),
    ),
  );
}

function searchForm() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const input = el('input', {
    class: 'pp-nav-search__input',
    type: 'search',
    name: 'q',
    placeholder: 'Cari bor, tenda, projector…',
    'aria-label': 'Cari barang',
    value: params.get('q') || '',
    autocomplete: 'off',
  });
  const form = el(
    'form',
    {
      class: 'pp-nav-search',
      role: 'search',
      onsubmit: (event) => {
        event.preventDefault();
        const term = input.value.trim();
        location.hash = `/?q=${encodeURIComponent(term)}`;
        input.blur();
      },
    },
    icon('search', { size: 18, className: 'pp-nav-search__icon' }),
    input,
    el('span', { class: 'pp-nav-search__key', text: '/' }),
  );
  return form;
}

function locationButton() {
  return el(
    'button',
    {
      class: 'pp-locpicker',
      type: 'button',
      title: 'Pilih blok lokasi',
      onclick: openLocationPicker,
    },
    icon('pin', { size: 16 }),
    el('span', { class: 'pp-locpicker__label', text: 'Lokasi' }),
    el('strong', { text: selectedBlockLabel() }),
  );
}

export function openLocationPicker() {
  const state = getState();
  const list = el('div', { class: 'pp-stack' });

  for (const block of state.blocks) {
    const active = block.id === selectedBlockId();
    list.appendChild(
      el(
        'button',
        {
          type: 'button',
          class: `pp-block-card pp-block-card--active-hover${active ? ' pp-block-card--active' : ''}`,
          style: { textAlign: 'left', cursor: 'pointer' },
          onclick: () => {
            setSelectedBlock(block.id);
            modal.close();
            location.hash = `/terdekat?block=${encodeURIComponent(block.id)}`;
            toast({ title: 'Lokasi diperbarui', body: block.name, tone: 'success' });
          },
        },
        el(
          'div',
          { class: 'pp-block-card__head' },
          el('span', { class: 'pp-block-card__name', text: block.name }),
          active ? badge('Dipilih', 'available') : el('span', { class: 'pp-block-card__dist', text: `${block.member_count || 0} warga` }),
        ),
        block.description ? el('div', { class: 'pp-block-card__path', text: block.description }) : null,
      ),
    );
  }

  if (!state.blocks.length) {
    list.appendChild(el('p', { class: 'pp-small pp-muted', text: 'Daftar blok belum tersedia.' }));
  }

  const modal = openModal({
    title: 'Pilih lokasi blokmu',
    subtitle: 'Dipakai untuk menghitung jarak lewat graph blok warga.',
    body: list,
    footer: [
      el('button', { class: 'pp-btn pp-btn--secondary', type: 'button', text: 'Tutup', onclick: () => modal.close() }),
    ],
  });
}

/* ------------------------------------------------------------- notifikasi */

async function openNotifications(anchor) {
  const existing = anchor.querySelector('.pp-popover');
  if (existing) {
    existing.classList.toggle('is-open');
    return;
  }

  const panel = el('div', { class: 'pp-popover pp-notif-panel' });
  const unreadLabel = el('span', { class: 'pp-notif-panel__unread', text: 'Memuat…' });
  panel.appendChild(
    el(
      'div',
      { class: 'pp-notif-panel__head' },
      el('div', {}, el('h3', { text: 'Notifikasi' }), unreadLabel),
      el('button', {
        class: 'pp-btn pp-btn--ghost pp-btn--sm',
        type: 'button',
        text: 'Tandai semua dibaca',
        onclick: async () => {
          try {
            await meApi.markAllRead();
            panel.querySelectorAll('.pp-notif-item').forEach((node) => node.classList.remove('is-unread'));
            unreadLabel.textContent = '0 belum dibaca';
            setUnread(0);
            toast({ title: 'Notifikasi sudah dibaca', tone: 'success' });
          } catch (error) {
            toastError(error);
          }
        },
      }),
    ),
  );
  const list = el('div', { class: 'pp-notif-list' }, el('p', { class: 'pp-small pp-muted', style: { padding: '16px' }, text: 'Memuat notifikasi…' }));
  panel.appendChild(list);
  anchor.appendChild(panel);
  requestAnimationFrame(() => panel.classList.add('is-open'));

  try {
    const data = await meApi.notifications(12);
    unreadLabel.textContent = `${Number(data.unread || 0)} belum dibaca`;
    clear(list);
    if (!data.notifications?.length) {
      list.appendChild(
        el(
          'div',
          { class: 'pp-empty pp-empty--compact' },
          el('img', { src: '/assets/empty-bell.svg', alt: '', width: 56, height: 56 }),
          el('p', { class: 'pp-small pp-muted', text: 'Belum ada notifikasi.' }),
        ),
      );
      return;
    }
    for (const note of data.notifications) {
      const item = el(
        'a',
        {
          class: `pp-notif-item${note.is_read ? '' : ' is-unread'}`,
          href: note.link || '#/dashboard',
          onclick: async (event) => {
            event.preventDefault();
            if (!note.is_read) {
              try {
                const result = await meApi.markRead(note.id);
                setUnread(result.unread);
              } catch {
                /* abaikan */
              }
            }
            panel.classList.remove('is-open');
            location.hash = (note.link || '#/dashboard').replace(/^#/, '');
          },
        },
        el(
          'span',
          { class: `pp-notif__icon${note.type === 'late' ? ' pp-notif__icon--late' : note.type === 'queue' ? ' pp-notif__icon--queue' : note.type === 'request' ? ' pp-notif__icon--request' : ''}` },
          icon(TYPE_ICONS[note.type] || 'bell', { size: 15 }),
        ),
        el(
          'span',
          { class: 'pp-grow' },
          el('span', { class: 'pp-notif__title', text: note.title }),
          el('span', { class: 'pp-notif__body', text: note.body }),
          el('span', { class: 'pp-notif__time', text: timeAgo(note.created_at) }),
        ),
        el('span', { class: 'pp-notif__action', text: 'Buka' }),
      );
      list.appendChild(item);
    }
  } catch (error) {
    clear(list);
    list.appendChild(el('p', { class: 'pp-small pp-muted', style: { padding: '16px' }, text: error.message }));
  }
}

/* ---------------------------------------------------------------- accounts */

function userMenu() {
  const state = getState();
  const wrap = el('div', { class: 'pp-usermenu-wrap', style: { position: 'relative' } });
  const button = el(
    'button',
    {
      class: 'pp-usermenu',
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      onclick: () => toggleUserMenu(wrap, button),
    },
    avatar(state.user, 'sm'),
    el('span', { class: 'pp-usermenu__name pp-truncate', text: state.user?.name?.split(' ')[0] || 'Akun' }),
    icon('chevronDown', { size: 14, className: 'pp-usermenu__caret' }),
  );
  wrap.appendChild(button);
  return wrap;
}

function toggleUserMenu(wrap, button) {
  const existing = wrap.querySelector('.pp-popover');
  if (existing) {
    existing.classList.toggle('is-open');
    button.setAttribute('aria-expanded', existing.classList.contains('is-open') ? 'true' : 'false');
    return;
  }
  const state = getState();
  const panel = el(
    'div',
    { class: 'pp-popover pp-menu', role: 'menu' },
    el(
      'div',
      { class: 'pp-menu__head' },
      el('div', { class: 'pp-menu__name', text: state.user?.name || '' }),
      el('div', { class: 'pp-menu__mail', text: state.user?.email || '' }),
      state.user?.role === 'admin' ? badge('Admin RT', 'admin') : null,
    ),
    menuLink('dashboard', 'Dashboard', '/dashboard'),
    menuLink('box', 'Barang saya', '/barang-saya'),
    menuLink('inbox', 'Permintaan saya', '/permintaan-saya'),
    menuLink('mail', 'Inbox', '/inbox'),
    menuLink('clock', 'Antrean', '/antrean'),
    menuLink('history', 'Riwayat', '/riwayat'),
    isAdmin() ? menuLink('shield', 'Panel admin', '/admin') : null,
    el('div', { class: 'pp-menu__separator' }),
    el(
      'button',
      {
        class: 'pp-menu__item pp-menu__item--danger',
        type: 'button',
        onclick: async () => {
          await authApi.logout().catch(() => {});
          await loadSession({ force: true }).catch(() => {});
          location.hash = '/';
          toast({ title: 'Kamu sudah keluar', tone: 'info' });
        },
      },
      icon('logout', { size: 16 }),
      el('span', { text: 'Keluar' }),
    ),
  );
  wrap.appendChild(panel);
  button.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => panel.classList.add('is-open'));
}

function menuLink(iconName, label, href) {
  return el(
    'a',
    { class: 'pp-menu__item', href: `#${href}`, role: 'menuitem' },
    icon(iconName, { size: 16 }),
    el('span', { text: label }),
  );
}

/* ------------------------------------------------------------------ topnav */

export function renderTopnav() {
  const state = getState();
  const authed = isAuthed();

  const notifWrap = el('div', { class: 'pp-notif-wrap', style: { position: 'relative' } });
  if (authed) {
    notifWrap.appendChild(
      el(
        'button',
        {
          class: 'pp-notif-trigger',
          type: 'button',
          'aria-label': 'Notifikasi',
          onclick: () => openNotifications(notifWrap),
        },
        icon('bell', { size: 21 }),
        state.unread > 0
          ? el('span', { class: 'pp-notif__count', text: state.unread > 9 ? '9+' : String(state.unread) })
          : null,
      ),
    );
  }

  const actions = el(
    'div',
    { class: 'pp-nav-actions' },
    themeToggleButton({ className: 'pp-theme-toggle--nav' }),
    el(
      'a',
      { class: 'pp-btn pp-btn--primary pp-btn--sm pp-topnav__cta', href: '#/pasang-barang' },
      icon('plus', { size: 15 }),
      el('span', { text: 'Pasang barang' }),
    ),
    authed ? notifWrap : null,
    authed
      ? userMenu()
      : el(
          'div',
          { class: 'pp-row', style: { gap: '8px' } },
          el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm pp-hide-mobile', href: '#/masuk', text: 'Masuk' }),
          el('a', { class: 'pp-btn pp-btn--primary pp-btn--sm', href: '#/daftar', text: 'Daftar' }),
        ),
    el(
      'button',
      { class: 'pp-burger', type: 'button', 'aria-label': 'Buka menu', onclick: () => toggleDrawer(true) },
      icon('menu', { size: 22 }),
    ),
  );

  return el(
    'header',
    { class: 'pp-topnav', id: 'pp-topnav' },
    el(
      'div',
      { class: 'pp-topnav__inner' },
      brandLockup(),
      searchForm(),
      locationButton(),
      actions,
    ),
  );
}

/* ------------------------------------------------------------------ drawer */

let drawerNode = null;

export function renderDrawer() {
  const authed = isAuthed();
  const state = getState();
  const links = el('nav', { class: 'pp-drawer__nav', 'aria-label': 'Menu utama' });
  for (const link of NAV_LINKS) {
    if (link.auth && !authed) continue;
    if (link.href === '/struktur') continue;
    links.appendChild(
      el(
        'a',
        { class: 'pp-drawer__link', href: `#${link.href}`, 'data-nav': link.href },
        icon(link.icon, { size: 20 }),
        el('span', { text: link.label }),
      ),
    );
  }
  if (isAdmin()) {
    links.appendChild(
      el(
        'a',
        { class: 'pp-drawer__link', href: '#/admin', 'data-nav': '/admin' },
        icon('shield', { size: 20 }),
        el('span', { text: 'Panel admin' }),
      ),
    );
  }
  links.appendChild(
    el(
      'a',
      { class: 'pp-drawer__link', href: '#/struktur', 'data-nav': '/struktur' },
      icon('list', { size: 20 }),
      el('span', { text: 'Struktur data' }),
    ),
  );

  const foot = el('div', { class: 'pp-drawer__foot' });
  if (authed) {
    foot.appendChild(
      el(
        'div',
        { class: 'pp-sidebar__user' },
        avatar(state.user),
        el(
          'div',
          { class: 'pp-grow' },
          el('div', { class: 'pp-sidebar__user-name pp-truncate', text: state.user?.name || '' }),
          el('div', { class: 'pp-sidebar__user-meta', text: state.user?.block_name || 'Warga' }),
        ),
      ),
    );
    foot.appendChild(
      el(
        'button',
        {
          class: 'pp-btn pp-btn--secondary pp-btn--block',
          type: 'button',
          onclick: async () => {
            await authApi.logout().catch(() => {});
            await loadSession({ force: true }).catch(() => {});
            toggleDrawer(false);
            location.hash = '/';
          },
        },
        icon('logout', { size: 16 }),
        el('span', { text: 'Keluar' }),
      ),
    );
  } else {
    foot.appendChild(el('a', { class: 'pp-btn pp-btn--primary pp-btn--block', href: '#/daftar', text: 'Daftar gratis' }));
    foot.appendChild(el('a', { class: 'pp-btn pp-btn--secondary pp-btn--block', href: '#/masuk', text: 'Masuk' }));
  }

  drawerNode = el(
    'div',
    { class: 'pp-drawer', id: 'pp-drawer', 'aria-hidden': 'true' },
    el('div', { class: 'pp-drawer__scrim', onclick: () => toggleDrawer(false) }),
    el(
      'div',
      { class: 'pp-drawer__panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menu navigasi' },
      el(
        'div',
        { class: 'pp-drawer__head' },
        brandLockup(),
        themeToggleButton({ className: 'pp-theme-toggle--drawer' }),
        el(
          'button',
          { class: 'pp-drawer__close pp-btn pp-btn--icon', type: 'button', 'aria-label': 'Tutup menu', onclick: () => toggleDrawer(false) },
          icon('x', { size: 18 }),
        ),
      ),
      links,
      foot,
    ),
  );
  return drawerNode;
}

export function toggleDrawer(open) {
  if (!drawerNode) return;
  const isOpen = open ?? !drawerNode.classList.contains('is-open');
  drawerNode.classList.toggle('is-open', isOpen);
  drawerNode.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
  document.body.classList.toggle('pp-no-scroll', isOpen);
}

/* ------------------------------------------------------------------ tabbar */

export function renderTabbar() {
  const authed = isAuthed();
  const items = [
    { href: '/', label: 'Jelajah', icon: 'compass' },
    { href: '/kategori', label: 'Kategori', icon: 'grid' },
    { href: '/pasang-barang', label: 'Pasang', icon: 'plus', cta: true },
    { href: '/antrean', label: 'Antrean', icon: 'clock', auth: true },
    authed
      ? { href: '/dashboard', label: 'Akun', icon: 'user' }
      : { href: '/masuk', label: 'Masuk', icon: 'user' },
  ];

  const bar = el('nav', { class: 'pp-tabbar', 'aria-label': 'Navigasi cepat' });
  for (const item of items) {
    if (item.auth && !authed) continue;
    const children = item.cta
      ? [
          el('span', { class: 'pp-tabbar__icon' }, icon(item.icon, { size: 18 })),
          el('span', { text: item.label }),
        ]
      : [icon(item.icon, { size: 22 }), el('span', { text: item.label })];
    bar.appendChild(
      el(
        'a',
        {
          class: `pp-tabbar__item${item.cta ? ' pp-tabbar__item--cta' : ''}`,
          href: `#${item.href}`,
          'data-nav': item.href,
        },
        ...children,
      ),
    );
  }
  return bar;
}

/* ------------------------------------------------------------------ footer */

export function renderFooter() {
  return el(
    'footer',
    { class: 'pp-footer' },
    el(
      'div',
      { class: 'container' },
      el(
        'div',
        { class: 'pp-footer__top' },
        el(
          'div',
          {},
          el('div', { class: 'pp-footer__brand-name' }, 'Pinjam', el('span', { text: 'Pakai' })),
          el('p', {
            class: 'pp-footer__tagline',
            text: 'Peralatan rumah, furnitur, perlengkapan bayi, dan barang lain yang jarang dipakai bisa bermanfaat lagi untuk tetangga.',
          }),
          el(
            'span',
            { class: 'pp-footer__sdg' },
            icon('leaf', { size: 14 }),
            el('span', { text: 'SDG 12 · Konsumsi Bertanggung Jawab' }),
          ),
          el(
            'span',
            { class: 'pp-footer__sdg', style: { marginLeft: '6px' } },
            icon('home', { size: 14 }),
            el('span', { text: 'SDG 11 · Komunitas Berkelanjutan' }),
          ),
        ),
        footerColumn('Jelajah', [
          ['Marketplace', '#/'],
          ['Kategori', '#/kategori'],
          ['Terdekat', '#/terdekat'],
          ['Struktur data', '#/struktur'],
        ]),
        footerColumn('Untuk warga', [
          ['Pasang barang', '#/pasang-barang'],
          ['Antrean', '#/antrean'],
          ['Riwayat', '#/riwayat'],
          ['Bantuan', '#/bantuan'],
        ]),
        footerColumn('Komunitas', [
          ['Dashboard', '#/dashboard'],
          ['Panel admin', '#/admin'],
          ['Masuk', '#/masuk'],
          ['Daftar', '#/daftar'],
        ]),
      ),
      el(
        'div',
        { class: 'pp-footer__bottom' },
        el('span', { text: `© ${new Date().getFullYear()} PinjamPakai · ${communityName()}` }),
        el(
          'div',
          { class: 'pp-footer__bottom-links' },
          el('a', { href: '#/bantuan', text: 'Panduan' }),
          el('a', { href: '#/bantuan', text: 'Privasi' }),
          el('a', { href: '#/struktur', text: 'Cara kerja' }),
        ),
      ),
    ),
  );
}

function footerColumn(title, links) {
  return el(
    'div',
    {},
    el('div', { class: 'pp-footer__title', text: title }),
    el(
      'div',
      { class: 'pp-footer__links' },
      links.map(([label, href]) => el('a', { href, text: label })),
    ),
  );
}

/* ------------------------------------------------------------------ wiring */

export function wireChrome(root) {
  chromeRoot = root;
  markActive(root);
  if (wired) return;
  wired = true;
  window.addEventListener('pp:route', () => {
    if (chromeRoot) markActive(chromeRoot);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    event.preventDefault();
    chromeRoot?.querySelector('.pp-nav-search__input')?.focus();
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('.pp-notif-wrap') || event.target.closest('.pp-usermenu-wrap')) return;
    chromeRoot?.querySelectorAll('.pp-popover.is-open').forEach((popover) => popover.classList.remove('is-open'));
  });
}
