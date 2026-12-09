import { el, clear, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { catalogApi } from '../core/api.js';
import { getState, isAuthed, selectedBlockId, blockName } from '../core/store.js';
import { itemGrid, itemCard } from '../components/itemCard.js';
import {
  sectionHead,
  skeletonGrid,
  emptyState,
  alert,
  toastError,
  badge,
} from '../components/ui.js';
import { plural, statusLabel } from '../core/format.js';

const SORT_LABELS = {
  newest: 'Terbaru',
  popular: 'Paling sering dipinjam',
  nearest: 'Paling dekat',
};

function queryFrom(ctx) {
  return { ...ctx.query };
}

function pathWith(base, params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, value);
  }
  const text = search.toString();
  return `${base}${text ? `?${text}` : ''}`;
}

function hasFilters(query) {
  return ['q', 'kategori', 'status', 'kondisi', 'blok', 'urut', 'jarak', 'dari', 'sampai'].some(
    (key) => query[key],
  );
}

function apiParams(query, page = 1) {
  return {
    q: query.q,
    category: query.kategori,
    status: query.status,
    condition: query.kondisi,
    block: query.blok,
    sort: query.urut || 'newest',
    max_distance: query.jarak,
    available_from: query.dari,
    available_to: query.sampai,
    page,
    limit: 24,
  };
}

async function loadHomeData() {
  const block = selectedBlockId();
  const [newest, popular, available, nearest, categories, community] = await Promise.all([
    catalogApi.items({ sort: 'newest', limit: 8 }),
    catalogApi.items({ sort: 'popular', limit: 4 }),
    catalogApi.items({ status: 'available', sort: 'newest', limit: 8 }),
    catalogApi.items(
      block
        ? { sort: 'nearest', limit: 4, status: 'available' }
        : { sort: 'popular', limit: 4 },
    ),
    catalogApi.categories().catch(() => ({ categories: [] })),
    catalogApi.community().catch(() => ({ counts: {} })),
  ]);
  return { newest, popular, available, nearest, categories, community, block };
}

function hero({ community, categories, block }) {
  const authed = isAuthed();
  const counts = community.counts || {};
  const firstName = getState().user?.name?.split(' ')[0];

  const input = el('input', {
    type: 'search',
    name: 'q',
    placeholder: 'Cari bor, tenda, projector, kursi lipat…',
    'aria-label': 'Cari barang untuk dipinjam',
  });

  const form = el(
    'form',
    {
      class: 'pp-search',
      role: 'search',
      onsubmit: (event) => {
        event.preventDefault();
        const term = input.value.trim();
        location.hash = `/?q=${encodeURIComponent(term)}`;
      },
    },
    icon('search', { size: 19 }),
    input,
    el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'submit' }, 'Cari'),
  );

  const chips = el('div', { class: 'pp-hero__cats' });
  const roots = (categories.categories || []).slice(0, 6);
  chips.appendChild(
    el('a', { class: 'pp-chip is-active', href: '#/' }, icon('grid', { size: 15 }), el('span', { text: 'Semua' })),
  );
  for (const category of roots) {
    chips.appendChild(
      el(
        'a',
        { class: 'pp-chip', href: `#/?kategori=${encodeURIComponent(category.slug || category.id)}` },
        icon(category.icon || 'box', { size: 15 }),
        el('span', { text: category.name }),
        category.item_count ? el('span', { class: 'pp-chip__count', text: String(category.item_count) }) : null,
      ),
    );
  }

  return el(
    'section',
    { class: 'pp-hero' },
    el('div', { class: 'pp-hero__bg' }),
    el(
      'div',
      { class: 'container' },
      el(
        'div',
        { class: 'pp-hero__inner' },
        el(
          'span',
          { class: 'pp-hero__greeting' },
          icon('sparkles', { size: 17 }),
          el('span', {
            text: authed
              ? `Halo, ${firstName || 'warga'} · ${community.name || 'komunitasmu'}`
              : `Selamat datang di ${community.name || 'PinjamPakai'}`,
          }),
        ),
        el(
          'h1',
          { class: 'pp-hero__title' },
          'Pinjam barang, cukup dari ',
          el('span', { class: 'pp-hero__mark' }, 'tetangga'),
          '.',
        ),
        el('p', {
          class: 'pp-hero__sub',
          text:
            'Barang yang jarang dipakai di rumah—alat dapur, furnitur, perlengkapan bayi, tenda, hingga perkakas—bisa dipakai lagi oleh tetangga.',
        }),
        el('div', { class: 'pp-hero__search' }, form),
        chips,
        el(
          'div',
          { class: 'pp-hero__stats' },
          heroStat(String(Number(counts.items || 0)), 'barang terdaftar', `${Number(counts.available || 0)} siap dipinjam`),
          heroStat(String(Number(counts.members || 0)), 'warga aktif', 'saling percaya'),
          heroStat(String(Number(counts.blocks || community.blocks?.length || 0)), 'blok terhubung', block ? `kamu di ${blockName(block)}` : 'satu lingkungan'),
          heroStat(String(Number(counts.loans || 0)), 'peminjaman', 'tercatat rapi'),
        ),
      ),
    ),
  );
}

function heroStat(value, label, note) {
  return el(
    'div',
    { class: 'pp-hero-stat' },
    el('div', { class: 'pp-hero-stat__value', text: value }),
    el('div', { class: 'pp-hero-stat__label', text: label }),
    note ? el('div', { class: 'pp-hero-stat__note', text: note }) : null,
  );
}

function section(title, sub, items, href, linkLabel = 'Lihat semua', showDistance = true) {
  if (!items?.length) return null;
  const wrap = el(
    'section',
    { class: 'pp-section pp-section--tight' },
    el(
      'div',
      { class: 'container' },
      sectionHead({ title, sub, href, linkLabel }),
      itemGrid(items, { showDistance }),
    ),
  );
  return wrap;
}

function ctaBand() {
  return el(
    'section',
    { class: 'pp-section pp-section--tight' },
    el(
      'div',
      { class: 'container' },
      el(
        'div',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '24px',
            alignItems: 'center',
            padding: 'clamp(24px, 4vw, 40px)',
            borderRadius: 'var(--pp-radius-xl)',
            background: 'var(--pp-cta-bg)',
            color: 'var(--pp-cta-fg)',
            boxShadow: 'var(--pp-shadow-lg)',
          },
        },
        el(
          'div',
          {},
          el('h2', { style: { color: 'var(--pp-cta-fg)', fontSize: 'clamp(1.35rem, 2.4vw, 1.9rem)' }, text: 'Punya barang yang jarang dipakai?' }),
          el('p', {
            style: { color: 'var(--pp-cta-fg)', opacity: '0.82', marginTop: '10px', maxWidth: '52ch' },
            text:
              'Bor, tenda, projector, atau kursi lipat bisa membantu tetangga lain. Pasang gratis, atur deposit dan aturan pakainya sendiri.',
          }),
        ),
        el(
          'div',
          { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-start' } },
          el('a', { class: 'pp-btn pp-btn--white', href: '#/pasang-barang' }, icon('plus', { size: 16 }), el('span', { text: 'Pasang barang' })),
          el('a', { class: 'pp-btn pp-btn--ghost', style: { color: '#fff' }, href: '#/struktur' }, el('span', { text: 'Lihat cara kerja' }), icon('arrowRight', { size: 15 })),
        ),
      ),
    ),
  );
}

/* ------------------------------------------------------------- filter view */

function filterChip(label, onRemove) {
  return el(
    'span',
    { class: 'pp-active-filter' },
    el('span', { text: label }),
    el('button', { type: 'button', 'aria-label': `Hapus filter ${label}`, onclick: onRemove }, '×'),
  );
}

function buildFilterView(ctx, initial) {
  const query = queryFrom(ctx);
  const community = initial.community;
  const blocks = community.blocks || [];
  const categories = initial.categories.categories || [];
  const root = el('div', {});

  const gridHost = el('div', {}, skeletonGrid(8));
  const countNode = el('span', { class: 'pp-market__count', text: 'Memuat hasil…' });
  const activeHost = el('div', { class: 'pp-active-filters' });
  const moreHost = el('div', { class: 'pp-pagination' });

  const state = {
    page: Number(query.page || 1),
    total: 0,
    items: [],
    loading: false,
    hasMore: false,
  };

  const sortSelect = el(
    'select',
    {
      class: 'pp-select',
      style: { minHeight: '38px', width: 'auto', paddingRight: '38px', fontSize: 'var(--pp-fs-xs)' },
      'aria-label': 'Urutkan hasil',
      onchange: () => update({ urut: sortSelect.value, page: null }),
    },
    Object.entries(SORT_LABELS).map(([value, label]) =>
      el('option', { value, text: label, selected: (query.urut || 'newest') === value ? true : null }),
    ),
  );

  const filterPanel = buildFilterPanel(query, update, resetFilters);
  const toggleBtn = el(
    'button',
    {
      class: 'pp-btn pp-btn--secondary pp-btn--sm',
      type: 'button',
      onclick: () => {
        const open = filterPanel.classList.toggle('is-open');
        toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      },
      'aria-expanded': 'false',
    },
    icon('sliders', { size: 15 }),
    el('span', { text: 'Filter' }),
  );

  function update(changes) {
    const next = { ...query, ...changes };
    for (const key of Object.keys(next)) if (!next[key]) delete next[key];
    location.hash = pathWith('/', next);
  }

  function resetFilters() {
    location.hash = '/';
  }

  function renderActive() {
    clear(activeHost);
    const labels = {
      q: ['Pencarian', query.q],
      kategori: ['Kategori', findCategoryName(categories, query.kategori) || query.kategori],
      status: ['Status', statusLabel(query.status)],
      kondisi: ['Kondisi', query.kondisi],
      blok: ['Blok', blocks.find((block) => block.id === query.blok)?.name || query.blok],
      jarak: ['Jarak', `≤ ${query.jarak} m`],
      dari: ['Mulai', query.dari],
      sampai: ['Selesai', query.sampai],
    };
    for (const key of Object.keys(labels)) {
      if (!query[key]) continue;
      const [label, value] = labels[key];
      activeHost.appendChild(
        filterChip(`${label}: ${value}`, () => {
          const next = { ...query };
          delete next[key];
          if (key === 'dari') delete next.sampai;
          location.hash = pathWith('/', next);
        }),
      );
    }
    if (!activeHost.children.length) activeHost.style.display = 'none';
    else activeHost.style.display = 'flex';
  }

  async function load(page = 1, append = false) {
    if (state.loading) return;
    state.loading = true;
    if (!append) gridHost.replaceChildren(skeletonGrid(8));
    try {
      const data = await catalogApi.items(apiParams(query, page));
      state.page = data.page;
      state.total = data.total;
      state.hasMore = data.has_more;
      state.items = append ? state.items.concat(data.items) : data.items;
      countNode.replaceChildren(
        el('strong', { text: String(data.total) }),
        document.createTextNode(` barang ditemukan${query.q ? ` untuk “${query.q}”` : ''}`),
      );
      if (!data.items.length) {
        gridHost.replaceChildren(
          emptyState({
            image: '/assets/empty-search.svg',
            title: 'Tidak ada barang yang cocok',
            body: 'Coba kata kunci lain, longgarkan filter, atau lihat semua barang yang tersedia.',
            actions: [
              el('button', { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Reset filter', onclick: resetFilters }),
            ],
          }),
        );
      } else {
        const grid = el('div', { class: 'pp-item-grid' });
        for (const item of state.items) grid.appendChild(itemCard(item));
        gridHost.replaceChildren(grid);
      }
      clear(moreHost);
      if (state.hasMore) {
        moreHost.appendChild(
          el(
            'button',
            {
              class: 'pp-btn pp-btn--secondary',
              type: 'button',
              onclick: async (event) => {
                const btn = event.currentTarget;
                btn.disabled = true;
                btn.textContent = 'Memuat…';
                await load(state.page + 1, true);
              },
            },
            icon('chevronDown', { size: 15 }),
            el('span', { text: 'Muat lebih banyak' }),
          ),
        );
      }
    } catch (error) {
      gridHost.replaceChildren(
        alert({ tone: 'danger', title: 'Gagal memuat barang', body: error.message }),
      );
      toastError(error);
    } finally {
      state.loading = false;
    }
  }

  renderActive();

  root.append(
    el(
      'div',
      { class: 'container page' },
      el(
        'div',
        { class: 'pp-market' },
        el(
          'div',
          { class: 'pp-market__toolbar' },
          countNode,
          el(
            'div',
            { class: 'pp-market__toolbar-end' },
            el('span', { class: 'pp-small pp-muted', text: 'Urutkan' }),
            sortSelect,
            toggleBtn,
          ),
        ),
        filterPanel,
        activeHost,
        gridHost,
        moreHost,
      ),
    ),
  );

  load(Number(query.page || 1));
  return root;
}

function findCategoryName(roots, value) {
  if (!value) return '';
  for (const root of roots) {
    if (root.slug === value || root.id === value) return root.name;
    const found = findCategoryName(root.children || [], value);
    if (found) return found;
  }
  return '';
}

function buildFilterPanel(query, update, reset) {
  const blocks = getState().blocks || [];

  const status = el(
    'select',
    { class: 'pp-select', name: 'status' },
    el('option', { value: '', text: 'Semua status' }),
    el('option', { value: 'available', text: 'Tersedia', selected: query.status === 'available' ? true : null }),
    el('option', { value: 'borrowed', text: 'Sedang dipinjam', selected: query.status === 'borrowed' ? true : null }),
  );
  const condition = el(
    'select',
    { class: 'pp-select', name: 'kondisi' },
    el('option', { value: '', text: 'Semua kondisi' }),
    ['Baru', 'Sangat Baik', 'Baik', 'Perlu Perhatian'].map((value) =>
      el('option', { value, text: value, selected: query.kondisi === value ? true : null }),
    ),
  );
  const block = el(
    'select',
    { class: 'pp-select', name: 'blok' },
    el('option', { value: '', text: 'Semua blok' }),
    blocks.map((row) =>
      el('option', { value: row.id, text: row.name, selected: query.blok === row.id ? true : null }),
    ),
  );
  const distance = el('input', {
    class: 'pp-input',
    type: 'number',
    min: '50',
    max: '20000',
    step: '50',
    name: 'jarak',
    placeholder: 'Jarak maks (m)',
    value: query.jarak || '',
  });
  const from = el('input', { class: 'pp-input', type: 'date', name: 'dari', value: query.dari || '' });
  const to = el('input', { class: 'pp-input', type: 'date', name: 'sampai', value: query.sampai || '' });

  const panel = el(
    'div',
    { class: 'pp-filter-panel' },
    el(
      'div',
      { class: 'pp-filter-panel__body' },
      field('Status', status),
      field('Kondisi', condition),
      field('Blok', block),
      field('Jarak maksimum', distance),
      el('div', { class: 'pp-two-col', style: { gridColumn: 'span 1' } }, field('Tersedia dari', from), field('Sampai', to)),
    ),
    el(
      'div',
      { class: 'pp-filter-panel__foot' },
      el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Reset', onclick: reset }),
      el(
        'button',
        {
          class: 'pp-btn pp-btn--primary pp-btn--sm',
          type: 'button',
          onclick: () =>
            update({
              status: status.value || null,
              kondisi: condition.value || null,
              blok: block.value || null,
              jarak: distance.value || null,
              dari: from.value || null,
              sampai: to.value || null,
              page: null,
            }),
        },
        icon('check', { size: 15 }),
        el('span', { text: 'Terapkan filter' }),
      ),
    ),
  );
  return panel;
}

function field(label, control) {
  return el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: label }), control);
}

function setupHomeParallax(root) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return () => {};

  const heroBg = root.querySelector('.pp-hero__bg');
  const images = [...root.querySelectorAll('.pp-item-card__media img')];
  let frame = null;

  const update = () => {
    frame = null;
    if (heroBg) {
      const top = heroBg.parentElement.getBoundingClientRect().top;
      const offset = Math.max(-36, Math.min(36, -top * 0.16));
      heroBg.style.setProperty('--pp-parallax-y', `${offset.toFixed(1)}px`);
    }

    for (const image of images) {
      const bounds = image.parentElement.getBoundingClientRect();
      if (bounds.bottom < 0 || bounds.top > window.innerHeight) continue;
      const distance = window.innerHeight / 2 - (bounds.top + bounds.height / 2);
      const offset = Math.max(-4, Math.min(4, distance * 0.025));
      image.style.setProperty('--pp-parallax-y', `${offset.toFixed(1)}px`);
    }
  };

  const scheduleUpdate = () => {
    if (frame === null) frame = window.requestAnimationFrame(update);
  };

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  scheduleUpdate();

  return () => {
    window.removeEventListener('scroll', scheduleUpdate);
    window.removeEventListener('resize', scheduleUpdate);
    if (frame !== null) window.cancelAnimationFrame(frame);
    heroBg?.style.removeProperty('--pp-parallax-y');
    for (const image of images) image.style.removeProperty('--pp-parallax-y');
  };
}

/* ------------------------------------------------------------------ entry */

export async function render(ctx) {
  const query = queryFrom(ctx);
  let data;
  try {
    data = await loadHomeData();
  } catch (error) {
    return {
      node: el(
        'div',
        { class: 'container page' },
        alert({ tone: 'danger', title: 'Gagal memuat beranda', body: error.message }),
      ),
      title: 'Jelajah',
    };
  }

  if (hasFilters(query)) {
    return {
      node: buildFilterView(ctx, data),
      title: query.q ? `Cari “${query.q}”` : 'Hasil jelajah',
    };
  }

  const wrap = el('div', {});
  wrap.appendChild(hero({ community: data.community, categories: data.categories, block: data.block }));

  const sections = el('div', {});
  const newest = section(
    'Baru ditambahkan',
    'Barang yang baru dipasang warga di sekitar komunitasmu.',
    data.newest.items,
    '/?urut=newest',
    'Semua barang',
  );
  const popular = section(
    'Paling sering dipinjam',
    'Terbukti berguna dan sudah dipercaya tetangga.',
    data.popular.items,
    '/?urut=popular',
  );
  const available = section(
    'Siap dipinjam hari ini',
    'Tersedia sekarang — ajukan tanggal dan tunggu persetujuan pemilik.',
    data.available.items,
    '/?status=available',
  );
  const nearest = section(
    data.block ? `Terdekat dari ${blockName(data.block)}` : 'Pilihan lain dari warga',
    data.block
      ? 'Diurutkan lewat graph blok dan algoritma Dijkstra.'
      : 'Barang populer yang mungkin belum kamu lihat.',
    data.nearest.items,
    data.block ? '/terdekat' : '/?urut=popular',
    data.block ? 'Buka peta blok' : 'Lihat semua',
    Boolean(data.block),
  );

  for (const node of [newest, popular, available, nearest]) {
    if (node) sections.appendChild(node);
  }

  if (!data.newest.items.length) {
    sections.appendChild(
      el(
        'div',
        { class: 'container page' },
        emptyState({
          title: 'Belum ada barang di komunitas ini',
          body: 'Jadilah yang pertama memasang barang. Peralatan rumah, furnitur, perlengkapan bayi, atau barang acara yang jarang dipakai bisa berguna bagi tetangga.',
          actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/pasang-barang', text: 'Pasang barang pertama' })],
        }),
      ),
    );
  }

  wrap.appendChild(sections);
  wrap.appendChild(ctaBand());

  const cleanup = setupHomeParallax(wrap);
  return {
    node: wrap,
    title: 'Jelajah barang warga',
    cleanup,
  };
}
