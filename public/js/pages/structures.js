import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { catalogApi } from '../core/api.js';
import { pageHead, alert, badge, emptyState } from '../components/ui.js';
import { distanceLabel, timeAgo } from '../core/format.js';

function card(title, tag, sub, body, id) {
  return el(
    'section',
    { class: 'pp-ds-card', id },
    el(
      'div',
      { class: 'pp-ds-card__head' },
      el('h2', { text: title }),
      badge(tag, 'verified'),
      sub ? el('span', { class: 'pp-xs pp-muted pp-grow', text: sub }) : null,
    ),
    el('div', { class: 'pp-ds-card__body' }, body),
  );
}

function treeNode(node, depth = 0) {
  const row = el(
    'div',
    { class: 'pp-tree__row', style: { paddingLeft: `${depth * 18}px` } },
    el('span', { class: 'pp-tree__name', text: node.name }),
    el('span', { class: 'pp-tree__count', text: `${node.item_count || 0} barang · ${node.available_count || 0} tersedia` }),
  );
  const wrap = el('div', { class: `pp-tree__node${depth === 0 ? ' pp-tree__node--root' : ''}` }, row);
  for (const child of node.children || []) wrap.appendChild(treeNode(child, depth + 1));
  return wrap;
}

function linkedList(data) {
  if (!data.items?.length) {
    return el('p', { class: 'pp-small pp-muted', text: 'Belum ada barang tersedia.' });
  }
  const list = el('div', { class: 'pp-ll' });
  data.items.forEach((item, index) => {
    if (index) list.appendChild(el('span', { class: 'pp-ll__arrow', text: '→' }));
    list.appendChild(
      el(
        'div',
        { class: 'pp-ll__node' },
        el('div', { class: 'pp-ll__id', text: `node ${item.node}` }),
        el('div', { class: 'pp-ll__name pp-truncate', text: item.name }),
        el('div', { class: 'pp-ll__id', text: item.block_name || '—' }),
      ),
    );
  });
  list.appendChild(el('span', { class: 'pp-ll__arrow', text: '→ null' }));
  return list;
}

function queueGroups(data) {
  if (!data.groups?.length) return el('p', { class: 'pp-small pp-muted', text: 'Belum ada antrean aktif.' });
  return el(
    'div',
    { class: 'pp-stack' },
    data.groups.map((group) =>
      el(
        'div',
        {},
        el('div', { class: 'pp-row pp-row--between', style: { marginBottom: '8px' } },
          el('strong', { class: 'pp-xs', text: group.item.name }),
          badge(`${group.size} antrean`, group.isEmpty ? 'neutral' : 'waiting'),
        ),
        el(
          'div',
          { class: 'pp-fifo' },
          group.entries.map((entry, index) =>
            el(
              'div',
              { class: 'pp-fifo__row' },
              el('span', { class: `pp-fifo__badge${index === 0 ? ' pp-fifo__badge--head' : ''}`, text: `#${entry.position}` }),
              el('span', { text: entry.user_name }),
              el('span', { class: 'pp-xs pp-muted', text: entry.block_name || '' }),
              statusText(entry.status),
              index < group.entries.length - 1 ? el('span', { class: 'pp-fifo__arrow', text: '↓' }) : null,
            ),
          ),
        ),
      ),
    ),
  );
}

function statusText(status) {
  const labels = { waiting: 'menunggu', next: 'berikutnya', ready: 'siap' };
  return el('span', { class: 'pp-xs pp-muted', text: labels[status] || status });
}

function graphView(data) {
  if (!data.vertices?.length) return el('p', { class: 'pp-small pp-muted', text: 'Graph blok belum tersedia.' });
  const list = el('div', { class: 'pp-block-list' });
  for (const node of data.vertices) {
    list.appendChild(
      el(
        'div',
        { class: 'pp-block-card' },
        el(
          'div',
          { class: 'pp-block-card__head' },
          el('span', { class: 'pp-block-card__name', text: node.name + (node.is_me ? ' (kamu)' : '') }),
          el('span', { class: 'pp-block-card__dist', text: node.distance_m != null ? distanceLabel(node.distance_m) : '—' }),
        ),
        node.path.length
          ? el('p', { class: 'pp-block-card__path', text: `Jalur Dijkstra: ${node.path.join(' → ')}` })
          : null,
      ),
    );
  }
  const edges = el('p', { class: 'pp-xs pp-muted', style: { marginBottom: '12px' }, text: `${data.edges?.length || 0} sisi berbobot · ${data.algorithm || ''}` });
  const code = el('pre', { class: 'pp-code' }, `for each block:\n  dist[block] = ∞\ndist[start] = 0\nwhile queue not empty:\n  u = extractMin(queue)\n  for each neighbor v:\n    alt = dist[u] + weight(u, v)\n    if alt < dist[v]: dist[v] = alt`);
  return el('div', {}, edges, list, el('div', { style: { marginTop: '14px' } }, code));
}

function stackView(data) {
  if (!data.actions?.length) return el('p', { class: 'pp-small pp-muted', text: 'Tumpukan aksi kosong.' });
  return el(
    'div',
    { class: 'pp-stack' },
    el('p', { class: 'pp-xs pp-muted', text: `Puncak tumpukan: ${data.top?.description || '—'}` }),
    ...data.actions.map((action, index) =>
      el(
        'div',
        { class: 'pp-fifo__row' },
        el('span', { class: `pp-fifo__badge${index === 0 ? ' pp-fifo__badge--head' : ''}`, text: index === 0 ? 'TOP' : String(data.size - index) }),
        el('span', { text: action.description }),
        el('span', { class: 'pp-xs pp-muted', text: timeAgo(action.created_at) }),
      ),
    ),
  );
}

function recursionView(data) {
  return el(
    'div',
    {},
    el('p', { class: 'pp-xs pp-muted', style: { marginBottom: '12px' }, text: 'Jumlah barang dihitung dengan fungsi rekursif yang menelusuri setiap turuhan kategori (depth-first).' }),
    el('div', { class: 'pp-bars' }, (data.roots || []).map((root) =>
      el(
        'div',
        { class: 'pp-bar-row' },
        el('span', { class: 'pp-bar-row__label', text: root.name }),
        el('span', { class: 'pp-bar-row__track' }, el('span', { class: 'pp-bar-row__fill', style: { width: `${Math.min(100, (root.total / Math.max(1, ...data.roots.map((r) => r.total))) * 100)}%` } })),
        el('span', { class: 'pp-bar-row__value', text: `${root.total} / ${root.available}` }),
      ),
    )),
    el('pre', { class: 'pp-code', style: { marginTop: '14px' } }, `function count(category):\n  total = items[category.id]\n  for child in category.children:\n    total += count(child)\n  return total`),
  );
}

export async function render() {
  const wrap = el('div', { class: 'container page' });
  wrap.appendChild(
    pageHead({
      eyebrow: 'Struktur data & algoritma',
      title: 'Struktur data yang benar-benar dipakai',
      sub: 'Bukan sekadar teori. Setiap komponen di bawah membaca data langsung dari database dan dipakai dalam logika marketplace, antrean, jarak, dan undo.',
      actions: el('a', { class: 'pp-btn pp-btn--secondary', href: '#/bantuan' }, icon('help', { size: 16 }), el('span', { text: 'Panduan warga' })),
    }),
  );

  let data;
  try {
    data = await catalogApi.structures();
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat struktur data', body: error.message }));
    return wrap;
  }

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-stack' },
      el('nav', { class: 'pp-ds-shortcuts', 'aria-label': 'Struktur yang ingin dilihat' },
        el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button', text: `Linked List · ${data.linked_list.size} barang`, onclick: () => document.getElementById('struktur-linked-list')?.scrollIntoView({ behavior: 'smooth' }) }),
        el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button', text: `Stack · ${data.stack.size} aksi`, onclick: () => document.getElementById('struktur-stack')?.scrollIntoView({ behavior: 'smooth' }) }),
      ),
      card('Linked list ketersediaan', 'singly linked list', `${data.linked_list.size} barang tersedia`, linkedList(data.linked_list), 'struktur-linked-list'),
      card('Tumpukan undo', 'LIFO stack', `${data.stack.size} aksi dapat dibatalkan`, stackView(data.stack), 'struktur-stack'),
      card('Pohon kategori', 'tree', `${data.tree.total_nodes} node`, el('div', { class: 'pp-tree' }, (data.tree.roots || []).map((node) => treeNode(node)))),
      card('Antrean FIFO', 'queue', `${data.queues.waiting_total} entri aktif`, queueGroups(data.queues)),
      card('Graph blok & jarak', 'weighted graph', 'Dijkstra + BFS', graphView(data.graph)),
      card('Rekursi kategori', 'recursion', 'Aggregasi barang per kategori akar', recursionView(data.recursion)),
    ),
  );

  return wrap;
}
