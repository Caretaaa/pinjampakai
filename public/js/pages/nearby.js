import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { catalogApi } from '../core/api.js';
import { getState, selectedBlockId, setSelectedBlock, blockName } from '../core/store.js';
import { distanceLabel, money } from '../core/format.js';
import {
  pageHead,
  alert,
  badge,
  sectionHead,
  emptyState,
} from '../components/ui.js';
import { itemGrid } from '../components/itemCard.js';
import { selectInput } from './formHelpers.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    node.setAttribute(key, String(value));
  }
  for (const child of children) node.appendChild(child);
  return node;
}

function blockMap(data, selected) {
  const blocks = data.blocks || [];
  const edges = data.graph?.edges || [];
  const width = 720;
  const height = 380;
  const positions = new Map();
  const columns = Math.max(2, Math.ceil(Math.sqrt(blocks.length)));
  const rows = Math.ceil(blocks.length / columns);

  blocks.forEach((block, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = ((col + 0.5) / columns) * (width - 80) + 40;
    const y = ((row + 0.5) / rows) * (height - 70) + 35;
    positions.set(block.id, { x, y });
  });

  const layer = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': 'Peta graph blok komunitas',
    preserveAspectRatio: 'xMidYMid meet',
  });

  // Jalur-jalur blok
  for (const edge of edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    layer.appendChild(
      svg('line', {
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
        stroke: '#9cd3b9',
        'stroke-width': '2',
        'stroke-dasharray': '6 7',
      }),
    );
    const label = svg('text', {
      x: (from.x + to.x) / 2,
      y: (from.y + to.y) / 2 - 6,
      'text-anchor': 'middle',
      fill: '#68766e',
      'font-size': '10',
      'font-family': 'Manrope, sans-serif',
    });
    label.textContent = `${Math.round(edge.meters / 10) * 10} m`;
    layer.appendChild(label);
  }

  // Simpul blok
  for (const block of blocks) {
    const point = positions.get(block.id);
    if (!point) continue;
    const isSelected = block.id === selected;
    const group = svg('g', {});
    group.appendChild(
      svg('circle', {
        cx: point.x,
        cy: point.y,
        r: isSelected ? '18' : '13',
        fill: isSelected ? 'var(--pp-accent)' : 'var(--pp-info-bg)',
        stroke: isSelected ? 'var(--pp-rust-700)' : 'var(--pp-blue-700)',
        'stroke-width': isSelected ? '2.5' : '1.5',
      }),
    );
    const text = svg('text', {
      x: point.x,
      y: point.y + 4,
      'text-anchor': 'middle',
      fill: isSelected ? 'var(--pp-on-accent)' : 'var(--pp-ink-soft)',
      'font-size': isSelected ? '13' : '11',
      'font-weight': '800',
      'font-family': 'Manrope, sans-serif',
    });
    text.textContent = block.name.replace(/^Blok\s*/, '').split('—')[0].trim().slice(0, 8);
    group.appendChild(text);
    layer.appendChild(group);
  }

  const map = el('div', { class: 'pp-map' }, layer);
  map.appendChild(
    el(
      'div',
      { class: 'pp-map__legend' },
      el('span', {}, el('i', { style: { background: 'var(--pp-accent)' } }), el('span', { text: 'Blok kamu / dipilih' })),
      el('span', {}, el('i', { style: { background: 'var(--pp-blue-700)' } }), el('span', { text: 'Blok terhubung' })),
      el('span', {}, el('span', { text: 'Bobot = jarak meter' })),
    ),
  );
  return map;
}

function blockCard(block, names, selected) {
  const path = (block.path || []).map((id) => names.get(id) || id);
  return el(
    'article',
    { class: `pp-block-card${block.id === selected ? ' pp-block-card--active' : ''}` },
    el(
      'div',
      { class: 'pp-block-card__head' },
      el('span', { class: 'pp-block-card__name', text: block.name }),
      el('span', { class: 'pp-block-card__dist', text: block.distance_label || '—' }),
    ),
    block.description ? el('p', { class: 'pp-block-card__path', text: block.description }) : null,
    path.length
      ? el('p', { class: 'pp-block-card__path' }, el('strong', { text: 'Rute terpendek: ' }), el('span', { text: path.join(' → ') }))
      : el('p', { class: 'pp-block-card__path', text: 'Belum terhubung ke blok ini.' }),
    el(
      'div',
      { class: 'pp-block-card__items' },
      (block.items || []).slice(0, 4).map((item) =>
        el('button', {
          class: 'pp-block-card__item',
          type: 'button',
          title: `${item.name} · ${money(item.deposit)} deposit`,
          text: item.name,
          onclick: () => { location.hash = `#/barang/${item.id}`; },
        }),
      ),
      block.item_count > 4
        ? el('span', { class: 'pp-block-card__item', text: `+${block.item_count - 4}` })
        : null,
    ),
  );
}

export async function render(ctx) {
  const state = getState();
  const blockId = ctx.query.block || selectedBlockId() || '';
  const categoryId = ctx.query.kategori || '';

  const wrap = el('div', { class: 'container page' });

  const select = selectInput(
    'block',
    [
      { value: '', label: 'Tanpa titik awal', disabled: false },
      ...(state.blocks || []).map((row) => ({ value: row.id, label: row.name })),
    ],
    blockId,
  );
  select.addEventListener('change', () => {
    setSelectedBlock(select.value);
    location.hash = `/terdekat?block=${encodeURIComponent(select.value)}${categoryId ? `&kategori=${encodeURIComponent(categoryId)}` : ''}`;
  });

  const categories = await catalogApi.categories().catch(() => ({ categories: [] }));
  const categoryOptions = [{ value: '', label: 'Semua kategori' }];
  const walk = (nodes) => {
    for (const node of nodes) {
      categoryOptions.push({ value: node.id, label: node.name });
      walk(node.children || []);
    }
  };
  walk(categories.categories || []);
  const categorySelect = selectInput('kategori', categoryOptions, categoryId);
  categorySelect.addEventListener('change', () => {
    location.hash = `/terdekat?block=${encodeURIComponent(blockId)}&kategori=${encodeURIComponent(categorySelect.value)}`;
  });

  wrap.appendChild(
    pageHead({
      eyebrow: 'Peta komunitas',
      title: 'Barang terdekat dari blokmu',
      sub: 'Jarak dihitung dari graph blok warga memakai algoritma Dijkstra. Rute terpendek ditampilkan untuk setiap blok.',
      actions: el(
        'div',
        { class: 'pp-row pp-row--wrap' },
        el('span', { class: 'pp-xs pp-muted', text: 'Titik awal' }),
        select,
        categorySelect,
      ),
    }),
  );

  let data;
  try {
    data = await catalogApi.nearby({ block_id: blockId, category: categoryId, limit: 24 });
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat peta', body: error.message }));
    return wrap;
  }

  const names = new Map((data.blocks || []).map((block) => [block.id, block.name]));

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-nearby' },
      el(
        'div',
        {},
        blockMap(data, blockId),
        el(
          'div',
          { class: 'pp-card', style: { marginTop: 'var(--pp-space-4)' } },
          el('div', { class: 'pp-card__head' }, el('h3', { text: 'Blok terdekat' }), badge('Dijkstra', 'verified')),
          el(
            'div',
            { class: 'pp-card__body' },
            (data.closest_blocks || []).length
              ? data.closest_blocks.map((block) =>
                  el(
                    'div',
                    { class: 'pp-request-row' },
                    el('span', { class: 'pp-queue-card__pos', text: distanceLabel(block.distance_m) || '—' }),
                    el('div', { class: 'pp-grow' }, el('div', { class: 'pp-xs pp-strong', text: block.name }), el('div', { class: 'pp-xs pp-muted', text: `${block.item_count || 0} barang tersedia` })),
                  ),
                )
              : el('p', { class: 'pp-small pp-muted', text: 'Pilih blok untuk melihat jarak.' }),
          ),
        ),
      ),
      el(
        'aside',
        {},
        el(
          'div',
          { class: 'pp-card' },
          el('div', { class: 'pp-card__head' }, el('h3', { text: 'Daftar blok' }), el('span', { class: 'pp-xs pp-muted', text: `${data.blocks?.length || 0} blok` })),
          el(
            'div',
            { class: 'pp-card__body' },
            el('div', { class: 'pp-block-list' }, (data.blocks || []).map((block) => blockCard(block, names, blockId))),
          ),
        ),
      ),
    ),
  );

  const normalized = (data.items || []).map((item) => ({
    id: item.id,
    name: item.name,
    photos: typeof item.photos === 'string' ? JSON.parse(item.photos || '[]') : item.photos,
    condition: item.condition,
    deposit: Number(item.deposit || 0),
    fee: 0,
    availability: 'available',
    category: { name: item.category_name },
    owner: { name: item.owner_name },
    distance_m: item.distance_m,
  }));

  wrap.appendChild(
    el(
      'section',
      { class: 'pp-section pp-section--tight' },
      sectionHead({
        title: 'Barang di sekitarmu',
        sub: blockId ? `Diurutkan dari ${blockName(blockId)} outward.` : 'Pilih blok untuk mengurutkan berdasarkan jarak.',
      }),
      normalized.length
        ? itemGrid(normalized, { showDistance: true })
        : emptyState({ compact: true, title: 'Belum ada barang di blok ini', body: 'Coba pilih blok lain atau hapus filter kategori.' }),
    ),
  );

  return wrap;
}
