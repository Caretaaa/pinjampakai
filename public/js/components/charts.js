import { el } from '../core/dom.js';

export function barChart(data = [], { emptyLabel = 'Belum ada data' } = {}) {
  const max = Math.max(1, ...data.map((row) => Number(row.value || row.total || 0)));
  const wrap = el('div', { class: 'pp-chart' });
  const bars = el('div', { class: 'pp-chart__bars', role: 'img', 'aria-label': 'Grafik batang' });

  if (!data.some((row) => Number(row.value || row.total || 0) > 0)) {
    return el(
      'div',
      { class: 'pp-empty pp-empty--compact' },
      el('p', { class: 'pp-small pp-muted', text: emptyLabel }),
    );
  }

  for (const row of data) {
    const value = Number(row.value ?? row.total ?? 0);
    const height = Math.max(4, Math.round((value / max) * 100));
    bars.appendChild(
      el(
        'div',
        { class: 'pp-chart__col' },
        el(
          'div',
          {
            class: 'pp-chart__bar',
            style: { height: `${height}%` },
            title: `${row.label}: ${value}`,
          },
          el('span', { text: String(value) }),
        ),
        el('span', { class: 'pp-chart__label', text: row.label }),
      ),
    );
  }
  wrap.appendChild(bars);
  return wrap;
}

export function categoryBars(items = []) {
  const max = Math.max(1, ...items.map((row) => Number(row.count || 0)));
  const wrap = el('div', { class: 'pp-bars' });
  for (const row of items) {
    wrap.appendChild(
      el(
        'div',
        { class: 'pp-bar-row' },
        el('span', { class: 'pp-bar-row__label', text: row.name }),
        el(
          'span',
          { class: 'pp-bar-row__track' },
          el('span', {
            class: 'pp-bar-row__fill',
            style: { width: `${Math.round((Number(row.count || 0) / max) * 100)}%` },
          }),
        ),
        el('span', { class: 'pp-bar-row__value', text: String(row.count || 0) }),
      ),
    );
  }
  return wrap;
}

export function growthChart(data = []) {
  if (!data.length) {
    return el('div', { class: 'pp-empty pp-empty--compact' }, el('p', { class: 'pp-small pp-muted', text: 'Belum ada data pertumbuhan.' }));
  }
  const max = Math.max(
    1,
    ...data.flatMap((row) => [Number(row.users || 0), Number(row.items || 0), Number(row.loans || 0)]),
  );
  const wrap = el('div', {});
  const chart = el('div', {
    class: 'pp-growth',
    role: 'img',
    'aria-label': 'Pertumbuhan anggota, barang, dan peminjaman',
  });
  for (const row of data) {
    const group = el('div', { class: 'pp-growth__group' });
    for (const key of ['users', 'items', 'loans']) {
      const value = Number(row[key] || 0);
      group.appendChild(
        el('span', {
          class: `pp-growth__bar pp-growth__bar--${key}`,
          style: { height: `${Math.max(3, Math.round((value / max) * 100))}%` },
          title: `${row.label} — ${key}: ${value}`,
        }),
      );
    }
    chart.appendChild(group);
  }
  wrap.appendChild(chart);

  const labels = el('div', { style: { display: 'flex', gap: '8px', marginTop: '6px' } });
  for (const row of data) {
    labels.appendChild(
      el('span', { class: 'pp-growth__label', style: { flex: '1 1 0' }, text: row.label }),
    );
  }
  wrap.appendChild(labels);
  wrap.appendChild(
    el(
      'div',
      { class: 'pp-legend', style: { marginTop: '10px' } },
      el('span', {}, el('i', { style: { background: 'var(--pp-emerald-700)' } }), 'Anggota'),
      el('span', {}, el('i', { style: { background: 'var(--pp-emerald-400)' } }), 'Barang'),
      el('span', {}, el('i', { style: { background: 'var(--pp-amber)' } }), 'Peminjaman'),
    ),
  );
  return wrap;
}

export function donut(items = [], { total = 0 } = {}) {
  const sum = items.reduce((acc, row) => acc + Number(row.count || 0), 0);
  if (!sum) {
    return el('div', { class: 'pp-empty pp-empty--compact' }, el('p', { class: 'pp-small pp-muted', text: 'Belum ada data.' }));
  }
  const colors = [
    'var(--pp-emerald-600)',
    'var(--pp-emerald-400)',
    'var(--pp-amber)',
    'var(--pp-sage-300)',
    'var(--pp-blue-700)',
  ];
  let cursor = 0;
  const stops = items.map((row, index) => {
    const share = (Number(row.count || 0) / sum) * 100;
    const start = cursor;
    cursor += share;
    return `${colors[index % colors.length]} ${start}% ${cursor}%`;
  });

  const ring = el('div', {
    class: 'pp-donut__ring',
    style: { background: `conic-gradient(${stops.join(', ')})` },
    'data-total': String(total || sum),
  });

  const legend = el('div', { class: 'pp-donut__legend' });
  items.forEach((row, index) => {
    legend.appendChild(
      el(
        'div',
        { class: 'pp-donut__item' },
        el('span', { class: 'pp-donut__swatch', style: { background: colors[index % colors.length] } }),
        el('span', { class: 'pp-truncate', text: row.name }),
        el('span', { class: 'pp-donut__value', text: String(row.count || 0) }),
      ),
    );
  });

  return el('div', { class: 'pp-donut' }, ring, legend);
}
