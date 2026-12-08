import { el, clear } from '../core/dom.js';
import { icon, categoryIcon } from '../core/icons.js';
import { catalogApi, requestApi, meApi } from '../core/api.js';
import { isAuthed, getState } from '../core/store.js';
import {
  money,
  dateShort,
  dateRange,
  daysFromToday,
  itemPhoto,
  durationLabel,
  statusLabel,
  statusTone,
  distanceLabel,
} from '../core/format.js';
import {
  breadcrumbs,
  badge,
  stars,
  avatar,
  statusBadge,
  toast,
  toastError,
  openModal,
  confirmDialog,
  alert,
  emptyState,
  sectionHead,
  pageHead,
} from '../components/ui.js';
import { itemGrid } from '../components/itemCard.js';
import { availabilityCalendar } from '../components/calendar.js';
import { textInput, selectInput } from './formHelpers.js';

const FALLBACK = '/assets/item-fallback.svg';

function gallery(item) {
  const photos = item.photos?.length ? item.photos : [FALLBACK];
  const main = el('img', {
    src: photos[0],
    alt: item.name,
    onerror: (event) => { event.currentTarget.src = FALLBACK; },
  });
  const mainBox = el('div', { class: 'pp-gallery__main' }, main);
  const thumbs = el('div', { class: 'pp-gallery__thumbs' });

  photos.forEach((photo, index) => {
    thumbs.appendChild(
      el(
        'button',
        {
          class: `pp-gallery__thumb${index === 0 ? ' is-active' : ''}`,
          type: 'button',
          'aria-label': `Foto ${index + 1}`,
          onclick: (event) => {
            main.src = photo;
            thumbs.querySelectorAll('.pp-gallery__thumb').forEach((node) => node.classList.remove('is-active'));
            event.currentTarget.classList.add('is-active');
          },
        },
        el('img', {
          src: photo,
          alt: '',
          loading: 'lazy',
          onerror: (event) => { event.currentTarget.src = FALLBACK; },
        }),
      ),
    );
  });

  return el('div', { class: 'pp-gallery' }, mainBox, photos.length > 1 ? thumbs : null);
}

function ownerCard(item) {
  return el(
    'div',
    { class: 'pp-owner-card' },
    avatar(item.owner, 'lg'),
    el(
      'div',
      { class: 'pp-grow' },
      el('div', { class: 'pp-owner-card__name', text: item.owner?.name || 'Warga' }),
      el('div', { class: 'pp-owner-card__meta', text: `${item.owner?.block_name || 'Komunitas'} · ${item.borrow_count || 0} kali dipinjam` }),
      stars(item.owner?.rating, item.owner?.review_count),
    ),
    item.is_owner ? badge('Milikmu', 'available') : null,
  );
}

function ruleList(rules) {
  const fallback = [
    'Pakai dengan baik dan kembalikan dalam kondisi bersih.',
    'Jangan dipinjamkan kembali ke pihak lain tanpa persetujuan pemilik.',
    'Konfirmasi serah terima lewat aplikasi agar antrean tetap adil.',
  ];
  const list = (rules || '').split(/\n|;|•/).map((line) => line.trim()).filter(Boolean);
  const items = list.length ? list : fallback;
  return el(
    'ul',
    { class: 'pp-rule-list' },
    items.map((text) => el('li', {}, icon('checkCircle', { size: 15 }), el('span', { text }))),
  );
}

function queueTeaser(item) {
  const entries = item.queue?.entries || [];
  if (!entries.length) {
    return el('p', { class: 'pp-xs pp-muted', text: 'Belum ada antrean untuk barang ini.' });
  }
  const list = el('div', { class: 'pp-timeline' });
  for (const entry of entries.slice(0, 4)) {
    list.appendChild(
      el(
        'div',
        { class: 'pp-timeline__item' },
        el('span', { class: 'pp-timeline__dot' }, icon(entry.status === 'ready' ? 'checkCircle' : 'clock', { size: 13 })),
        el(
          'div',
          {},
          el('div', { class: 'pp-timeline__title', text: `#${entry.position} · ${entry.name}` }),
          el('div', { class: 'pp-timeline__meta', text: `${statusLabel(entry.status)} · ${entry.block_name || 'Warga'} · ${dateRange(entry.start_date, entry.end_date)}` }),
        ),
      ),
    );
  }
  return el('div', {}, list, entries.length > 4 ? el('p', { class: 'pp-xs pp-muted', text: `+${entries.length - 4} antrean lain` }) : null);
}

function contactModal(item) {
  const message = el('textarea', {
    class: 'pp-textarea',
    name: 'message',
    placeholder: `Halo, saya ingin bertanya tentang ${item.name}…`,
    minLength: 5,
    maxLength: 500,
  });
  const submit = el(
    'button',
    { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Kirim permintaan' },
  );
  const body = el(
    'div',
    { class: 'pp-stack' },
    alert({
      tone: 'info',
      title: 'Nomor telepon tetap privasi',
      body: 'Pemilik baru akan membagikan kontak setelah menyetujui permintaanmu. Tidak ada nomor yang langsung ditampilkan.',
    }),
    el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Pesan untuk pemilik' }), message),
  );
  const modal = openModal({
    title: 'Minta kontak pemilik',
    subtitle: item.name,
    body,
    footer: [
      el('button', { class: 'pp-btn pp-btn--ghost', type: 'button', text: 'Batal', onclick: () => modal.close() }),
      submit,
    ],
  });
  submit.onclick = async () => {
    if (message.value.trim().length < 5) {
      message.focus();
      toast({ title: 'Pesan terlalu singkat', body: 'Tulis minimal 5 karakter.', tone: 'warn' });
      return;
    }
    setBusy(submit, true);
    try {
      await catalogApi.requestContact(item.id, message.value.trim());
      modal.close();
      toast({ title: 'Permintaan terkirim', body: 'Kami kabari pemilik. Cek halaman Permintaan saya untuk statusnya.', tone: 'success' });
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(submit, false);
    }
  };
}

function reportModal(item) {
  const reason = selectInput('reason', [
    { value: '', label: 'Pilih alasan', disabled: true },
    { value: 'Barang tidak sesuai deskripsi', label: 'Barang tidak sesuai deskripsi' },
    { value: 'Foto atau informasi menyesatkan', label: 'Foto atau informasi menyesatkan' },
    { value: 'Barang berbahaya atau ilegal', label: 'Barang berbahaya atau ilegal' },
    { value: 'Lainnya', label: 'Lainnya' },
  ]);
  const details = textInput('details', { placeholder: 'Jelaskan secara singkat (opsional)' });
  const submit = el('button', { class: 'pp-btn pp-btn--danger', type: 'button', text: 'Kirim laporan' });
  const body = el(
    'div',
    { class: 'pp-stack' },
    el('p', { class: 'pp-small pp-muted', text: 'Laporan akan ditinjau admin RT. Pemilik tidak melihat identitas pelapor.' }),
    el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Alasan' }), reason),
    el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Detail' }), details),
  );
  const modal = openModal({
    title: 'Laporkan barang',
    subtitle: item.name,
    body,
    footer: [
      el('button', { class: 'pp-btn pp-btn--ghost', type: 'button', text: 'Batal', onclick: () => modal.close() }),
      submit,
    ],
  });
  submit.onclick = async () => {
    if (!reason.value) { reason.focus(); return; }
    setBusy(submit, true);
    try {
      await meApi.report({
        target_type: 'item',
        target_id: item.id,
        reason: reason.value,
        details: details.value,
      });
      modal.close();
      toast({ title: 'Laporan dikirim', body: 'Terima kasih. Admin RT akan meninjaunya.', tone: 'success' });
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(submit, false);
    }
  };
}

function setBusy(button, busy) {
  if (!button) return;
  button.classList.toggle('is-loading', busy);
  button.disabled = busy;
}

function bookingCard(item, onSuccess) {
  const today = new Date().toISOString().slice(0, 10);
  const defaultEnd = new Date(`${today}T00:00:00Z`);
  defaultEnd.setUTCDate(defaultEnd.getUTCDate() + Math.min(2, (item.max_days || 7) - 1));
  const start = el('input', {
    class: 'pp-input',
    type: 'date',
    name: 'start_date',
    value: today,
    min: today,
    required: true,
  });
  const end = el('input', {
    class: 'pp-input',
    type: 'date',
    name: 'end_date',
    value: defaultEnd.toISOString().slice(0, 10),
    min: today,
    required: true,
  });
  const note = el('textarea', {
    class: 'pp-textarea',
    name: 'note',
    placeholder: 'Contoh: dipakai untuk acara komunitas Sabtu pagi.',
    maxLength: 500,
    style: { minHeight: '82px' },
  });
  const durationNote = el('span', { class: 'pp-xs pp-muted' });
  const submit = el('button', {
    class: 'pp-btn pp-btn--primary pp-btn--block pp-btn--lg',
    type: 'submit',
  });
  const isOwner = item.is_owner;
  const canRequest = !isOwner && item.availability !== 'inactive' && item.moderation_status === 'active';
  let requestSent = false;

  function updateSubmit() {
    clear(submit);
    if (isOwner) {
      submit.append(icon('box', { size: 16 }), el('span', { text: 'Ini barang milikmu' }));
      submit.disabled = true;
    } else if (item.availability === 'inactive') {
      submit.append(icon('lock', { size: 16 }), el('span', { text: 'Barang sedang dijeda' }));
      submit.disabled = true;
    } else if (item.availability === 'borrowed' || item.queue?.count) {
      submit.append(icon('clock', { size: 16 }), el('span', { text: 'Ajukan tanggal & antre antrean' }));
      submit.disabled = false;
    } else {
      submit.append(icon('send', { size: 16 }), el('span', { text: 'Kirim permintaan tanggal' }));
      submit.disabled = false;
    }
  }

  function updateDuration() {
    const days = daysFromToday(start.value) + 1;
    const endDays = daysFromToday(end.value) + 1;
    durationNote.textContent =
      end.value && start.value && end.value >= start.value
        ? `${durationLabel(endDays - days + 1)} · maksimal ${item.max_days} hari`
        : 'Pilih tanggal mulai dan selesai.';
  }

  start.addEventListener('change', () => {
    if (end.value < start.value) {
      const next = new Date(`${start.value}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + Math.min(1, (item.max_days || 7) - 1));
      end.value = next.toISOString().slice(0, 10);
    }
    end.min = start.value;
    updateDuration();
  });
  end.addEventListener('change', updateDuration);
  updateDuration();
  updateSubmit();

  const calendar = availabilityCalendar({
    loan: item.active_loan,
    onSelect: (selectedStart, selectedEnd) => {
      if (selectedStart) start.value = selectedStart;
      if (selectedEnd) end.value = selectedEnd;
      end.min = start.value;
      updateDuration();
    },
  });
  if (start.value) calendar.setSelection(start.value, end.value);

  const availabilityText = item.availability === 'available'
    ? 'Siap dipinjam sekarang'
    : item.availability === 'borrowed'
      ? `Dipinjam sampai ${dateShort(item.active_loan?.end_date || item.next_available)}`
      : 'Pemilik sedang menjeda barang ini';

  const form = el(
    'form',
    {
      class: 'pp-stack',
      style: { gap: '14px' },
      novalidate: true,
      onsubmit: async (event) => {
        event.preventDefault();
        if (!isAuthed()) {
          location.hash = `#/masuk?next=${encodeURIComponent(`/barang/${item.id}`)}`;
          return;
        }
        if (!canRequest) return;
        const days = daysFromToday(end.value) - daysFromToday(start.value) + 1;
        if (days < 1 || days > item.max_days) {
          toast({ title: 'Durasi tidak valid', body: `Maksimal ${item.max_days} hari.`, tone: 'warn' });
          return;
        }
        setBusy(submit, true);
        try {
          const result = await requestApi.create(item.id, {
            start_date: start.value,
            end_date: end.value,
            note: note.value.trim(),
          });
          toast({
            title: result.status === 'queued' ? 'Masuk antrean!' : 'Permintaan terkirim',
            body:
              result.status === 'queued'
                ? `Posisi antreanmu ${result.queue?.position || 1}. Kami kabari saat giliran tiba.`
                : 'Tunggu persetujuan pemilik barang.',
            tone: 'success',
          });
          requestSent = true;
          onSuccess?.(result);
          submit.disabled = true;
          clear(submit);
          submit.append(icon('checkCircle', { size: 16 }), el('span', { text: 'Permintaan terkirim' }));
          window.setTimeout(() => {
            location.hash = result.status === 'queued'
              ? '#/permintaan-saya?filter=queued'
              : '#/permintaan-saya?filter=pending';
          }, 350);
        } catch (error) {
          toastError(error);
        } finally {
          setBusy(submit, false);
          if (requestSent) submit.disabled = true;
        }
      },
    },
    el(
      'div',
      { class: 'pp-booking__dates' },
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Mulai' }), start),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Selesai' }), end),
    ),
    durationNote,
    el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Catatan (opsional)' }), note),
    submit,
  );

  const actionsOwner = item.can_manage
    ? el(
        'div',
        { class: 'pp-stack', style: { gap: '8px' } },
        el('hr', { class: 'pp-divider', style: { margin: '4px 0' } }),
        el('p', { class: 'pp-xs pp-muted', text: 'Kelola barangmu' }),
        el('a', { class: 'pp-btn pp-btn--secondary pp-btn--block pp-btn--sm', href: `#/barang/${item.id}/ubah` }, icon('edit', { size: 14 }), el('span', { text: 'Ubah detail' })),
        el('a', { class: 'pp-btn pp-btn--secondary pp-btn--block pp-btn--sm', href: `#/antrean?item=${item.id}` }, icon('list', { size: 14 }), el('span', { text: `Kelola antrean (${item.queue?.count || 0})` })),
        togglePauseButton(item),
        el('button', {
          class: 'pp-btn pp-btn--ghost pp-btn--block pp-btn--sm',
          type: 'button',
          style: { color: 'var(--pp-rust-600)' },
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'Hapus barang ini?',
              body: 'Barang akan disembunyikan dari marketplace. Kamu bisa membatalkan lewat riwayat aksi (undo) selama belum ada pinjaman aktif.',
              confirmLabel: 'Hapus barang',
              tone: 'danger',
              requireText: item.name,
            });
            if (!ok) return;
            try {
              await catalogApi.deleteItem(item.id);
              toast({ title: 'Barang dihapus', tone: 'success' });
              location.hash = '/barang-saya';
            } catch (error) {
              toastError(error);
            }
          },
        }, icon('trash', { size: 14 }), el('span', { text: 'Hapus barang' })),
      )
    : null;

  const actions = el(
    'div',
    { class: 'pp-booking__actions' },
    !item.is_owner
      ? el('button', {
          class: 'pp-btn pp-btn--secondary pp-btn--block',
          type: 'button',
          onclick: () => {
            if (!isAuthed()) { location.hash = `#/masuk?next=${encodeURIComponent(`/barang/${item.id}`)}`; return; }
            contactModal(item);
          },
        }, icon('phone', { size: 16 }), el('span', { text: 'Minta kontak pemilik' }))
      : null,
    !item.is_owner
      ? el('button', {
          class: 'pp-btn pp-btn--ghost pp-btn--block pp-btn--sm',
          type: 'button',
          onclick: () => {
            if (!isAuthed()) { location.hash = `#/masuk?next=${encodeURIComponent(`/barang/${item.id}`)}`; return; }
            reportModal(item);
          },
        }, icon('flag', { size: 14 }), el('span', { text: 'Laporkan barang' }))
      : null,
    actionsOwner,
  );

  return el(
    'aside',
    { class: 'pp-booking' },
    el(
      'div',
      { class: 'pp-booking__price' },
      el('span', { class: `pp-booking__amount${item.fee ? '' : ' pp-booking__amount--free'}`, text: money(item.fee || 0) }),
      el('span', { class: 'pp-booking__note', text: item.fee ? 'biaya sewa · dibayar via Midtrans setelah disetujui' : 'tanpa biaya sewa online' }),
    ),
    item.deposit
      ? el('div', { class: 'pp-booking__deposit', text: `Deposit jaminan ${money(item.deposit)} dibayar saat serah-terima dan dikembalikan setelah barang kembali.` })
      : null,
    el(
      'div',
      { class: `pp-availability${item.availability === 'borrowed' ? ' pp-availability--borrowed' : ''}` },
      icon(item.availability === 'available' ? 'checkCircle' : 'clock', { size: 15 }),
      el('span', { text: availabilityText }),
    ),
    el('div', { class: 'pp-booking__owner' }, avatar(item.owner, 'sm'), el('div', { class: 'pp-grow' }, el('div', { class: 'pp-xs pp-strong', text: item.owner?.name || 'Warga' }), stars(item.owner?.rating, item.owner?.review_count))),
    form,
    el('div', {}, el('p', { class: 'pp-label', text: 'Cek ketersediaan tanggal' }), calendar.node),
    actions,
  );
}

function togglePauseButton(item) {
  let paused = item.availability === 'inactive';
  const btn = el('button', {
    class: 'pp-btn pp-btn--secondary pp-btn--block pp-btn--sm',
    type: 'button',
  });
  function label() {
    clear(btn);
    btn.append(
      icon(paused ? 'checkCircle' : 'lock', { size: 14 }),
      el('span', { text: paused ? 'Aktifkan kembali listing' : 'Jeda listing sementara' }),
    );
  }
  label();
  btn.onclick = async () => {
    setBusy(btn, true);
    try {
      await catalogApi.updateItem(item.id, { available_now: paused });
      paused = !paused;
      item.availability = paused ? 'inactive' : 'available';
      label();
      toast({
        title: paused ? 'Listing dijeda' : 'Listing diaktifkan',
        body: paused ? 'Barang tidak muncul sebagai tersedia.' : 'Barang kembali bisa dipinjam.',
        tone: 'success',
      });
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(btn, false);
    }
  };
  return btn;
}

export async function render(ctx) {
  const wrap = el('div', { class: 'container page' });
  let item;
  try {
    item = (await catalogApi.item(ctx.params.id)).item;
  } catch (error) {
    wrap.appendChild(
      emptyState({
        image: '/assets/empty-search.svg',
        title: 'Barang tidak ditemukan',
        body: error.message,
        actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/', text: 'Kembali ke jelajah' })],
      }),
    );
    return { node: wrap, title: 'Detail barang' };
  }

  const path = item.category?.path || [];
  wrap.appendChild(
    breadcrumbs([
      { label: 'Jelajah', href: '#/' },
      ...(path.length ? [{ label: path[0], href: `#/?kategori=${encodeURIComponent(item.category.slug || '')}` }] : []),
      { label: item.name },
    ]),
  );

  const left = el(
    'div',
    {},
    gallery(item),
    el(
      'div',
      { class: 'pp-detail__head', style: { marginTop: 'var(--pp-space-5)' } },
      el(
        'div',
        { class: 'pp-row pp-row--wrap' },
        statusBadge(item.availability),
        badge(item.condition, 'neutral', true),
        item.is_verified ? badge('Terverifikasi', 'verified') : null,
      ),
      el('h1', { class: 'pp-detail__title', text: item.name }),
      el(
        'div',
        { class: 'pp-detail__meta' },
        el('span', { text: item.category?.name || 'Tanpa kategori' }),
        el('span', { class: 'pp-dot' }),
        el('span', { text: item.block?.name || 'Tanpa blok' }),
        item.distance_m != null ? el('span', { class: 'pp-dot' }) : null,
        item.distance_m != null ? el('span', { text: distanceLabel(item.distance_m) }) : null,
        el('span', { class: 'pp-dot' }),
        el('span', { text: `${item.view_count || 0} dilihat` }),
      ),
    ),
    el('div', { class: 'pp-detail__section' }, el('h2', { text: 'Tentang barang' }), el('p', { class: 'pp-detail__desc', text: item.description || '' })),
    el('div', { class: 'pp-detail__section' }, el('h2', { text: 'Pemilik barang' }), ownerCard(item)),
    el('div', { class: 'pp-detail__section' }, el('h2', { text: 'Aturan penggunaan' }), ruleList(item.rules)),
    el(
      'div',
      { class: 'pp-detail__section' },
      el('h2', { text: 'Deposit & biaya' }),
      alert({
        tone: 'info',
        title: item.deposit ? `Deposit ${money(item.deposit)}` : 'Tanpa deposit',
        body: item.deposit
          ? `Deposit dikembalikan setelah barang selesai dipinjam dan tidak ada kerusakan.${item.fee ? ` Biaya pemeliharaan ${money(item.fee)}.` : ''}`
          : item.fee
            ? `Biaya pemeliharaan ${money(item.fee)} dibayar peminjam saat pengambilan.`
            : 'Barang ini bisa dipinjam tanpa deposit maupun biaya pemeliharaan.',
      }),
    ),
    item.active_loan
      ? el(
          'div',
          { class: 'pp-detail__section' },
          el('h2', { text: 'Sedang dipinjam' }),
          alert({
            tone: 'warn',
            title: `${item.active_loan.borrower_name} meminjam barang ini`,
            body: `Perkiraan kembali ${dateRange(item.active_loan.start_date, item.active_loan.end_date)}. Kamu tetap bisa mengajukan untuk masuk antrean FIFO.`,
          }),
        )
      : null,
    el(
      'div',
      { class: 'pp-detail__section' },
      el('h2', { text: `Antrean (${item.queue?.count || 0})` }),
      queueTeaser(item),
      item.queue?.count
        ? el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', style: { marginTop: '10px' }, href: `#/antrean?item=${item.id}`, text: 'Lihat antrean lengkap →' })
        : null,
    ),
  );

  const detail = el('div', { class: 'pp-detail' }, left, bookingCard(item));
  wrap.appendChild(detail);

  if (item.similar?.length) {
    wrap.appendChild(
      el(
        'section',
        { class: 'pp-section' },
        sectionHead({ title: 'Barang serupa', sub: 'Masih dalam kategori akar yang sama, diurutkan dari yang terdekat.', href: `#/?kategori=${encodeURIComponent(item.category?.slug || '')}`, linkLabel: 'Lihat kategori' }),
        itemGrid(item.similar, { showDistance: true }),
      ),
    );
  }

  return { node: wrap, title: item.name };
}
