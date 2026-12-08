import { el, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { adminApi, meApi } from '../core/api.js';
import { getState } from '../core/store.js';
import { dateShort, timeAgo, money } from '../core/format.js';
import {
  tabs,
  statCard,
  badge,
  avatar,
  toast,
  toastError,
  confirmDialog,
  openModal,
  alert,
  setButtonBusy,
  statusBadge,
} from '../components/ui.js';
import { growthChart } from '../components/charts.js';
import { dashShell } from '../components/dashShell.js';
import { textInput, selectInput } from './formHelpers.js';

const PANELS = [
  { value: 'ringkasan', label: 'Ringkasan', icon: 'dashboard' },
  { value: 'pengguna', label: 'Pengguna', icon: 'users' },
  { value: 'moderasi', label: 'Moderasi barang', icon: 'shield' },
  { value: 'kategori', label: 'Kategori', icon: 'grid' },
  { value: 'blok', label: 'Blok & rute', icon: 'map' },
  { value: 'laporan', label: 'Laporan', icon: 'flag' },
  { value: 'log', label: 'Log aktivitas', icon: 'history' },
  { value: 'telat', label: 'Pengingat telat', icon: 'clock' },
  { value: 'pengaturan', label: 'Pengaturan', icon: 'settings' },
];

function go(panel, extra = {}) {
  const params = new URLSearchParams({ panel, ...extra });
  location.hash = `/admin?${params}`;
}

function panelCard(title, sub, actions = null, children = []) {
  return el(
    'section',
    { class: 'pp-panel' },
    el('div', { class: 'pp-panel__head' }, el('div', {}, el('h2', { text: title }), sub ? el('p', { text: sub }) : null), actions),
    el('div', { class: 'pp-panel__body' }, children.length ? children : el('p', { class: 'pp-small pp-muted', text: 'Tidak ada data.' })),
  );
}

function moderateButtons(item, onChanged) {
  const actions = [];
  const add = (label, action, cls = 'pp-btn--secondary pp-btn--sm') =>
    actions.push(el('button', {
      class: `pp-btn ${cls}`,
      type: 'button',
      text: label,
      onclick: async (event) => {
        const button = event.currentTarget;
        setButtonBusy(button, true);
        try {
          const result = await adminApi.moderate(item.id, action);
          toast({ title: 'Aksi admin berhasil', body: result?.message || label + ' diterapkan.', tone: 'success' });
          onChanged();
        } catch (error) {
          toastError(error);
        } finally {
          setButtonBusy(button, false);
        }
      },
    }));

  if (item.moderation_status === 'pending') add('Verifikasi', 'verify', 'pp-btn--primary pp-btn--sm');
  if (item.moderation_status !== 'pending' && !item.is_verified) add('Tandai terverifikasi', 'verify', 'pp-btn--soft pp-btn--sm');
  if (item.is_verified) add('Cabut verifikasi', 'unverify');
  if (item.moderation_status === 'blocked') add('Buka blokir', 'unblock', 'pp-btn--soft pp-btn--sm');
  else add('Blokir', 'block', 'pp-btn--danger pp-btn--sm');
  return actions;
}

function moderationRow(item, onChanged) {
  return el(
    'div',
    { class: 'pp-mod-row' },
    el('img', {
      class: 'pp-mod-row__thumb',
      src: item.photos?.[0] || '/assets/item-fallback.svg',
      alt: item.name,
      onerror: (event) => { event.currentTarget.src = '/assets/item-fallback.svg'; },
    }),
    el('div', { class: 'pp-mod-row__body' },
      el('div', { class: 'pp-mod-row__title', text: item.name }),
      el('div', { class: 'pp-mod-row__meta', text: `${item.owner_name || 'Warga'} · ${item.block_name || '—'} · ${item.category_name || '—'} · ${money(item.deposit)}` }),
    ),
    badge(item.moderation_status || 'active', item.moderation_status === 'pending' ? 'pending' : item.moderation_status === 'blocked' ? 'rejected' : 'available'),
    item.is_verified ? badge('Terverifikasi', 'verified') : null,
    el('div', { class: 'pp-mod-row__actions' },
      el('a', { class: 'pp-btn pp-btn--ghost pp-btn--sm', href: `#/barang/${item.id}`, text: 'Lihat' }),
      ...moderateButtons(item, onChanged),
      el('button', {
        class: 'pp-btn pp-btn--ghost pp-btn--sm',
        type: 'button',
        style: { color: 'var(--pp-rust-600)' },
        text: 'Hapus',
        onclick: async () => {
          const ok = await confirmDialog({ title: 'Hapus barang?', body: `Listing "${item.name}" akan dihapus permanen.`, confirmLabel: 'Hapus', tone: 'danger', requireText: item.name });
          if (!ok) return;
          try {
            await adminApi.removeItem(item.id);
            toast({ title: 'Barang dihapus', tone: 'success' });
            onChanged();
          } catch (error) { toastError(error); }
        },
      }),
    ),
  );
}

function overviewPanel(data, onChanged) {
  const undoBtn = el('button', { class: 'pp-btn pp-btn--secondary', type: 'button' }, icon('undo', { size: 16 }), el('span', { text: 'Undo aksi terakhir' }));
  undoBtn.onclick = async () => {
    const ok = await confirmDialog({ title: 'Batalkan aksi terakhir?', body: 'Undo LIFO hanya membatalkan satu aksi paling atas dan hanya untuk perubahan yang aman.', confirmLabel: 'Undo' });
    if (!ok) return;
    setButtonBusy(undoBtn, true);
    try {
      const result = await adminApi.undo();
      toast({ title: 'Undo berhasil', body: result.message, tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
    finally { setButtonBusy(undoBtn, false); }
  };

  const logs = (data.recent_logs || []).map((row) =>
    el('div', { class: 'pp-audit__row' },
      el('span', { class: 'pp-audit__time', text: timeAgo(row.created_at) }),
      el('span', { class: 'pp-audit__desc', text: `${row.actor_name || 'Sistem'}: ${row.description}` }),
    ),
  );

  return el('div', { class: 'pp-stack' },
    el('div', { class: 'pp-stat-grid pp-stat-grid--six' },
      statCard({ label: 'Warga aktif', value: data.stats.users, iconName: 'users' }),
      statCard({ label: 'Barang', value: data.stats.items, iconName: 'box' }),
      statCard({ label: 'Peminjaman', value: data.stats.loans, iconName: 'trend' }),
      statCard({ label: 'Menunggu verifikasi', value: data.stats.pending_items, iconName: 'shield', tone: 'amber' }),
      statCard({ label: 'Laporan terbuka', value: data.stats.open_reports, iconName: 'flag', tone: 'rust' }),
      statCard({ label: 'Pinjaman telat', value: data.stats.late_loans, iconName: 'clock', tone: 'rust' }),
    ),
    el('div', { class: 'pp-dash-grid pp-dash-grid--2' },
      panelCard('Pertumbuhan komunitas', 'Enam bulan terakhir', null, [growthChart(data.growth || [])]),
      panelCard('Audit terbaru', 'Tersimpan permanen', el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Semua log', onclick: () => go('log') }), [el('div', { class: 'pp-audit' }, logs)]),
    ),
    panelCard('Barang menunggu verifikasi', 'Tinjau sebelum tampil di marketplace', el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Kelola', onclick: () => go('moderasi') }),
      (data.pending_items || []).map((item) => moderationRow({ ...item, moderation_status: 'pending' }, onChanged)),
    ),
    panelCard('Pengembalian terlambat', 'Perlu tindak lanjut admin', el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Detail', onclick: () => go('telat') }),
      (data.late_loans || []).map((row) =>
        el('div', { class: 'pp-request-row' },
          el('div', { class: 'pp-grow' }, el('div', { class: 'pp-xs pp-strong', text: row.item_name }), el('div', { class: 'pp-xs pp-muted', text: `${row.owner_name} → ${row.borrower_name} · jam kembali ${dateShort(row.end_date)}` })),
          badge(`+${row.late_days || 0} hari`, 'late'),
        ),
      ),
    ),
    el('div', { class: 'pp-alert pp-alert--info' },
      icon('undo', { size: 17 }),
      el('div', { class: 'pp-grow' }, el('strong', { text: 'Tumpukan undo (LIFO)' }), el('span', { text: 'Hanya aksi aman yang bisa dikembalikan. Aksi transaksi bersifat final dan tetap tercatat di audit.' })),
      undoBtn,
    ),
  );
}

function usersPanel(data, onChanged) {
  const q = el('input', { class: 'pp-input', type: 'search', placeholder: 'Cari nama atau email', value: data.query?.q || '' });
  const role = selectInput('role', [{ value: '', label: 'Semua role' }, { value: 'warga', label: 'Warga' }, { value: 'admin', label: 'Admin' }], data.query?.role || '');
  const status = selectInput('status', [{ value: '', label: 'Semua status' }, { value: 'active', label: 'Aktif' }, { value: 'suspended', label: 'Ditangguhkan' }], data.query?.status || '');
  const apply = el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'button', text: 'Terapkan' });
  apply.onclick = () => go('pengguna', { q: q.value.trim(), role: role.value, status: status.value });

  const rows = (data.users || []).map((user) => {
    const isSelf = user.id === getState().user?.id;
    const roleBtn = el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: user.role === 'admin' ? 'Jadikan warga' : 'Jadikan admin' });
    roleBtn.onclick = async () => {
      try {
        await adminApi.updateUser(user.id, { role: user.role === 'admin' ? 'warga' : 'admin' });
        toast({ title: 'Role diperbarui', tone: 'success' });
        onChanged();
      } catch (error) { toastError(error); }
    };
    const statusBtn = el('button', { class: `pp-btn pp-btn--sm ${user.status === 'active' ? 'pp-btn--ghost' : 'pp-btn--soft'}`, type: 'button', text: user.status === 'active' ? 'Nonaktifkan' : 'Aktifkan' });
    statusBtn.onclick = async () => {
      const ok = await confirmDialog({ title: user.status === 'active' ? 'Nonaktifkan akun?' : 'Aktifkan akun?', body: `${user.name} akan ${user.status === 'active' ? 'kehilangan akses login' : 'dapat masuk kembali'}.`, confirmLabel: 'Lanjutkan' });
      if (!ok) return;
      try {
        await adminApi.updateUser(user.id, { status: user.status === 'active' ? 'suspended' : 'active' });
        toast({ title: 'Status akun diperbarui', tone: 'success' });
        onChanged();
      } catch (error) { toastError(error); }
    };
    return el('div', { class: 'pp-mod-row' },
      el('div', { class: 'pp-table__user pp-grow' }, avatar(user, 'sm'),
        el('div', {}, el('div', { class: 'pp-table__name', text: user.name }), el('div', { class: 'pp-table__sub', text: `${user.email} · ${user.block_name || '—'}` })),
      ),
      badge(user.role, user.role === 'admin' ? 'admin' : 'neutral'),
      badge(user.status, user.status === 'active' ? 'available' : 'rejected'),
      el('span', { class: 'pp-xs pp-muted', text: `${user.item_count || 0} barang · ${user.borrow_count || 0} pinjam` }),
      el('div', { class: 'pp-mod-row__actions' },
        isSelf ? badge('Akun kamu', 'waiting') : roleBtn,
        isSelf ? null : statusBtn,
      ),
    );
  });

  return el('div', { class: 'pp-stack' },
    panelCard('Filter pengguna', null, null, [
      el('div', { class: 'pp-filterbar' }, el('div', { style: { flex: '1 1 220px' } }, q), role, status, apply),
    ]),
    panelCard('Daftar warga', `${data.users?.length || 0} akun`, null, rows),
  );
}

function categoryPanel(data, onChanged) {
  const nested = Array.isArray(data.categories)
    ? data.categories
    : data.categories?.categories || [];
  const flat = Array.isArray(data.flat)
    ? data.flat
    : data.categories?.flat || [];
  const parents = [{ value: '', label: 'Kategori akar' }, ...flat.map((node) => ({ value: node.id, label: `${node.name} (${node.parent_id ? 'turunan' : 'akar'})` }))];
  const name = textInput('name', { placeholder: 'Nama kategori baru' });
  const parent = selectInput('parent_id', parents, '');
  const iconName = textInput('icon', { placeholder: 'box', value: 'box' });
  const create = el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'button', text: 'Tambah kategori' });
  create.onclick = async () => {
    if (name.value.trim().length < 2) { name.focus(); return; }
    setButtonBusy(create, true);
    try {
      await adminApi.createCategory({ name: name.value.trim(), parent_id: parent.value || null, icon: iconName.value.trim() || 'box' });
      toast({ title: 'Kategori ditambahkan', tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
    finally { setButtonBusy(create, false); }
  };

  const rows = [];
  const walk = (node, depth) => {
    rows.push(el('div', { class: 'pp-mod-row' },
      el('span', { class: 'pp-xs pp-muted', style: { minWidth: '28px' }, text: String(depth) }),
      el('div', { class: 'pp-grow' }, el('div', { class: 'pp-mod-row__title', text: `${depth ? '↳ ' : ''}${node.name}` }), el('div', { class: 'pp-mod-row__meta', text: `${node.slug} · ${node.item_count || 0} barang · ${node.available_count || 0} tersedia` })),
      el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Ubah', onclick: () => editCategory(node, onChanged) }),
      el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', style: { color: 'var(--pp-rust-600)' }, text: 'Hapus', onclick: async () => {
        const ok = await confirmDialog({ title: 'Hapus kategori?', body: `Kategori "${node.name}" hanya bisa dihapus jika tidak dipakai barang dan tidak memiliki turunan.`, confirmLabel: 'Hapus', tone: 'danger' });
        if (!ok) return;
        try { await adminApi.deleteCategory(node.id); toast({ title: 'Kategori dihapus', tone: 'success' }); onChanged(); }
        catch (error) { toastError(error); }
      } }),
    ));
    for (const child of node.children || []) walk(child, depth + 1);
  };
  for (const root of nested) walk(root, 0);

  return el('div', { class: 'pp-stack' },
    panelCard('Tambah kategori', 'Gunakan kategori daun untuk barang', null, [
      el('div', { class: 'pp-filterbar' }, name, parent, iconName, create),
    ]),
    panelCard('Pohon kategori', `${flat.length || 0} node`, null, rows),
  );
}

function editCategory(node, onChanged) {
  const name = textInput('name', { value: node.name });
  const iconName = textInput('icon', { value: node.icon || 'box' });
  const submit = el('button', { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Simpan' });
  const modal = openModal({
    title: 'Ubah kategori',
    subtitle: node.name,
    body: el('div', {}, el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Nama' }), name), el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Ikon' }), iconName)),
    footer: [el('button', { class: 'pp-btn pp-btn--ghost', type: 'button', text: 'Batal', onclick: () => modal.close() }), submit],
  });
  submit.onclick = async () => {
    setButtonBusy(submit, true);
    try {
      await adminApi.updateCategory(node.id, { name: name.value.trim(), icon: iconName.value.trim() });
      modal.close();
      toast({ title: 'Kategori diperbarui', tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
    finally { setButtonBusy(submit, false); }
  };
}

function blocksPanel(data, onChanged) {
  const blockOptions = (data.blocks || []).map((row) => ({ value: row.id, label: row.name }));
  const name = textInput('name', { placeholder: 'Nama blok baru' });
  const rt = textInput('rt', { placeholder: '05' });
  const rw = textInput('rw', { placeholder: '08' });
  const description = textInput('description', { placeholder: 'Keterangan singkat' });
  const addBlock = el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'button', text: 'Tambah blok' });
  addBlock.onclick = async () => {
    if (name.value.trim().length < 3) { name.focus(); return; }
    try {
      await adminApi.createBlock({ name: name.value.trim(), rt: rt.value.trim(), rw: rw.value.trim(), description: description.value.trim() });
      toast({ title: 'Blok ditambahkan', tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
  };

  const from = selectInput('from_block', [{ value: '', label: 'Dari blok', disabled: true }, ...blockOptions], '');
  const to = selectInput('to_block', [{ value: '', label: 'Ke blok', disabled: true }, ...blockOptions], '');
  const meters = textInput('meters', { type: 'number', placeholder: 'Jarak (m)', min: '10', max: '10000' });
  const addEdge = el('button', { class: 'pp-btn pp-btn--secondary pp-btn--sm', type: 'button', text: 'Tambah jalur' });
  addEdge.onclick = async () => {
    try {
      await adminApi.createEdge({ from_block: from.value, to_block: to.value, meters: Number(meters.value) });
      toast({ title: 'Jalur ditambahkan', tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
  };

  const blockRows = (data.blocks || []).map((row) =>
    el('div', { class: 'pp-mod-row' },
      el('div', { class: 'pp-grow' }, el('div', { class: 'pp-mod-row__title', text: row.name }), el('div', { class: 'pp-mod-row__meta', text: `RT ${row.rt || '—'} / RW ${row.rw || '—'} · ${row.member_count || 0} warga · ${row.item_count || 0} barang` })),
      el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Ubah', onclick: () => editBlock(row, onChanged) }),
      el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', style: { color: 'var(--pp-rust-600)' }, text: 'Hapus', onclick: async () => {
        const ok = await confirmDialog({ title: 'Hapus blok?', body: 'Blok hanya bisa dihapus jika tidak dipakai warga, barang, atau jalur.', confirmLabel: 'Hapus', tone: 'danger' });
        if (!ok) return;
        try { await adminApi.deleteBlock(row.id); toast({ title: 'Blok dihapus', tone: 'success' }); onChanged(); }
        catch (error) { toastError(error); }
      } }),
    ),
  );

  const edgeRows = (data.edges || []).map((row) =>
    el('div', { class: 'pp-mod-row' },
      el('div', { class: 'pp-grow' }, el('div', { class: 'pp-mod-row__title', text: `${row.from_block} → ${row.to_block}` }), el('div', { class: 'pp-mod-row__meta', text: `${row.meters} meter` })),
      el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', style: { color: 'var(--pp-rust-600)' }, text: 'Hapus', onclick: async () => {
        try { await adminApi.deleteEdge(row.id); toast({ title: 'Jalur dihapus', tone: 'success' }); onChanged(); }
        catch (error) { toastError(error); }
      } }),
    ),
  );

  return el('div', { class: 'pp-stack' },
    panelCard('Tambah blok & jalur', 'Sisi graph berbobot jarak meter untuk algoritma Dijkstra', null, [
      el('div', { class: 'pp-filterbar' }, name, rt, rw, description, addBlock),
      el('hr', { class: 'pp-divider' }),
      el('div', { class: 'pp-filterbar' }, from, to, meters, addEdge),
    ]),
    panelCard('Blok komunitas', `${data.blocks?.length || 0} blok`, null, blockRows),
    panelCard('Jalur kedekatan', `${data.edges?.length || 0} sisi`, null, edgeRows),
  );
}

function editBlock(block, onChanged) {
  const name = textInput('name', { value: block.name });
  const description = textInput('description', { value: block.description || '' });
  const submit = el('button', { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Simpan' });
  const modal = openModal({
    title: 'Ubah blok',
    subtitle: block.name,
    body: el('div', {}, el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Nama' }), name), el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Deskripsi' }), description)),
    footer: [el('button', { class: 'pp-btn pp-btn--ghost', type: 'button', text: 'Batal', onclick: () => modal.close() }), submit],
  });
  submit.onclick = async () => {
    try {
      await adminApi.updateBlock(block.id, { name: name.value.trim(), description: description.value.trim() });
      modal.close();
      toast({ title: 'Blok diperbarui', tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
  };
}

function reportsPanel(data, onChanged) {
  const rows = (data.reports || []).map((report) =>
    el('div', { class: 'pp-mod-row' },
      el('span', { class: 'pp-stat__icon pp-stat__icon--rust' }, icon('flag', { size: 15 })),
      el('div', { class: 'pp-grow' },
        el('div', { class: 'pp-mod-row__title', text: report.reason }),
        el('div', { class: 'pp-mod-row__meta', text: `${report.reporter_name} · ${report.target_type === 'item' ? report.item_name : report.target_user_name} · ${timeAgo(report.created_at)}` }),
        report.details ? el('div', { class: 'pp-xs pp-muted', style: { marginTop: '4px' }, text: report.details }) : null,
      ),
      statusBadge(report.status),
      report.status === 'open'
        ? el('div', { class: 'pp-mod-row__actions' },
            el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'button', text: 'Selesaikan', onclick: async () => {
              try { await adminApi.resolveReport(report.id, 'resolved'); toast({ title: 'Laporan selesai', tone: 'success' }); onChanged(); }
              catch (error) { toastError(error); }
            } }),
            el('button', { class: 'pp-btn pp-btn--ghost pp-btn--sm', type: 'button', text: 'Abaikan', onclick: async () => {
              try { await adminApi.resolveReport(report.id, 'dismissed'); onChanged(); }
              catch (error) { toastError(error); }
            } }),
          )
        : null,
    ),
  );
  return panelCard('Laporan warga', `${data.reports?.length || 0} laporan`, null, rows);
}

function logsPanel(data) {
  const rows = (data.logs || []).map((row) =>
    el('div', { class: 'pp-audit__row' },
      el('span', { class: 'pp-audit__time', text: `${dateShort(row.created_at)} · ${timeAgo(row.created_at)}` }),
      el('span', { class: 'pp-audit__desc', text: `${row.actor_name || 'Sistem'} — ${row.description}` }),
      el('span', { class: 'pp-xs pp-muted', text: row.action || '' }),
    ),
  );
  return panelCard('Log aktivitas', 'Catatan audit permanen', null, [el('div', { class: 'pp-audit' }, rows)]);
}

function latePanel(data) {
  const rows = (data.active || data.loans || data.late_loans || []).map((row) =>
    el('div', { class: 'pp-mod-row' },
      el('div', { class: 'pp-grow' }, el('div', { class: 'pp-mod-row__title', text: row.item_name || 'Barang' }), el('div', { class: 'pp-mod-row__meta', text: `${row.borrower_name} dari ${row.owner_name} · jatuh tempo ${dateShort(row.end_date)}` })),
      badge(`+${row.late_days || 0} hari`, 'late'),
    ),
  );
  return panelCard('Pinjaman terlambat', 'Admin dapat mengingatkan kedua pihak', null, rows);
}

function settingsPanel(data, onChanged) {
  const settings = data.settings || {};
  const communityName = textInput('community_name', { value: settings.community_name || '' });
  const city = textInput('city', { value: settings.city || '' });
  const address = textInput('address', { value: settings.address || '' });
  const defaultDays = textInput('default_max_days', { type: 'number', value: String(settings.default_max_days || 7), min: '1', max: '30' });
  const noticeDays = textInput('late_return_notice_days', { type: 'number', value: String(settings.late_return_notice_days || 2), min: '0', max: '14' });
  const allowQueue = el('input', { type: 'checkbox', checked: settings.allow_queue !== false });
  const requireVerify = el('input', { type: 'checkbox', checked: settings.require_admin_verification === true || settings.require_admin_verification === 'true' });
  const contactPolicy = selectInput('contact_policy', [
    { value: 'on_approval', label: 'Setelah persetujuan pemilik' },
    { value: 'always', label: 'Selalu tersedia' },
    { value: 'never', label: 'Tidak dibagikan' },
  ], settings.contact_policy || 'on_approval');
  const save = el('button', { class: 'pp-btn pp-btn--primary', type: 'button', text: 'Simpan pengaturan' });
  save.onclick = async () => {
    setButtonBusy(save, true);
    try {
      await adminApi.updateSettings({
        community_name: communityName.value.trim(),
        city: city.value.trim(),
        address: address.value.trim(),
        default_max_days: Number(defaultDays.value),
        late_return_notice_days: Number(noticeDays.value),
        allow_queue: allowQueue.checked,
        require_admin_verification: requireVerify.checked,
        contact_policy: contactPolicy.value,
      });
      toast({ title: 'Pengaturan disimpan', tone: 'success' });
      onChanged();
    } catch (error) { toastError(error); }
    finally { setButtonBusy(save, false); }
  };

  return panelCard('Pengaturan komunitas', 'Berlaku untuk seluruh warga', null, [
    el('div', { class: 'pp-two-col' },
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Nama komunitas' }), communityName),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Kota' }), city),
    ),
    el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Alamat' }), address),
    el('div', { class: 'pp-two-col' },
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Durasi default (hari)' }), defaultDays),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Pengingat keterlambatan (hari)' }), noticeDays),
    ),
    el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Kebijakan kontak' }), contactPolicy),
    el('div', { class: 'pp-stack', style: { marginTop: '12px', gap: '10px' } },
      el('label', { class: 'pp-check' }, allowQueue, el('span', { text: 'Izinkan sistem antrean untuk barang yang sedang dipinjam' })),
      el('label', { class: 'pp-check' }, requireVerify, el('span', { text: 'Barang baru perlu verifikasi admin sebelum tampil' })),
    ),
    el('div', { style: { marginTop: '18px' } }, save),
  ]);
}

export async function render(ctx) {
  const panel = PANELS.some((item) => item.value === ctx.query.panel) ? ctx.query.panel : 'ringkasan';
  const wrap = el('div', { class: 'container page' });

  let overview;
  let extra = {};
  try {
    const tasks = { overview: adminApi.overview() };
    if (panel === 'pengguna') {
      extra.users = adminApi.users({ q: ctx.query.q || '', role: ctx.query.role || '', status: ctx.query.status || '' });
      extra.query = ctx.query;
    }
    if (panel === 'moderasi') extra.items = adminApi.items({ status: ctx.query.status || '', q: ctx.query.q || '' });
    if (panel === 'kategori') extra.categories = adminApi.categories();
    if (panel === 'blok') { extra.blocks = adminApi.blocks(); extra.edges = adminApi.edges(); }
    if (panel === 'laporan') extra.reports = adminApi.reports();
    if (panel === 'log') extra.logs = adminApi.logs({ limit: 60 });
    if (panel === 'telat') extra.late = adminApi.late();
    if (panel === 'pengaturan') extra.settings = adminApi.settings();

    const keys = Object.keys(tasks);
    const values = await Promise.all(Object.values(tasks));
    const extraKeys = Object.keys(extra).filter((key) => key !== 'query');
    const extraValues = await Promise.all(extraKeys.map((key) => extra[key]));
    overview = values[0];
    extraKeys.forEach((key, index) => {
      const value = extraValues[index];
      extra[key] = value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1
        ? Object.values(value)[0]
        : value;
    });
  } catch (error) {
    return { node: el('div', {}, alert({ tone: 'danger', title: 'Akses admin gagal', body: error.message })), title: 'Panel admin' };
  }

  const onChanged = () => go(panel, {});
  const user = getState().user;

  const content = el('div', { class: 'pp-stack' },
    el('div', { class: 'pp-dash-head' },
      el('div', {},
        el('div', { class: 'pp-dash-head__eyebrow', text: 'Pengurus komunitas' }),
        el('h1', { class: 'pp-dash-head__title', text: 'Panel admin RT/RW' }),
        el('p', { class: 'pp-dash-head__sub', text: `Kelola warga, barang, kategori, blok, dan laporan komunitas · ${user?.name || ''}` }),
      ),
      el('button', { class: 'pp-btn pp-btn--secondary', type: 'button', onclick: async () => {
        const ok = await confirmDialog({ title: 'Undo aksi terakhir?', body: 'Hanya aksi aman yang bisa dibatalkan.', confirmLabel: 'Undo' });
        if (!ok) return;
        try { const result = await adminApi.undo(); toast({ title: 'Undo berhasil', body: result.message, tone: 'success' }); onChanged(); }
        catch (error) { toastError(error); }
      } }, icon('undo', { size: 16 }), el('span', { text: 'Undo LIFO' })),
    ),
    tabs({
      items: PANELS.map((item) => ({
        ...item,
        count: item.value === 'moderasi' ? overview.stats.pending_items : item.value === 'laporan' ? overview.stats.open_reports : null,
      })),
      active: panel,
      onChange: (value) => go(value),
    }),
  );

  const body =
    panel === 'pengguna' ? usersPanel(extra, onChanged)
      : panel === 'moderasi' ? moderationSection(extra, onChanged, ctx)
        : panel === 'kategori' ? categoryPanel(extra, onChanged)
          : panel === 'blok' ? blocksPanel(extra, onChanged)
            : panel === 'laporan' ? reportsPanel(extra, onChanged)
              : panel === 'log' ? logsPanel(extra)
                : panel === 'telat' ? latePanel(extra)
                  : panel === 'pengaturan' ? settingsPanel(extra, onChanged)
                    : overviewPanel(overview, onChanged);
  content.appendChild(body);

  const groups = [
    { label: 'Utama', items: PANELS.slice(0, 4).map((item) => ({ href: `/admin?panel=${item.value}`, label: item.label, icon: item.icon })) },
    { label: 'Pengawasan', items: PANELS.slice(4).map((item) => ({ href: `/admin?panel=${item.value}`, label: item.label, icon: item.icon })) },
    { label: 'Navigasi', items: [{ href: '/dashboard', label: 'Dashboard saya', icon: 'dashboard' }, { href: '/struktur', label: 'Struktur data', icon: 'list' }] },
  ];

  return {
    node: dashShell({ active: `/admin?panel=${panel}`, groups, content }),
    title: 'Panel admin',
  };
}

function moderationSection(extra, onChanged, ctx) {
  const q = el('input', { class: 'pp-input', type: 'search', placeholder: 'Cari nama barang', value: ctx.query.q || '' });
  const status = selectInput('status', [
    { value: '', label: 'Semua status' },
    { value: 'pending', label: 'Menunggu verifikasi' },
    { value: 'active', label: 'Aktif' },
    { value: 'blocked', label: 'Diblokir' },
  ], ctx.query.status || '');
  const apply = el('button', { class: 'pp-btn pp-btn--primary pp-btn--sm', type: 'button', text: 'Terapkan' });
  apply.onclick = () => go('moderasi', { q: q.value.trim(), status: status.value });

  return el('div', { class: 'pp-stack' },
    panelCard('Filter barang', null, null, [el('div', { class: 'pp-filterbar' }, q, status, apply)]),
    panelCard('Semua barang', `${extra.items?.length || 0} barang`, null, (extra.items || []).map((item) => moderationRow(item, onChanged))),
  );
}
