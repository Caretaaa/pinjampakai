import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { requestApi, meApi } from '../core/api.js';
import { dateRange, timeAgo, statusLabel } from '../core/format.js';
import {
  pageHead,
  tabs,
  statusBadge,
  badge,
  toast,
  toastError,
  emptyState,
  alert,
  setButtonBusy,
  sectionHead,
  avatar,
} from '../components/ui.js';
import { itemMini } from '../components/itemCard.js';

const FILTERS = [
  { value: 'all', label: 'Semua' },
  { value: 'pending', label: 'Menunggu' },
  { value: 'queued', label: 'Dalam antrean' },
  { value: 'ready', label: 'Siap diambil' },
  { value: 'completed', label: 'Selesai' },
  { value: 'cancelled', label: 'Dibatalkan' },
];

function statusGroup(request) {
  if (request.status === 'approved' && request.loan?.status === 'active') return 'active';
  if (request.status === 'approved' && request.loan?.returned_at) return 'completed';
  return request.status;
}

function requestCard(request, onChanged, contacts = []) {
  const group = statusGroup(request);
  const fee = Number(request.item?.fee || 0);
  const paid = fee <= 0 || Boolean(request.payment?.paid);
  const readyForPickup = request.handover_status === 'ready_for_pickup';
  const contact = contacts.find((entry) =>
    entry.direction === 'outgoing' && entry.item?.id === request.item?.id,
  );
  const actions = [
    el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${request.item?.id}`, text: 'Barang' }),
  ];

  if (request.status === 'approved' && group === 'active' && fee > 0 && !paid && request.payment?.status !== 'challenge') {
    actions.push(el('button', {
      class: 'pp-btn pp-btn--primary pp-btn--sm',
      type: 'button',
      text: request.payment?.status === 'pending' || request.payment?.status === 'created' ? 'Lanjutkan pembayaran' : 'Bayar biaya sewa',
      onclick: async (event) => {
        const button = event.currentTarget;
        setButtonBusy(button, true);
        try {
          const result = await requestApi.createPayment(request.id);
          if (result.redirect_url) location.assign(result.redirect_url);
          else toast({ title: 'Pembayaran sedang disiapkan', body: 'Coba lagi dalam beberapa detik.', tone: 'info' });
        } catch (error) {
          toastError(error);
          setButtonBusy(button, false);
        }
      },
    }));
  } else if (request.status === 'approved' && group === 'active' && request.payment?.status === 'challenge') {
    actions.push(el('span', { class: 'pp-xs pp-muted', text: 'Pembayaran sedang ditinjau Midtrans' }));
  } else if (request.status === 'approved' && group === 'active' && paid && readyForPickup) {
    actions.push(el('a', {
      class: 'pp-btn pp-btn--secondary pp-btn--sm',
      href: `#/inbox?request_id=${encodeURIComponent(request.id)}`,
    }, icon('mail', { size: 15 }), el('span', { text: 'Chat pemilik' })));
    if (request.item?.whatsapp_url) actions.push(el('a', {
      class: 'pp-btn pp-btn--whatsapp pp-btn--sm',
      href: request.item.whatsapp_url,
      target: '_blank',
      rel: 'noopener noreferrer',
    }, icon('whatsapp', { size: 15 }), el('span', { text: 'WhatsApp' })));
  }

  if (group === 'active' && readyForPickup && contact?.status === 'accepted' && request.loan?.id) {
    actions.push(el('button', {
      class: 'pp-btn pp-btn--ghost pp-btn--sm',
      type: 'button',
      text: 'Tandai barang dikembalikan',
      onclick: async (event) => {
        const button = event.currentTarget;
        setButtonBusy(button, true);
        try {
          await requestApi.returnLoan(request.loan.id);
          toast({ title: 'Pengembalian dicatat', body: 'Pesanan ditandai selesai.', tone: 'success' });
          onChanged();
        } catch (error) {
          toastError(error);
          setButtonBusy(button, false);
        }
      },
    }));
  }

  if (['pending', 'queued', 'ready'].includes(request.status)) {
    actions.push(el('button', {
      class: 'pp-btn pp-btn--secondary pp-btn--sm',
      type: 'button',
      text: 'Batalkan',
      onclick: async (event) => {
        const button = event.currentTarget;
        setButtonBusy(button, true);
        try {
          await requestApi.cancel(request.id);
          toast({ title: 'Permintaan dibatalkan', body: 'Antrean otomatis disusun ulang.', tone: 'info' });
          onChanged();
        } catch (error) {
          toastError(error);
        } finally {
          setButtonBusy(button, false);
        }
      },
    }));
  }

  return el(
    'div',
    { class: 'pp-request-row' },
    itemMini(request.item),
    el(
      'div',
      { class: 'pp-request-row__body' },
      el('div', { class: 'pp-request-row__title', text: request.item?.name || 'Barang' }),
      el('div', {
        class: 'pp-request-row__meta',
        text: `Pemilik: ${request.owner?.name || 'Warga'} · ${dateRange(request.start_date, request.end_date)} · diajukan ${timeAgo(request.requested_at)}`,
      }),
      el('div', {
        class: 'pp-request-row__flow',
        text: request.status === 'completed'
          ? 'Selesai · barang sudah dikembalikan'
          : request.status === 'rejected'
            ? 'Permintaan tidak disetujui'
            : request.status === 'cancelled'
              ? 'Permintaan dibatalkan'
              : request.status === 'queued'
                ? 'Langkah berikutnya: tunggu giliran barang tersedia'
                : request.status === 'pending'
                  ? 'Langkah berikutnya: tunggu persetujuan pemilik'
                    : group === 'active' && request.handover_status === 'awaiting_payment'
                      ? 'Langkah berikutnya: selesaikan pembayaran agar lokasi pengambilan terbuka'
                      : readyForPickup
                        ? request.pickup_location
                          ? 'Siap diambil · titik temu dan peta tersedia di bawah'
                          : 'Siap diambil · hubungi penjual untuk memastikan titik temu'
                        : group === 'active'
                          ? 'Pesanan sedang diproses'
                          : 'Permintaan siap diproses',
      }),
      request.pickup_location
        ? el('div', { class: 'pp-pickup-location' },
            el('strong', { text: 'Titik temu pengambilan' }),
            el('div', { class: 'pp-xs pp-muted', text: request.pickup_location.address }),
            el('a', { class: 'pp-btn pp-btn--secondary pp-btn--sm', href: request.pickup_location.maps_url, target: '_blank', rel: 'noopener noreferrer', text: 'Buka Google Maps' }),
          )
        : null,
      request.status === 'approved' && request.item?.deposit > 0
        ? el('div', { class: 'pp-xs pp-muted', text: `Deposit ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(request.item.deposit)} dibayar langsung saat serah-terima dan dikembalikan setelah barang kembali.` })
        : null,
      request.payment?.status
        ? el('div', { class: 'pp-xs pp-muted', text: `Midtrans · ${request.payment.status === 'settlement' || request.payment.status === 'capture' ? 'pembayaran berhasil' : `status ${request.payment.status}`}` })
        : null,
      request.queue
        ? el('div', { class: 'pp-xs pp-muted', style: { marginTop: '3px' }, text: `Antrean posisi #${request.queue.position} · ${statusLabel(request.queue.status)}` })
        : null,
      request.rejection_reason
        ? el('div', { class: 'pp-xs pp-strong', style: { marginTop: '3px', color: 'var(--pp-rust-600)' }, text: `Alasan: ${request.rejection_reason}` })
        : null,
    ),
    statusBadge(readyForPickup ? 'ready' : group === 'active' ? 'active' : group === 'completed' ? 'completed' : request.status),
    el('div', { class: 'pp-request-row__actions' },
      request.status === 'ready' ? el('a', { class: 'pp-btn pp-btn--soft pp-btn--sm', href: '#/antrean', text: 'Lihat antrean' }) : null,
      actions,
    ),
  );
}

function contactRow(contact, onChanged) {
  const incoming = contact.direction === 'incoming';
  return el(
    'div',
    { class: 'pp-request-row' },
    avatar({ name: contact.counterpart?.name || 'Warga' }, 'sm'),
    el(
      'div',
      { class: 'pp-request-row__body' },
      el('div', { class: 'pp-request-row__title', text: `${incoming ? 'Dari' : 'Kirim ke'} ${contact.counterpart?.name || 'Warga'} · ${contact.item?.name || 'Barang'}` }),
      el('div', { class: 'pp-request-row__meta', text: `${timeAgo(contact.created_at)} · ${contact.message || ''}` }),
      contact.shared_phone
        ? el('div', { class: 'pp-xs pp-strong', style: { marginTop: '4px' }, text: `Nomor telepon: ${contact.shared_phone}` })
        : null,
    ),
    statusBadge(contact.status),
    incoming && contact.status === 'pending'
      ? el(
          'div',
          { class: 'pp-request-row__actions' },
          el('button', {
            class: 'pp-btn pp-btn--primary pp-btn--sm',
            type: 'button',
            text: 'Setujui',
            onclick: async (event) => {
              const button = event.currentTarget;
              setButtonBusy(button, true);
              try {
                await meApi.respondContact(contact.id, 'accepted');
                toast({ title: 'Kontak dibagikan', tone: 'success' });
                onChanged();
              } catch (error) {
                toastError(error);
              } finally {
                setButtonBusy(button, false);
              }
            },
          }),
          el('button', {
            class: 'pp-btn pp-btn--ghost pp-btn--sm',
            type: 'button',
            text: 'Tolak',
            onclick: async () => {
              try {
                await meApi.respondContact(contact.id, 'declined');
                onChanged();
              } catch (error) {
                toastError(error);
              }
            },
          }),
        )
      : null,
  );
}

export async function render(ctx) {
  const filter = ctx.query.filter || 'all';
  const wrap = el('div', { class: 'container page' });
  let requests = [];
  let contacts = [];
  let returnedPayment = null;
  if (ctx.query.midtrans_order_id) {
    try { returnedPayment = (await requestApi.refreshPayment(ctx.query.midtrans_order_id)).payment; }
    catch (error) { returnedPayment = { status: 'unavailable', message: error.message }; }
  }
  try {
    const [requestData, contactData] = await Promise.all([
      requestApi.mine(),
      meApi.contacts().catch(() => ({ contacts: [] })),
    ]);
    requests = requestData.requests || [];
    contacts = contactData.contacts || [];
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Gagal memuat permintaan', body: error.message }));
    return wrap;
  }

  const initialCheckout = ctx.query.pay_request_id
    ? requests.find((entry) => entry.id === ctx.query.pay_request_id)
    : null;
  if (initialCheckout?.status === 'approved'
    && initialCheckout.handover_status === 'awaiting_payment'
    && Number(initialCheckout.item?.fee || 0) > 0
    && (!initialCheckout.payment || ctx.query.pay_request_id)) {
      try {
        const checkout = await requestApi.createPayment(initialCheckout.id);
        if (checkout.redirect_url) {
          location.assign(checkout.redirect_url);
          return wrap;
        }
      } catch (error) {
        toastError(error);
      }
  }

  const shown = requests.filter((request) => {
    if (filter === 'all') return true;
    if (filter === 'completed') return request.status === 'completed' || statusGroup(request) === 'completed';
    if (filter === 'cancelled') return ['cancelled', 'rejected'].includes(request.status);
    if (filter === 'ready') return request.status === 'ready' || request.handover_status === 'ready_for_pickup';
    return request.status === filter;
  });
  const awaitingIds = new Set(requests.filter((request) => ['pending', 'ready'].includes(request.status)).map((request) => request.id));

  const refresh = (tab) => { location.hash = `/permintaan-saya?filter=${tab || filter}&t=${Date.now()}`; };

  wrap.appendChild(
    pageHead({
      eyebrow: 'Aktivitas peminjam',
      title: 'Permintaan saya',
      sub: 'Ikuti pesanan dari pilihan tanggal sampai barang kembali. Pembayaran biaya sewa tersedia setelah pemilik menyetujui.',
      actions: el('a', { class: 'pp-btn pp-btn--secondary', href: '#/riwayat' }, icon('history', { size: 16 }), el('span', { text: 'Lihat riwayat' })),
    }),
  );
  wrap.appendChild(
    el('section', { class: 'pp-rental-flow', 'aria-label': 'Alur penyewaan' },
      el('div', { class: 'pp-rental-flow__heading' },
        el('span', { class: 'pp-rental-flow__eyebrow', text: 'Alur penyewaan' }),
        el('span', { class: 'pp-xs pp-muted', text: 'Pesanan bisa dilacak di halaman ini' }),
      ),
      el('ol', { class: 'pp-rental-steps' },
        [
          ['01', 'Pilih barang & tanggal', 'Ajukan dari halaman detail barang.'],
          ['02', 'Tunggu persetujuan', 'Pemilik memastikan jadwal dan barang.'],
          ['03', 'Bayar biaya sewa', 'Jika ada biaya, bayar melalui Midtrans.'],
          ['04', 'Ambil barang', 'Alamat dan pin Maps terbuka setelah pembayaran berhasil.'],
          ['05', 'Kembalikan barang', 'Tandai selesai setelah barang kembali.'],
        ].map(([number, title, body]) => el('li', { class: 'pp-rental-step' },
          el('span', { class: 'pp-rental-step__number', text: number }),
          el('strong', { text: title }),
          el('span', { class: 'pp-xs pp-muted', text: body }),
        )),
      ),
      el('p', { class: 'pp-rental-flow__note', text: 'Biaya sewa (jika ada) dibayar lewat Midtrans. Deposit jaminan dibayar langsung saat serah-terima dan dikembalikan setelah barang kembali.' }),
    ),
  );
  wrap.appendChild(
    tabs({
      items: FILTERS.map((item) => ({
        ...item,
        count:
          item.value === 'all'
            ? requests.length
            : requests.filter((request) =>
                item.value === 'completed'
                ? request.status === 'completed' || statusGroup(request) === 'completed'
                  : item.value === 'cancelled'
                    ? ['cancelled', 'rejected'].includes(request.status)
                    : item.value === 'ready'
                      ? request.status === 'ready' || request.handover_status === 'ready_for_pickup'
                    : request.status === item.value,
              ).length,
      })),
      active: filter,
      onChange: refresh,
    }),
  );
  wrap.appendChild(el('div', { style: { height: '18px' } }));

  if (!shown.length) {
    wrap.appendChild(
      emptyState({
        image: '/assets/empty-search.svg',
        title: 'Belum ada permintaan pada filter ini',
        body: 'Ajukan peminjaman barang yang kamu butuhkan dari tetangga.',
        actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/', text: 'Jelajah barang' })],
      }),
    );
  } else {
    wrap.appendChild(el('div', { class: 'pp-card' }, el('div', { class: 'pp-card__body' }, shown.map((request) => requestCard(request, () => refresh(), contacts)))));
  }

  wrap.appendChild(
    el(
      'section',
      { class: 'pp-section pp-section--tight' },
      sectionHead({ title: 'Permintaan berbagi nomor', sub: 'Permintaan kontak dari halaman barang, terpisah dari chat pesanan di Inbox.' }),
      el('p', { class: 'pp-xs pp-muted', style: { marginBottom: '12px' }, text: `${contacts.length} permintaan kontak ditemukan.` }),
      contacts.length
        ? el('div', { class: 'pp-card' }, el('div', { class: 'pp-card__body' }, contacts.map((contact) => contactRow(contact, () => refresh()))))
        : emptyState({ compact: true, title: 'Belum ada permintaan kontak' }),
    ),
  );

  if (returnedPayment) {
    const paid = ['settlement', 'capture'].includes(returnedPayment.status);
    toast({
      title: paid ? 'Pembayaran berhasil' : 'Status pembayaran diperbarui',
      body: paid ? 'Pesanan siap diambil. Alamat dan pin Google Maps tersedia di halaman ini.' : 'Jika pembayaran baru saja dilakukan, statusnya mungkin masih diproses Midtrans.',
      tone: paid ? 'success' : 'info',
    });
    window.setTimeout(() => { location.hash = `#/permintaan-saya?filter=${encodeURIComponent(filter)}`; }, 0);
  }

  let pollBusy = false;
  let lastPaymentCheck = 0;
  let snapshot = requests.map((request) => `${request.id}:${request.status}:${request.handover_status}:${request.payment?.status || ''}`).join('|');
  const attempted = new Set();
  const timer = requests.some((request) => ['pending', 'ready'].includes(request.status)
    || (request.handover_status === 'awaiting_payment' && ['created', 'pending', 'challenge'].includes(request.payment?.status)))
    ? window.setInterval(async () => {
        if (pollBusy) return;
        pollBusy = true;
        try {
          const latest = (await requestApi.mine()).requests || [];
          const checkoutRequest = latest.find((request) => request.status === 'approved'
            && request.handover_status === 'awaiting_payment'
            && Number(request.item?.fee || 0) > 0
            && !request.payment
            && awaitingIds.has(request.id)
            && !attempted.has(request.id));
          if (checkoutRequest) {
            attempted.add(checkoutRequest.id);
            try {
              const checkout = await requestApi.createPayment(checkoutRequest.id);
              if (checkout.redirect_url) {
                location.assign(checkout.redirect_url);
                return;
              }
              location.hash = `/permintaan-saya?filter=${encodeURIComponent(filter)}&t=${Date.now()}`;
              return;
            } catch (error) {
              toastError(error);
              location.hash = `/permintaan-saya?filter=${encodeURIComponent(filter)}&t=${Date.now()}`;
              return;
            }
          }
          const awaitingPayment = latest.find((request) => request.handover_status === 'awaiting_payment'
            && ['created', 'pending'].includes(request.payment?.status));
          if (awaitingPayment && Date.now() - lastPaymentCheck >= 10_000) {
            lastPaymentCheck = Date.now();
            try {
              const result = await requestApi.refreshPayment(awaitingPayment.payment.order_id);
              if (result.payment?.paid) {
                location.hash = `/permintaan-saya?filter=${encodeURIComponent(filter)}&t=${Date.now()}`;
                return;
              }
            } catch { /* status tetap bisa diperbarui oleh webhook Midtrans */ }
          }
          const nextSnapshot = latest.map((request) => `${request.id}:${request.status}:${request.handover_status}:${request.payment?.status || ''}`).join('|');
          if (nextSnapshot !== snapshot) {
            location.hash = `/permintaan-saya?filter=${encodeURIComponent(filter)}&t=${Date.now()}`;
          }
        } catch (error) {
          toastError(error);
        } finally {
          pollBusy = false;
        }
      }, 3000)
    : null;

  return { node: wrap, cleanup: () => { if (timer) window.clearInterval(timer); } };
}
