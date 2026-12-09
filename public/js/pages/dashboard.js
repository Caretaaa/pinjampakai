import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { meApi, requestApi } from '../core/api.js';
import { getState } from '../core/store.js';
import {
  dateShort,
  dayNumber,
  monthShortNumber,
  dateRange,
  timeAgo,
  durationLabel,
  money,
} from '../core/format.js';
import {
  statCard,
  badge,
  avatar,
  statusBadge,
  toast,
  toastError,
  confirmDialog,
  openModal,
  emptyState,
  alert,
  tabs,
  setButtonBusy,
  sectionHead,
} from '../components/ui.js';
import { barChart, categoryBars } from '../components/charts.js';
import { itemMini } from '../components/itemCard.js';
import { dashShell } from '../components/dashShell.js';
import { textInput } from './formHelpers.js';

const PANELS = [
  { value: 'ringkasan', label: 'Ringkasan' },
  { value: 'masuk', label: 'Permintaan masuk' },
  { value: 'pinjaman', label: 'Pinjaman aktif' },
  { value: 'antrean', label: 'Antrean' },
  { value: 'aktivitas', label: 'Aktivitas' },
];

function reload(panel) {
  const user = getState().user;
  const next = `/dashboard?panel=${panel}&t=${Date.now()}`;
  location.hash = next;
}

function requestRow(request, actions) {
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
        text: `${request.borrower?.name || 'Warga'} · ${dateRange(request.start_date, request.end_date)} · ${timeAgo(request.requested_at)}`,
      }),
    ),
    statusBadge(request.status),
    actions ? el('div', { class: 'pp-request-row__actions' }, actions) : null,
  );
}

async function approve(request) {
  if (!request.item?.pickup_location_configured) {
    const modal = openModal({
      title: 'Lokasi barang belum lengkap',
      body: el('p', {
        class: 'pp-small pp-muted',
        text: `Tambahkan alamat pengambilan dan tautan Google Maps untuk “${request.item?.name || 'barang ini'}” terlebih dahulu. Setelah itu, persetujuan bisa diproses dan lokasi dapat dibagikan kepada penyewa pada tahap yang tepat.`,
      }),
      footer: [
        el('button', {
          class: 'pp-btn pp-btn--ghost',
          type: 'button',
          text: 'Nanti',
          onclick: () => modal.close(),
        }),
        el('a', {
          class: 'pp-btn pp-btn--primary',
          href: `#/barang/${encodeURIComponent(request.item.id)}/ubah`,
          text: 'Lengkapi lokasi barang',
          onclick: () => modal.close(),
        }),
      ],
    });
    return;
  }
  const hasFee = Number(request.item?.fee || 0) > 0;
  const ok = await confirmDialog({
    title: 'Setujui permintaan ini?',
    body: `${request.borrower?.name} akan meminjam "${request.item?.name}" pada ${dateRange(request.start_date, request.end_date)}. ${hasFee ? 'Penyewa akan diarahkan ke pembayaran Midtrans; lokasi dibuka setelah pembayaran.' : 'Pesanan langsung siap diambil dan titik temu dibagikan.'}`,
    confirmLabel: 'Ya, setujui dan proses',
  });
  if (!ok) return;
  try {
    await requestApi.approve(request.id);
    toast({ title: 'Permintaan disetujui', body: hasFee ? 'Penyewa diarahkan ke pembayaran. Titik temu akan terbuka setelah pembayaran berhasil.' : 'Pesanan siap diambil. Titik temu sudah tersedia untuk penyewa.', tone: 'success' });
    reload('masuk');
  } catch (error) {
    toastError(error);
  }
}

function reject(request) {
  const reason = textInput('reason', { placeholder: 'Contoh: tanggal sudah terpakai' });
  const submit = el('button', { class: 'pp-btn pp-btn--danger', type: 'button', text: 'Tolak permintaan' });
  const modal = openModal({
    title: 'Tolak permintaan',
    subtitle: `${request.borrower?.name} · ${request.item?.name}`,
    body: el('div', {}, el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Alasan (opsional)' }), reason)),
    footer: [
      el('button', { class: 'pp-btn pp-btn--ghost', type: 'button', text: 'Batal', onclick: () => modal.close() }),
      submit,
    ],
  });
  submit.onclick = async () => {
    setButtonBusy(submit, true);
    try {
      await requestApi.reject(request.id, reason.value.trim());
      modal.close();
      toast({ title: 'Permintaan ditolak', body: 'Peminjam akan mendapat notifikasi.', tone: 'info' });
      reload('masuk');
    } catch (error) {
      toastError(error);
    } finally {
      setButtonBusy(submit, false);
    }
  };
}

function confirmNextButton(request) {
  return el('button', {
    class: 'pp-btn pp-btn--soft pp-btn--sm',
    type: 'button',
    onclick: async (event) => {
      const button = event.currentTarget;
      setButtonBusy(button, true);
      try {
        await requestApi.confirm(request.id);
        toast({ title: 'Serah terima dikonfirmasi', body: 'Antrean berikutnya sudah naik ke posisi pertama.', tone: 'success' });
        reload('antrean');
      } catch (error) {
        toastError(error);
      } finally {
        setButtonBusy(button, false);
      }
    },
  }, icon('checkCircle', { size: 14 }), el('span', { text: 'Konfirmasi serah terima' }));
}

function statsGrid(stats) {
  return el(
    'div',
    { class: 'pp-stat-grid' },
    statCard({ label: 'Barang saya', value: stats.items_owned, iconName: 'box', note: el('span', {}, el('strong', { text: String(stats.borrowed_out) }), ' sedang dipinjam') }),
    statCard({ label: 'Permintaan masuk', value: stats.incoming_pending, iconName: 'inbox', tone: 'amber', note: el('span', {}, `${stats.incoming_ready} siap serah terima`) }),
    statCard({ label: 'Permintaan saya', value: stats.my_pending, iconName: 'send', tone: 'blue', note: el('span', {}, `${stats.my_queue} dalam antrean`) }),
    statCard({ label: 'Sedang saya pinjam', value: stats.borrowing_active, iconName: 'package', note: el('span', {}, `${stats.due_soon} jatuh tempo 3 hari`) }),
    statCard({ label: 'Terlambat', value: stats.overdue, iconName: 'alert', tone: 'rust', note: el('span', { text: 'Perlu ditindaklanjuti' }) }),
    statCard({ label: 'Total transaksi', value: stats.items_owned + stats.borrowing_active, iconName: 'trend', note: el('span', { text: 'Sepanjang keanggotaan' }) }),
  );
}

function panel({ title, sub, actions = null, children = [], empty = null }) {
  const body = el(
    'div',
    { class: 'pp-panel__body' },
    children.length ? children : empty || el('p', { class: 'pp-small pp-muted', text: 'Belum ada data.' }),
  );
  return el(
    'section',
    { class: 'pp-panel' },
    el(
      'div',
      { class: 'pp-panel__head' },
      el('div', {}, el('h2', { text: title }), sub ? el('p', { text: sub }) : null),
      actions,
    ),
    body,
  );
}

function overview(data) {
  const { summary, owner, borrower, deadlines } = data;
  const deadlineList = deadlines.deadlines || [];
  const activity = summary.recent_activity || [];

  const activityRows = el(
    'div',
    { class: 'pp-audit' },
    activity.length
      ? activity.map((row) =>
          el(
            'div',
            { class: 'pp-audit__row' },
            el('span', { class: 'pp-audit__time', text: timeAgo(row.created_at) }),
            el('span', { class: 'pp-audit__desc', text: row.description || row.action }),
          ),
        )
      : el('p', { class: 'pp-small pp-muted', text: 'Belum ada aktivitas.' }),
  );

  const deadlineRows = el(
    'div',
    {},
    deadlineList.length
      ? deadlineList.slice(0, 5).map((row) =>
          el(
            'div',
            { class: `pp-deadline${row.is_overdue ? ' pp-deadline--late' : row.days_left <= 2 ? ' pp-deadline--soon' : ''}` },
            el('span', { class: 'pp-deadline__day' }, el('strong', { text: dayNumber(row.end_date) }), el('span', { text: monthShortNumber(row.end_date) })),
            el(
              'div',
              { class: 'pp-grow' },
              el('div', { class: 'pp-xs pp-strong pp-truncate', text: row.item?.name || 'Barang' }),
              el('div', { class: 'pp-xs pp-muted', text: `${row.side === 'owner' ? 'Dipinjam oleh' : 'Dipinjam dari'} ${row.side === 'owner' ? row.borrower?.name : row.owner?.name} · ${dateShort(row.end_date)}` }),
            ),
            row.is_overdue
              ? badge('Terlambat', 'late')
              : badge(row.days_left === 0 ? 'Hari ini' : durationLabel(row.days_left), row.days_left <= 2 ? 'pending' : 'available'),
          ),
        )
      : el('p', { class: 'pp-small pp-muted', text: 'Tidak ada tenggat dalam 7 hari ke depan.' }),
  );

  const undoCard = el(
    'div',
    { class: 'pp-alert pp-alert--info' },
    icon('undo', { size: 17 }),
    el(
      'div',
      { class: 'pp-grow' },
      el('strong', { text: summary.undo?.available ? 'Aksi terakhir bisa dibatalkan' : 'Belum ada aksi yang bisa dibatalkan' }),
      el('span', { text: summary.undo?.top?.description || 'Perubahan listing, kategori, dan blok dapat dikembalikan.' }),
    ),
    el('button', {
      class: 'pp-btn pp-btn--secondary pp-btn--sm',
      type: 'button',
      disabled: !summary.undo?.available,
      text: 'Undo',
      onclick: async (event) => {
        const button = event.currentTarget;
        setButtonBusy(button, true);
        try {
          const result = await meApi.undo();
          toast({ title: 'Undo berhasil', body: result.message, tone: 'success' });
          reload('ringkasan');
        } catch (error) {
          toastError(error);
        } finally {
          setButtonBusy(button, false);
        }
      },
    }),
  );

  const incomingPreview = (owner.incoming || []).slice(0, 3);
  const borrowerPreview = (borrower.requests || []).slice(0, 3);

  return el(
    'div',
    { class: 'pp-stack' },
    statsGrid(summary.stats),
    el(
      'div',
      { class: 'pp-dash-grid pp-dash-grid--2' },
      panel({
        title: 'Peminjaman 6 bulan terakhir',
        sub: 'Jumlah transaksi yang melibatkan barang atau peminjamanmu.',
        children: [barChart(summary.monthly || [], { emptyLabel: 'Belum ada transaksi.' })],
      }),
      panel({
        title: 'Kategori paling sering dipinjam',
        sub: 'Dihitung secara rekursif dari kategori akar.',
        children: [categoryBars(summary.categories || [])],
      }),
    ),
    el(
      'div',
      { class: 'pp-dash-grid pp-dash-grid--2' },
      panel({
        title: 'Tenggat terdekat',
        sub: 'Pinjaman aktif yang jatuh tempo dalam 7 hari.',
        actions: el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: '#/riwayat', text: 'Riwayat penuh' }),
        children: [deadlineRows],
      }),
      panel({
        title: 'Aktivitas terakhir',
        sub: 'Riwayat aksi tercatat dengan aman.',
        children: [activityRows],
      }),
    ),
    undoCard,
    el(
      'div',
      { class: 'pp-dash-grid pp-dash-grid--2' },
      panel({
        title: 'Permintaan masuk',
        sub: 'Warga yang mengajukan barangmu.',
        actions: el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Lihat semua', onclick: () => reload('masuk') }),
        children: incomingPreview.map((request) =>
          requestRow(request, [
            el('button', {
              class: 'pp-btn pp-btn--primary pp-btn--sm',
              type: 'button',
              text: 'Setujui',
              onclick: () => approve(request),
            }),
          ]),
        ),
        empty: el('p', { class: 'pp-small pp-muted', text: 'Belum ada permintaan masuk.' }),
      }),
      panel({
        title: 'Permintaan saya',
        sub: 'Status pengajuan yang kamu kirim.',
        actions: el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: '#/permintaan-saya', text: 'Lihat semua' }),
        children: borrowerPreview.map((request) => requestRow(request)),
        empty: el('p', { class: 'pp-small pp-muted', text: 'Belum ada permintaan yang kamu kirim.' }),
      }),
    ),
  );
}

function incomingPanel(owner) {
  const pending = (owner.incoming || []).filter((request) => request.status !== 'cancelled');
  return el(
    'div',
    { class: 'pp-stack' },
    alert({
      tone: 'info',
      title: 'Setujui dengan sengaja',
      body: 'Menyetujui permintaan langsung membuat pinjaman aktif. Barang tidak dapat disetujui untuk peminjam lain sampai dikembalikan.',
    }),
    panel({
      title: 'Semua permintaan masuk',
      sub: `${pending.length} permintaan untuk barang milikmu.`,
      children: pending.map((request) =>
        requestRow(
          request,
          request.status === 'ready'
            ? [confirmNextButton(request)]
            : request.status === 'pending'
              ? [
                  el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'button', text: 'Setujui', onclick: () => approve(request) }),
                  el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button', text: 'Tolak', onclick: () => reject(request) }),
                ]
              : null,
        ),
      ),
      empty: 'Belum ada permintaan masuk.',
    }),
    panel({
      title: 'Barang saya',
      sub: 'Kelola listing yang sedang kamu tawarkan.',
      children: (owner.items || []).map((item) =>
        el(
          'div',
          { class: 'pp-request-row' },
          itemMini(item),
          el('div', { class: 'pp-request-row__body' }, el('div', { class: 'pp-request-row__title', text: item.name }), el('div', { class: 'pp-request-row__meta', text: `${item.borrow_count || 0} dipinjam · ${item.queue_count || 0} antrean · ${money(item.deposit)} deposit` })),
          statusBadge(item.availability),
          el('div', { class: 'pp-request-row__actions' }, el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${item.id}/ubah`, text: 'Ubah' })),
        ),
      ),
    }),
  );
}

function loanRow(loan, onReturn) {
  return el(
    'div',
    { class: 'pp-request-row' },
    el('img', { class: 'pp-request-row__thumb', src: loan.item?.photos?.[0] || '/assets/item-fallback.svg', alt: loan.item?.name || '' }),
    el(
      'div',
      { class: 'pp-request-row__body' },
      el('div', { class: 'pp-request-row__title', text: loan.item?.name || 'Barang' }),
      el('div', { class: 'pp-request-row__meta', text: `${dateRange(loan.start_date, loan.end_date)} · ${loan.side === 'owner' ? `dipinjam ${loan.borrower?.name}` : `dari ${loan.owner?.name}`}` }),
    ),
    loan.is_overdue ? badge('Terlambat', 'late') : badge(`Sisa ${loan.days_left} hari`, loan.days_left <= 2 ? 'pending' : 'available'),
    el('div', { class: 'pp-request-row__actions' },
      el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${loan.item?.id}`, text: 'Detail' }),
      el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button', text: 'Tandai kembali', onclick: () => onReturn(loan) }),
    ),
  );
}

async function doReturn(loan) {
  const ok = await confirmDialog({
    title: 'Tandai barang sudah kembali?',
    body: `${loan.item?.name} dari ${loan.side === 'owner' ? loan.borrower?.name : loan.owner?.name}. Pastikan kondisi barang sudah sesuai sebelum mengonfirmasi.`,
    confirmLabel: 'Sudah kembali',
  });
  if (!ok) return;
  try {
    const result = await requestApi.returnLoan(loan.id);
    toast({
      title: 'Pengembalian tercatat',
      body: result?.promoted ? 'Peminjam berikutnya masuk antrean siap ambil.' : 'Terima kasih sudah menjaga barang komunitas.',
      tone: 'success',
    });
    reload('pinjaman');
  } catch (error) {
    toastError(error);
  }
}

function loansPanel(data) {
  const all = [
    ...(data.owner.loans_out || []).map((loan) => ({ ...loan, side: 'owner' })),
    ...(data.borrower.loans_in || []).map((loan) => ({ ...loan, side: 'borrower' })),
  ];
  return el(
    'div',
    { class: 'pp-stack' },
    panel({
      title: 'Pinjaman aktif',
      sub: `${all.length} barang sedang dalam masa pinjam.`,
      children: all.map((loan) => loanRow(loan, doReturn)),
      empty: 'Tidak ada pinjaman aktif saat ini.',
    }),
  );
}

function queuePanel(data) {
  const myQueue = data.borrower.queue || [];
  const incoming = data.owner.incoming || [];
  const ready = incoming.filter((request) => request.status === 'ready');
  return el(
    'div',
    { class: 'pp-stack' },
    panel({
      title: 'Antrean saya',
      sub: 'Posisi antrean dihitung FIFO: lebih awal mengajukan, lebih awal dapat giliran.',
      actions: el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: '#/antrean', text: 'Halaman antrean' }),
      children: myQueue.map((entry) =>
        el(
          'div',
          { class: 'pp-queue-card' },
          el('span', { class: 'pp-queue-card__pos', text: `#${entry.position}` }),
          el('img', { class: 'pp-queue-card__thumb', src: entry.item?.photos?.[0] || '/assets/item-fallback.svg', alt: '' }),
          el(
            'div',
            { class: 'pp-queue-card__body' },
            el('div', { class: 'pp-queue-card__title', text: entry.item?.name || 'Barang' }),
            el('div', { class: 'pp-queue-card__meta', text: `${dateRange(entry.start_date, entry.end_date)} · bergabung ${timeAgo(entry.joined_at)}` }),
          ),
          statusBadge(entry.status),
          el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${entry.item?.id}`, text: 'Detail' }),
        ),
      ),
      empty: 'Kamu tidak sedang berada dalam antrean.',
    }),
    panel({
      title: 'Siap serah terima',
      sub: 'Peminjam di posisi pertama menunggu konfirmasi pemilik.',
      children: ready.map((request) => requestRow(request, [confirmNextButton(request)])),
      empty: 'Belum ada antrean yang siap diserahkan.',
    }),
  );
}

function activityPanel(data) {
  const rows = data.summary.recent_activity || [];
  return el(
    'div',
    { class: 'pp-stack' },
    panel({
      title: 'Riwayat aktivitas',
      sub: 'Catatan audit ini tidak bisa dihapus dan dipakai admin untuk pengawasan.',
      children: [
        el(
          'div',
          { class: 'pp-timeline' },
          rows.length
            ? rows.map((row) =>
                el(
                  'div',
                  { class: 'pp-timeline__item' },
                  el('span', { class: 'pp-timeline__dot' }, icon('checkCircle', { size: 13 })),
                  el('div', {}, el('div', { class: 'pp-timeline__title', text: row.description || row.action }), el('div', { class: 'pp-timeline__meta', text: `${row.actor_name || 'Sistem'} · ${timeAgo(row.created_at)}` })),
                ),
              )
            : el('p', { class: 'pp-small pp-muted', text: 'Belum ada aktivitas.' }),
        ),
      ],
    }),
  );
}

export async function render(ctx) {
  const panelName = PANELS.some((item) => item.value === ctx.query.panel) ? ctx.query.panel : 'ringkasan';

  let data;
  try {
    const [summary, owner, borrower, deadlines] = await Promise.all([
      meApi.summary(),
      meApi.owner(),
      meApi.borrower(),
      meApi.deadlines(),
    ]);
    data = { summary, owner, borrower, deadlines };
  } catch (error) {
    return {
      node: el('div', { class: 'container page' }, alert({ tone: 'danger', title: 'Gagal memuat dashboard', body: error.message })),
      title: 'Dashboard',
    };
  }

  const user = getState().user;
  const content = el(
    'div',
    { class: 'pp-stack' },
    el(
      'div',
      { class: 'pp-dash-head' },
      el(
        'div',
        {},
        el('div', { class: 'pp-dash-head__eyebrow', text: 'Ruang pribadi' }),
        el('h1', { class: 'pp-dash-head__title', text: `Halo, ${user?.name?.split(' ')[0] || 'warga'}` }),
        el('p', { class: 'pp-dash-head__sub', text: `Ringkasan aktivitasmu di ${user?.block_name || 'komunitas'} · ${dateShort(data.summary.today)}` }),
      ),
      el('a', { class: 'pp-btn pp-btn--primary', href: '#/pasang-barang' }, icon('plus', { size: 16 }), el('span', { text: 'Pasang barang' })),
    ),
    tabs({
      items: PANELS.map((item) => ({
        ...item,
        count:
          item.value === 'masuk'
            ? data.summary.stats.incoming_pending
            : item.value === 'antrean'
              ? data.summary.stats.my_queue
              : null,
      })),
      active: panelName,
      onChange: (value) => reload(value),
    }),
  );

  const body =
    panelName === 'masuk'
      ? incomingPanel(data.owner)
      : panelName === 'pinjaman'
        ? loansPanel(data)
        : panelName === 'antrean'
          ? queuePanel(data)
          : panelName === 'aktivitas'
            ? activityPanel(data)
            : overview(data);

  content.appendChild(body);

  const groups = [
    {
      label: 'Pribadi',
      items: [
        { href: '/dashboard', label: 'Ringkasan', icon: 'dashboard' },
        { href: '/barang-saya', label: 'Barang saya', icon: 'box', count: data.summary.stats.items_owned },
        { href: '/permintaan-saya', label: 'Permintaan saya', icon: 'inbox', count: data.summary.stats.my_pending },
        { href: '/inbox', label: 'Inbox', icon: 'mail' },
        { href: '/antrean', label: 'Antrean', icon: 'clock', count: data.summary.stats.my_queue },
        { href: '/riwayat', label: 'Riwayat', icon: 'history' },
      ],
    },
    {
      label: 'Komunitas',
      items: [
        { href: '/', label: 'Jelajah barang', icon: 'compass' },
        { href: '/kategori', label: 'Kategori', icon: 'grid' },
        { href: '/terdekat', label: 'Terdekat', icon: 'map' },
        { href: '/bantuan', label: 'Bantuan', icon: 'help' },
      ],
    },
    {
      label: 'Pengaturan',
      items: [
        { href: '/admin', label: 'Panel admin', icon: 'shield', adminOnly: true },
        { href: '/struktur', label: 'Struktur data', icon: 'list' },
      ],
    },
  ];

  return {
    node: dashShell({ active: '/dashboard', groups, content }),
    title: 'Dashboard',
  };
}
