import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { catalogApi } from '../core/api.js';
import { pageHead, badge, alert, emptyState } from '../components/ui.js';
import { plural } from '../core/format.js';

function categoryCard(category) {
  const children = category.children || [];
  return el(
    'article',
    { class: 'pp-card', style: { display: 'flex', flexDirection: 'column' } },
    el(
      'div',
      { class: 'pp-card__body', style: { display: 'flex', flexDirection: 'column', gap: '12px', flex: '1 1 auto' } },
      el(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
        el(
          'span',
          {
            class: 'pp-stat__icon',
            style: { width: '42px', height: '42px', borderRadius: '12px' },
          },
          icon(category.icon || 'box', { size: 20 }),
        ),
        el(
          'div',
          { class: 'pp-grow' },
          el('h2', { style: { fontSize: 'var(--pp-fs-h3)' }, text: category.name }),
          el('p', {
            class: 'pp-xs pp-muted',
            text: `${plural(category.item_count || 0, 'barang')} · ${category.available_count || 0} tersedia`,
          }),
        ),
      ),
      children.length
        ? el(
            'div',
            { class: 'pp-chips' },
            children.slice(0, 6).map((child) =>
              el(
                'a',
                {
                  class: 'pp-chip',
                  href: `#/?kategori=${encodeURIComponent(child.slug || child.id)}`,
                  title: `${child.name} — ${child.item_count || 0} barang`,
                },
                el('span', { text: child.name }),
                child.item_count
                  ? el('span', { class: 'pp-chip__count', text: String(child.item_count) })
                  : null,
              ),
            ),
            children.length > 6
              ? el('span', { class: 'pp-xs pp-muted', text: `+${children.length - 6} lainnya` })
              : null,
          )
        : el('p', { class: 'pp-xs pp-muted', text: 'Belum ada subkategori.' }),
      el(
        'div',
        { style: { marginTop: 'auto', paddingTop: '6px' } },
        el(
          'a',
          {
            class: 'pp-btn pp-btn--secondary pp-btn--sm pp-btn--block',
            href: `#/?kategori=${encodeURIComponent(category.slug || category.id)}`,
          },
          icon('search', { size: 15 }),
          el('span', { text: `Jelajah ${category.name.toLowerCase()}` }),
        ),
      ),
    ),
  );
}

export async function render() {
  const wrap = el('div', { class: 'container page' });
  wrap.appendChild(
    pageHead({
      eyebrow: 'Kategori',
      title: 'Cari berdasarkan jenis barang',
      sub: 'Kategori disusun sebagai pohon (tree). Jumlah barang di induk menghitung seluruh subkategori secara rekursif.',
      actions: el('a', { class: 'pp-btn pp-btn--primary', href: '#/pasang-barang' }, icon('plus', { size: 16 }), el('span', { text: 'Pasang barang' })),
    }),
  );

  let data;
  try {
    data = await catalogApi.categories();
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat kategori', body: error.message }));
    return wrap;
  }

  const roots = data.categories || [];
  const flat = data.flat || [];

  if (!roots.length) {
    wrap.appendChild(
      emptyState({
        title: 'Kategori belum tersedia',
        body: 'Admin RT belum menambahkan kategori. Kamu tetap bisa memasang barang setelah kategori dibuat.',
      }),
    );
    return wrap;
  }

  const totalItems = roots.reduce((sum, root) => sum + Number(root.item_count || 0), 0);

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-chips', style: { marginBottom: 'var(--pp-space-5)' } },
      el('span', { class: 'pp-chip is-active' }, icon('grid', { size: 15 }), el('span', { text: 'Semua kategori' })),
      el('span', { class: 'pp-chip', style: { pointerEvents: 'none' } }, icon('box', { size: 15 }), el('span', { text: `${plural(totalItems, 'barang')} total` })),
      el('span', { class: 'pp-chip', style: { pointerEvents: 'none' } }, icon('list', { size: 15 }), el('span', { text: `${flat.length} node kategori` })),
    ),
  );

  const grid = el('div', {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
      gap: 'var(--pp-space-4)',
    },
  });
  for (const category of roots) grid.appendChild(categoryCard(category));
  wrap.appendChild(grid);

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-section pp-section--tight' },
      el(
        'div',
        { class: 'pp-card' },
        el(
          'div',
          { class: 'pp-card__body', style: { display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center' } },
          el('span', { class: 'pp-stat__icon' }, icon('leaf', { size: 16 })),
          el(
            'div',
            { class: 'pp-grow' },
            el('strong', { text: 'Kenapa kategori berbentuk pohon?' }),
            el('p', {
              class: 'pp-xs pp-muted',
              style: { marginTop: '4px' },
              text: 'Pencarian pada kategori induk otomatis mencakup seluruh turunannya. Contoh: “Perkakas” mencakup bor, tang, dan gergaji tanpa perlu memilih satu per satu.',
            }),
          ),
          el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: '#/struktur' }, el('span', { text: 'Lihat visualisasi' }), icon('arrowRight', { size: 14 })),
        ),
      ),
    ),
  );

  return wrap;
}
