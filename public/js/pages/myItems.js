import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { catalogApi } from '../core/api.js';
import { money, itemPhoto, plural } from '../core/format.js';
import {
  pageHead,
  statusBadge,
  badge,
  toast,
  toastError,
  confirmDialog,
  emptyState,
  setButtonBusy,
  alert,
  statCard,
} from '../components/ui.js';

function itemRow(item, onChanged) {
  let paused = item.availability === 'inactive';
  const toggle = el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button' });
  const updateToggle = () => {
    toggle.replaceChildren(
      icon(paused ? 'checkCircle' : 'lock', { size: 14 }),
      el('span', { text: paused ? 'Aktifkan' : 'Jeda' }),
    );
  };
  updateToggle();
  toggle.onclick = async () => {
    setButtonBusy(toggle, true);
    try {
      await catalogApi.updateItem(item.id, { available_now: paused });
      paused = !paused;
      item.availability = paused ? 'inactive' : 'available';
      updateToggle();
      toast({ title: paused ? 'Listing dijeda' : 'Listing aktif kembali', tone: 'success' });
      onChanged();
    } catch (error) {
      toastError(error);
    } finally {
      setButtonBusy(toggle, false);
    }
  };

  return el(
    'div',
    { class: 'pp-mod-row' },
    el('img', { class: 'pp-mod-row__thumb', src: itemPhoto(item), alt: item.name }),
    el(
      'div',
      { class: 'pp-mod-row__body' },
      el('div', { class: 'pp-mod-row__title', text: item.name }),
      el('div', {
        class: 'pp-mod-row__meta',
        text: `${item.category?.name || 'Tanpa kategori'} · ${item.block?.name || 'Tanpa blok'} · ${money(item.deposit || item.fee || 0)} · ${item.borrow_count || 0}x dipinjam · ${item.view_count || 0} dilihat`,
      }),
    ),
    statusBadge(item.availability),
    item.queue_count ? badge(`${item.queue_count} antrean`, 'waiting') : null,
    el(
      'div',
      { class: 'pp-mod-row__actions' },
      el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${item.id}`, text: 'Lihat' }),
      el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${item.id}/ubah`, text: 'Ubah' }),
      toggle,
      el('button', {
        class: 'pp-btn pp-btn--ghost pp-btn--sm',
        type: 'button',
        style: { color: 'var(--pp-rust-600)' },
        text: 'Hapus',
        onclick: async () => {
          const ok = await confirmDialog({
            title: 'Hapus barang ini?',
            body: `Listing "${item.name}" akan disembunyikan. Undo tersedia lewat halaman riwayat aksi jika belum ada pinjaman aktif.`,
            confirmLabel: 'Hapus',
            tone: 'danger',
            requireText: item.name,
          });
          if (!ok) return;
          try {
            await catalogApi.deleteItem(item.id);
            toast({ title: 'Barang dihapus', tone: 'success' });
            onChanged();
          } catch (error) {
            toastError(error);
          }
        },
      }),
    ),
  );
}

export async function render(ctx) {
  const wrap = el('div', { class: 'container page' });
  let items = [];
  try {
    items = (await catalogApi.myItems()).items || [];
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat barang', body: error.message }));
    return wrap;
  }

  const filter = ['all', 'available', 'borrowed', 'inactive'].includes(ctx.query.status)
    ? ctx.query.status
    : 'all';
  const shown = filter === 'all' ? items : items.filter((item) => item.availability === filter);

  const stats = {
    total: items.length,
    available: items.filter((item) => item.availability === 'available').length,
    borrowed: items.filter((item) => item.availability === 'borrowed').length,
    inactive: items.filter((item) => item.availability === 'inactive').length,
  };

  wrap.appendChild(
    pageHead({
      eyebrow: 'Kelola listing',
      title: 'Barang saya',
      sub: 'Pantau status, antrean, dan performa setiap barang yang kamu pinjamkan ke tetangga.',
      actions: el('a', { class: 'pp-btn pp-btn--primary', href: '#/pasang-barang' }, icon('plus', { size: 16 }), el('span', { text: 'Pasang barang baru' })),
    }),
  );

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-stat-grid', style: { marginBottom: 'var(--pp-space-5)' } },
      statCard({ label: 'Total barang', value: stats.total, iconName: 'box' }),
      statCard({ label: 'Tersedia', value: stats.available, iconName: 'checkCircle' }),
      statCard({ label: 'Sedang dipinjam', value: stats.borrowed, iconName: 'package', tone: 'amber' }),
      statCard({ label: 'Dijeda', value: stats.inactive, iconName: 'lock', tone: 'rust' }),
    ),
  );

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-chips', style: { marginBottom: 'var(--pp-space-4)' } },
      ['all', 'available', 'borrowed', 'inactive'].map((value) =>
        el('a', {
          class: `pp-chip${filter === value ? ' is-active' : ''}`,
          href: `#/barang-saya?status=${value}`,
          text: value === 'all' ? `Semua (${items.length})` : `${value === 'available' ? 'Tersedia' : value === 'borrowed' ? 'Dipinjam' : 'Dijeda'} (${stats[value]})`,
        }),
      ),
    ),
  );

  if (!shown.length) {
    wrap.appendChild(
      emptyState({
        title: items.length ? 'Tidak ada barang pada filter ini' : 'Belum ada barang yang kamu pasang',
        body: items.length ? 'Coba filter lain untuk melihat barangmu.' : 'Pasang barang pertama dan mulai bantu tetangga meminjam tanpa perlu membeli.',
        actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/pasang-barang', text: 'Pasang barang' })],
      }),
    );
    return wrap;
  }

  const list = el('div', { class: 'pp-card' }, el('div', { class: 'pp-card__body' }));
  const body = list.firstChild;
  for (const item of shown) {
    body.appendChild(itemRow(item, () => { location.hash = `/barang-saya?status=${filter}&t=${Date.now()}`; }));
  }
  wrap.appendChild(list);
  wrap.appendChild(
    el('p', {
      class: 'pp-xs pp-muted',
      style: { marginTop: '12px' },
      text: `${plural(shown.length, 'barang')} ditampilkan. Perubahan status listing dapat dibatalkan lewat undo pada dashboard.`,
    }),
  );

  return wrap;
}
