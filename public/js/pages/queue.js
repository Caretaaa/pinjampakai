import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { catalogApi, requestApi } from '../core/api.js';
import { getState } from '../core/store.js';
import { dateRange, timeAgo, distanceLabel } from '../core/format.js';
import {
  pageHead,
  alert,
  badge,
  avatar,
  statusBadge,
  toast,
  toastError,
  emptyState,
  setButtonBusy,
  sectionHead,
} from '../components/ui.js';

function myQueueCard(entry) {
  const isReady = entry.status === 'ready';
  const isNext = entry.status === 'next';
  return el(
    'div',
    { class: `pp-queue-card${isReady ? ' pp-queue-card--ready' : ''}` },
    el('span', { class: 'pp-queue-card__pos', text: `#${entry.position}` }),
    el('img', { class: 'pp-queue-card__thumb', src: entry.item?.photos?.[0] || '/assets/item-fallback.svg', alt: '' }),
    el(
      'div',
      { class: 'pp-queue-card__body' },
      el('div', { class: 'pp-queue-card__title', text: entry.item?.name || 'Barang' }),
      el('div', { class: 'pp-queue-card__meta', text: `${dateRange(entry.start_date, entry.end_date)} · ${entry.item?.block_name || 'Komunitas'}` }),
      isReady
        ? el('div', { class: 'pp-xs pp-strong', style: { color: 'var(--pp-emerald-800)', marginTop: '4px' }, text: 'Giliranmu! Hubungi pemilik untuk pengambilan.' })
        : isNext
          ? el('div', { class: 'pp-xs pp-muted', style: { marginTop: '4px' }, text: 'Kamu giliran berikutnya setelah serah terima berlangsung.' })
          : null,
    ),
    statusBadge(entry.status),
    el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${entry.item?.id}`, text: 'Lihat barang' }),
  );
}

function queueGroup(data, onChanged) {
  const entries = data.entries || [];
  const head = entries[0];
  return el(
    'div',
    { class: 'pp-panel' },
    el(
      'div',
      { class: 'pp-panel__head' },
      el(
        'div',
        {},
        el('h3', { text: data.item?.name || 'Barang' }),
        el('p', {
          text: `${entries.length} orang dalam antrean · ${data.estimated_available ? `perkiraan tersedia ${dateRange(data.estimated_available, data.estimated_available)}` : 'belum ada perkiraan'}`,
        }),
      ),
      data.can_manage ? badge('Antrean milikmu', 'available') : null,
    ),
    el(
      'div',
      { class: 'pp-panel__body' },
      el('p', { class: 'pp-xs pp-muted', style: { marginBottom: '12px' }, text: 'Urutan FIFO — yang bergabung lebih dulu berada di depan.' }),
      el(
        'div',
        { class: 'pp-queue-list' },
        entries.length
          ? entries.map((entry) =>
              el(
                'div',
                { class: `pp-queue-card${entry.status === 'ready' ? ' pp-queue-card--ready' : ''}` },
                el('span', { class: 'pp-queue-card__pos', text: `#${entry.position}` }),
                avatar(entry.user, 'sm'),
                el(
                  'div',
                  { class: 'pp-queue-card__body' },
                  el('div', { class: 'pp-queue-card__title', text: `${entry.user?.name || 'Warga'}${entry.is_me ? ' (kamu)' : ''}` }),
                  el('div', { class: 'pp-queue-card__meta', text: `${entry.block_name || 'Warga'} · ${dateRange(entry.start_date, entry.end_date)} · gabung ${timeAgo(entry.joined_at)}` }),
                ),
                statusBadge(entry.status),
                data.can_manage && entry.status === 'ready'
                  ? el('button', {
                      class: 'pp-btn pp-btn--soft pp-btn--sm',
                      type: 'button',
                      onclick: async (event) => {
                        const button = event.currentTarget;
                        setButtonBusy(button, true);
                        try {
                          await requestApi.confirm(entry.request_id);
                          toast({ title: 'Serah terima dikonfirmasi', body: 'Antrean naik satu posisi.', tone: 'success' });
                          onChanged();
                        } catch (error) {
                          toastError(error);
                        } finally {
                          setButtonBusy(button, false);
                        }
                      },
                    }, icon('checkCircle', { size: 14 }), el('span', { text: 'Konfirmasi serah terima' }))
                  : null,
              ),
            )
          : el('p', { class: 'pp-small pp-muted', text: 'Antrean kosong.' }),
      ),
      head ? el('div', { class: 'pp-progress', style: { marginTop: '16px' } }, el('div', { class: 'pp-progress__bar', style: { width: `${Math.max(14, 100 - (entries.length - 1) * 20)}%` } })) : null,
      head ? el('p', { class: 'pp-xs pp-muted', style: { marginTop: '6px' }, text: `${entries.length} posisi menunggu sebelum barang kembali tersedia.` }) : null,
    ),
  );
}

export async function render(ctx) {
  const wrap = el('div', { class: 'container page' });
  wrap.appendChild(
    pageHead({
      eyebrow: 'Sistem antrean',
      title: 'Antrean pinjaman',
      sub: 'Antrean memakai prinsip FIFO (first in, first out). Posisi tidak bisa diselingi: yang lebih dulu mengajukan lebih dulu mendapat giliran.',
      actions: el('a', { class: 'pp-btn pp-btn--secondary', href: '#/dashboard?panel=antrean' }, icon('dashboard', { size: 16 }), el('span', { text: 'Ringkasan saya' })),
    }),
  );
  wrap.appendChild(
    alert({
      tone: 'info',
      title: 'Bagaimana notifikasi bekerja?',
      body: 'Kami mengirim notifikasi di aplikasi saat posisi antreanmu berubah, saat giliran tiba, dan saat pemilik mengonfirmasi serah terima. Cek lonceng di kanan atas.',
    }),
  );

  let mine = [];
  let groups = [];
  try {
    const [queueData, incoming] = await Promise.all([
      requestApi.myQueue(),
      requestApi.incoming().catch(() => ({ requests: [] })),
    ]);
    mine = queueData.queue || [];

    const ids = new Set(mine.map((entry) => entry.item?.id).filter(Boolean));
    if (ctx.query.item) ids.add(ctx.query.item);
    for (const request of incoming.requests || []) {
      if (request.queue) ids.add(request.item?.id);
    }
    groups = await Promise.all(
      [...ids].map((id) => catalogApi.itemQueue(id).catch(() => null)),
    );
    groups = groups.filter(Boolean);
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat antrean', body: error.message }));
    return wrap;
  }

  const reload = () => { location.hash = `/antrean?item=${encodeURIComponent(ctx.query.item || '')}&t=${Date.now()}`; };

  wrap.appendChild(
    el(
      'section',
      { class: 'pp-section pp-section--tight' },
      sectionHead({ title: 'Posisi antreanmu', sub: 'Semua pengajuan yang masih menunggu giliran.' }),
      mine.length
        ? el('div', { class: 'pp-queue-list' }, mine.map(myQueueCard))
        : emptyState({
            compact: true,
            image: '/assets/empty-box.svg',
            title: 'Kamu belum masuk antrean',
            body: 'Ajukan peminjaman barang yang sedang dipakai warga lain; kamu akan otomatis masuk antrean.',
            actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/', text: 'Jelajah barang' })],
          }),
    ),
  );

  wrap.appendChild(
    el(
      'section',
      { class: 'pp-section pp-section--tight' },
      sectionHead({ title: 'Antrean barang', sub: 'Urutan antrean untuk setiap barang yang melibatkanmu.' }),
      groups.length
        ? el('div', { class: 'pp-stack' }, groups.map((group) => queueGroup(group, reload)))
        : emptyState({ compact: true, title: 'Belum ada antrean aktif' }),
    ),
  );

  return wrap;
}
