import { $, mount } from './core/dom.js';
import { createRouter } from './core/router.js';
import { initTheme } from './core/theme.js';
import { catalogApi } from './core/api.js';
import { loadSession, setCategories, subscribe, isAuthed, isAdmin, getState, refreshUnread } from './core/store.js';
import { icon } from './core/icons.js';
import { renderTopnav, renderDrawer, renderTabbar, renderFooter, wireChrome } from './components/nav.js';
import { mountMarketSidebar, updateMarketSidebar } from './components/marketSidebar.js';
import { loadingBlock, toastError } from './components/ui.js';

initTheme();

const routes = [
  { path: '/', page: () => import('./pages/marketplace.js'), title: 'Jelajah barang warga' },
  { path: '/kategori', page: () => import('./pages/categories.js'), title: 'Kategori' },
  { path: '/terdekat', page: () => import('./pages/nearby.js'), title: 'Barang terdekat' },
  { path: '/barang/:id', page: () => import('./pages/itemDetail.js'), title: 'Detail barang' },
  { path: '/pasang-barang', page: () => import('./pages/itemForm.js'), title: 'Pasang barang', guard: 'auth' },
  { path: '/barang/:id/ubah', page: () => import('./pages/itemForm.js'), title: 'Ubah barang', guard: 'auth' },
  { path: '/dashboard', page: () => import('./pages/dashboard.js'), title: 'Dashboard', guard: 'auth' },
  { path: '/barang-saya', page: () => import('./pages/myItems.js'), title: 'Barang saya', guard: 'auth' },
  { path: '/permintaan-saya', page: () => import('./pages/myRequests.js'), title: 'Permintaan saya', guard: 'auth' },
  { path: '/inbox', page: () => import('./pages/inbox.js'), title: 'Inbox', guard: 'auth' },
  { path: '/antrean', page: () => import('./pages/queue.js'), title: 'Antrean', guard: 'auth' },
  { path: '/riwayat', page: () => import('./pages/history.js'), title: 'Riwayat', guard: 'auth' },
  { path: '/bantuan', page: () => import('./pages/help.js'), title: 'Bantuan' },
  { path: '/struktur', page: () => import('./pages/structures.js'), title: 'Struktur data' },
  { path: '/masuk', page: () => import('./pages/login.js'), title: 'Masuk', bare: true },
  { path: '/daftar', page: () => import('./pages/register.js'), title: 'Daftar', bare: true },
  { path: '/admin', page: () => import('./pages/admin.js'), title: 'Panel admin', guard: 'admin' },
];

const chrome = $('#app-chrome');
const footer = $('#app-footer');
const main = $('#app-main');

function refreshChrome() {
  mount(chrome, renderTopnav(), renderDrawer(), renderTabbar());
  mountMarketSidebar(chrome);
  mount(footer, renderFooter());
  wireChrome(chrome);
}

function guardRoute(kind, ctx) {
  if (kind === 'auth' && !isAuthed()) {
    const next = encodeURIComponent(ctx.path + (Object.keys(ctx.query).length ? `?${new URLSearchParams(ctx.query)}` : ''));
    location.hash = `#/masuk?next=${next}`;
    return loadingBlock('Mengalihkan ke halaman masuk…');
  }
  if (kind === 'admin' && !isAdmin()) {
    const box = document.createElement('div');
    box.className = 'container page';
    const empty = document.createElement('div');
    empty.className = 'pp-empty';
    empty.append(
      icon('lock', { size: 42 }),
      Object.assign(document.createElement('h3'), { text: 'Khusus admin RT' }),
      Object.assign(document.createElement('p'), {
        text: 'Halaman ini hanya bisa dibuka oleh pengurus RT/RW yang memiliki akses admin.',
      }),
      Object.assign(document.createElement('a'), {
        className: 'pp-btn pp-btn--primary',
        href: '#/dashboard',
        text: 'Kembali ke dashboard',
      }),
    );
    box.appendChild(empty);
    return box;
  }
  return null;
}

function notFound() {
  const box = document.createElement('div');
  box.className = 'container page';
  const wrap = document.createElement('div');
  wrap.className = 'pp-error-page';
  wrap.append(
    Object.assign(document.createElement('div'), { className: 'pp-error-page__code', text: '404' }),
    Object.assign(document.createElement('h1'), { text: 'Halaman tidak ditemukan' }),
    Object.assign(document.createElement('p'), {
      text: 'Tautan yang kamu buka mungkin sudah dipindahkan. Coba kembali ke jelajah atau cari barang lewat kategori.',
    }),
    Object.assign(document.createElement('a'), {
      className: 'pp-btn pp-btn--primary',
      href: '#/',
      text: 'Kembali ke jelajah',
    }),
  );
  box.appendChild(wrap);
  return box;
}

const router = createRouter({
  routes,
  outlet: main,
  fallback: notFound,
  guard: guardRoute,
  onBusy: (busy) => {
    document.body.classList.toggle('is-routing', busy);
    main.setAttribute('aria-busy', busy ? 'true' : 'false');
  },
});

const BARE_PATHS = ['/masuk', '/daftar'];
const DASH_PATHS = ['/dashboard', '/admin', '/barang-saya', '/permintaan-saya', '/inbox'];

function markBare(path) {
  const bare = BARE_PATHS.includes(path);
  document.body.classList.toggle('pp-bare', bare);
  document.body.classList.toggle('pp-market-active', !bare && !DASH_PATHS.includes(path));
}

window.addEventListener('pp:route', (event) => {
  markBare(event.detail?.path || '/');
});

subscribe((state, reason) => {
  if (reason === 'session') {
    refreshChrome();
  } else if (reason === 'block') {
    refreshChrome();
  } else if (reason === 'categories') {
    updateMarketSidebar();
  } else if (reason === 'unread') {
    const button = chrome.querySelector('.pp-notif-trigger');
    if (!button) return;
    const old = button.querySelector('.pp-notif__count');
    if (state.unread > 0) {
      const label = state.unread > 9 ? '9+' : String(state.unread);
      if (old) old.textContent = label;
      else {
        const badge = document.createElement('span');
        badge.className = 'pp-notif__count';
        badge.textContent = label;
        button.appendChild(badge);
      }
    } else {
      old?.remove();
    }
  }
});

async function boot() {
  try {
    await loadSession();
  } catch (error) {
    console.error(error);
    toastError(
      Object.assign(new Error('Server tidak merespons. Menampilkan data apa adanya.'), {}),
      'Gagal memuat sesi',
    );
  }
  refreshChrome();
  router.start();
  window.setInterval(refreshUnread, 20_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshUnread();
  });
  markBare(location.hash.replace(/^#/, '').split('?')[0] || '/');
  // Kategori untuk sidebar dimuat di latar belakang; tidak memblokir render.
  catalogApi
    .categories()
    .then((data) => setCategories(data?.categories || []))
    .catch(() => setCategories([]));
  document.body.dataset.ready = 'true';
}

boot();
