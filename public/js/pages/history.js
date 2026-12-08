import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api, meApi } from '../core/api.js';
import { dateRange, dateShort, timeAgo, money } from '../core/format.js';
import {
  pageHead,
  tabs,
  statusBadge,
  badge,
  toast,
  toastError,
  emptyState,
  openModal,
  alert,
} from '../components/ui.js';
import { itemPhoto } from '../core/format.js';

const FILTERS = [
  { value: 'all', label: 'Semua' },
  { value: 'completed', label: 'Selesai' },
  { value: 'active', label: 'Berjalan' },
  { value: 'late', label: 'Terlambat' },
  { value: 'cancelled', label: 'Dibatalkan' },
  { value: 'rejected', label: 'Ditolak' },
];

function historyRow(entry, onDetail) {
  const isLoan = entry.kind === 'loan';
  const roleText = entry.role === 'borrower' ? 'Kamu meminjam' : 'Kamu meminjamkan';
  const counterpart = entry.role === 'borrower' ? entry.owner : entry.borrower;
  return el(
    'article',
    { class: 'pp-history-row' },
    el('img', { class: 'pp-history-row__thumb', src: itemPhoto(entry.item), alt: entry.item?.name || '' }),
    el(
      'div',
      { class: 'pp-history-row__body' },
      el('div', { class: 'pp-history-row__title', text: entry.item?.name || 'Barang' }),
      el(
        'div',
        { class: 'pp-history-row__meta' },
        el('span', { text: roleText }),
        el('span', { text: '·' }),
        el('span', { text: `dengan ${counterpart?.name || 'warga'}` }),
        el('span', { text: '·' }),
        el('span', { text: isLoan ? 'pinjaman' : 'permintaan' }),
      ),
      el('div', { class: 'pp-history-row__dates', text: `${dateRange(entry.start_date, entry.end_date)}${entry.returned_at ? ` · kembali ${dateShort(entry.returned_at)}` : ''}` }),
    ),
    statusBadge(entry.status),
    entry.late_days ? badge(`+${entry.late_days} hari`, 'late') : null,
    el(
      'div',
      { class: 'pp-history-row__actions' },
      el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${entry.item?.id}`, text: 'Lihat barang' }),
      isLoan
        ? el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button', text: 'Detail', onclick: () => onDetail(entry) })
        : null,
    ),
  );
}

async function showDetail(entry) {
  let loan = null;
  try {
    loan = (await api.get(`/loans/${entry.id}`)).loan;
  } catch (error) {
    toastError(error);
    return;
  }
  const rows = el(
    'div',
    { class: 'pp-kv' },
    el('div', { class: 'pp-kv__row' }, el('span', { class: 'pp-kv__key', text: 'Peminjam' }), el('span', { class: 'pp-kv__val', text: loan.borrower_name || entry.borrower?.name || '—' })),
    el('div', { class: 'pp-kv__row' }, el('span', { class: 'pp-kv__key', text: 'Pemilik' }), el('span', { class: 'pp-kv__val', text: loan.owner_name || entry.owner?.name || '—' })),
    el('div', { class: 'pp-kv__row' }, el('span', { class: 'pp-kv__key', text: 'Mulai' }), el('span', { class: 'pp-kv__val', text: dateShort(loan.start_date) })),
    el('div', { class: 'pp-kv__row' }, el('span', { class: 'pp-kv__key', text: 'Selesai' }), el('span', { class: 'pp-kv__val', text: dateShort(loan.end_date) })),
    el('div', { class: 'pp-kv__row' }, el('span', { class: 'pp-kv__key', text: 'Dikembalikan' }), el('span', { class: 'pp-kv__val', text: loan.returned_at ? dateShort(loan.returned_at) : '—' })),
    el('div', { class: 'pp-kv__row' }, el('span', { class: 'pp-kv__key', text: 'Keterlambatan' }), el('span', { class: 'pp-kv__val', text: loan.late_days ? `${loan.late_days} hari` : 'Tidak ada' })),
  );
  openModal({
    title: 'Detail pinjaman',
    subtitle: entry.item?.name,
    body: rows,
    footer: [el('button', { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Tutup', onclick: () => {
      document.querySelector('.pp-modal.is-open .pp-modal__close')?.click();
    } })],
  });
}

function exportCsv(entries) {
  const header = ['Tanggal', 'Barang', 'Peran', 'Lawan transaksi', 'Mulai', 'Selesai', 'Dikembalikan', 'Status'];
  const lines = entries.map((entry) =>
    [
      entry.returned_at || entry.start_date || '',
      entry.item?.name || '',
      entry.role === 'borrower' ? 'Peminjam' : 'Pemilik',
      (entry.role === 'borrower' ? entry.owner : entry.borrower)?.name || '',
      entry.start_date || '',
      entry.end_date || '',
      entry.returned_at || '',
      entry.status || '',
    ]
      .map((value) => `"${String(value).replace(/"/g, '""')}"`)
      .join(','),
  );
  const blob = new Blob(['\uFEFF' + [header.join(','), ...lines].join('\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pinjampakai-riwayat-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast({ title: 'Ringkasan diunduh', tone: 'success' });
}

export async function render(ctx) {
  const filter = FILTERS.some((item) => item.value === ctx.query.filter) ? ctx.query.filter : 'all';
  const wrap = el('div', { class: 'container page' });

  let data;
  try {
    data = await meApi.history(filter);
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat riwayat', body: error.message }));
    return wrap;
  }

  const exportBtn = el('button', {
    class: 'pp-btn pp-btn--secondary',
    type: 'button',
    disabled: !data.entries.length,
  }, icon('upload', { size: 16 }), el('span', { text: 'Unduh CSV' }));
  exportBtn.onclick = () => exportCsv(data.entries);

  wrap.appendChild(
    pageHead({
      eyebrow: 'Arsip komunitas',
      title: 'Riwayat peminjaman',
      sub: 'Semua pinjaman dan permintaan yang pernah kamu lakukan, baik sebagai peminjam maupun pemilik barang.',
      actions: exportBtn,
    }),
  );
  wrap.appendChild(
    tabs({
      items: FILTERS,
      active: filter,
      onChange: (value) => { location.hash = `/riwayat?filter=${value}`; },
    }),
  );
  wrap.appendChild(el('div', { style: { height: '18px' } }));
  wrap.appendChild(
    el('p', {
      class: 'pp-xs pp-muted',
      style: { marginBottom: '14px' },
      text: `${data.entries.length} catatan ditemukan${filter !== 'all' ? ` pada filter “${FILTERS.find((item) => item.value === filter)?.label}”` : ''}.`,
    }),
  );

  if (!data.entries.length) {
    wrap.appendChild(
      emptyState({
        image: '/assets/empty-box.svg',
        title: 'Belum ada riwayat di filter ini',
        body: 'Pinjam barang pertama atau ubah filter untuk melihat transaksi lain.',
        actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/', text: 'Jelajah barang' })],
      }),
    );
  } else {
    wrap.appendChild(
      el('div', { class: 'pp-history' }, data.entries.map((entry) => historyRow(entry, showDetail))),
    );
  }

  return wrap;
}
