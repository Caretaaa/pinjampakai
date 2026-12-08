import { one, query, transaction } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import { nowISO, todayISO, lastMonths, monthLabel } from '../utils/dates.js';
import * as validate from '../utils/validate.js';
import { recordAudit, pushAction, listAuditLogs } from './audit.js';
import { notify } from './notifications.js';
import {
  createCategory,
  updateCategory,
  deleteCategory,
} from './categories.js';
import { parsePhotos } from './mappers.js';

async function monthCounts(table, column = 'created_at') {
  return query(
    `SELECT substr(${column}, 1, 7) AS month, COUNT(*)::int AS total FROM ${table} GROUP BY 1`,
  );
}

export async function getAdminOverview() {
  const today = todayISO();
  const [
    users,
    items,
    loans,
    available,
    borrowed,
    pendingItems,
    openReports,
    activeLoans,
    lateLoans,
    userMonths,
    itemMonths,
    loanMonths,
    logs,
    pendingList,
    lateList,
    reports,
  ] = await Promise.all([
    query(`SELECT COUNT(*)::int AS c FROM users WHERE status = 'active'`),
    query(`SELECT COUNT(*)::int AS c FROM items WHERE moderation_status <> 'deleted'`),
    query(`SELECT COUNT(*)::int AS c FROM loans`),
    query(`SELECT COUNT(*)::int AS c FROM items WHERE availability = 'available' AND moderation_status = 'active'`),
    query(`SELECT COUNT(*)::int AS c FROM items WHERE availability = 'borrowed' AND moderation_status = 'active'`),
    query(`SELECT COUNT(*)::int AS c FROM items WHERE moderation_status = 'pending'`),
    query(`SELECT COUNT(*)::int AS c FROM reports WHERE status = 'open'`),
    query(`SELECT COUNT(*)::int AS c FROM loans WHERE status = 'active'`),
    query(`SELECT COUNT(*)::int AS c FROM loans WHERE status = 'active' AND end_date < $1`, [today]),
    monthCounts('users'),
    monthCounts('items'),
    monthCounts('loans'),
    listAuditLogs({ limit: 8 }),
    query(
      `SELECT i.*, u.name AS owner_name, b.name AS block_name, c.name AS category_name
       FROM items i JOIN users u ON u.id = i.owner_id
       JOIN blocks b ON b.id = i.block_id JOIN categories c ON c.id = i.category_id
       WHERE i.moderation_status = 'pending' ORDER BY i.created_at DESC LIMIT 6`,
    ),
    query(
      `SELECT l.*, i.name AS item_name, ou.name AS owner_name, bu.name AS borrower_name
       FROM loans l JOIN items i ON i.id = l.item_id
       JOIN users ou ON ou.id = l.owner_id JOIN users bu ON bu.id = l.borrower_id
       WHERE l.status = 'active' AND l.end_date < $1 ORDER BY l.end_date ASC LIMIT 6`,
      [today],
    ),
    query(
      `SELECT r.*, u.name AS reporter_name, i.name AS item_name
       FROM reports r JOIN users u ON u.id = r.reporter_id
       LEFT JOIN items i ON r.target_type = 'item' AND i.id = r.target_id
       WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 6`,
    ),
  ]);

  const months = lastMonths(6);
  const toMap = (rows) => new Map(rows.map((row) => [row.month, Number(row.total)]));
  const userMap = toMap(userMonths);
  const itemMap = toMap(itemMonths);
  const loanMap = toMap(loanMonths);

  return {
    stats: {
      users: Number(users[0]?.c || 0),
      items: Number(items[0]?.c || 0),
      loans: Number(loans[0]?.c || 0),
      available: Number(available[0]?.c || 0),
      borrowed: Number(borrowed[0]?.c || 0),
      pending_items: Number(pendingItems[0]?.c || 0),
      open_reports: Number(openReports[0]?.c || 0),
      active_loans: Number(activeLoans[0]?.c || 0),
      late_loans: Number(lateLoans[0]?.c || 0),
    },
    growth: months.map((month) => ({
      month,
      label: monthLabel(month),
      users: userMap.get(month) || 0,
      items: itemMap.get(month) || 0,
      loans: loanMap.get(month) || 0,
    })),
    recent_logs: logs,
    pending_items: pendingList.map((row) => ({
      id: row.id,
      name: row.name,
      owner_name: row.owner_name,
      block_name: row.block_name,
      category_name: row.category_name,
      photos: parsePhotos(row.photos),
      created_at: row.created_at,
    })),
    late_loans: lateList,
    open_reports: reports,
  };
}

export async function listUsers({ q = '', role = '', status = '' } = {}) {
  const params = [];
  const clauses = ['1=1'];
  if (q) {
    params.push(`%${String(q).slice(0, 60)}%`);
    const p = `$${params.length}`;
    clauses.push(`(u.name ILIKE ${p} OR u.email ILIKE ${p})`);
  }
  if (role) {
    params.push(validate.oneOf(role, 'Role', ['warga', 'admin']));
    clauses.push(`u.role = $${params.length}`);
  }
  if (status) {
    params.push(validate.oneOf(status, 'Status', ['active', 'suspended']));
    clauses.push(`u.status = $${params.length}`);
  }
  const rows = await query(
    `SELECT u.id, u.name, u.email, u.role, u.status, u.block_id, u.rating,
            u.review_count, u.created_at, b.name AS block_name,
            (SELECT COUNT(*)::int FROM items i WHERE i.owner_id = u.id AND i.moderation_status <> 'deleted') AS item_count,
            (SELECT COUNT(*)::int FROM loans l WHERE l.borrower_id = u.id) AS borrow_count
     FROM users u LEFT JOIN blocks b ON b.id = u.block_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY u.created_at DESC LIMIT 200`,
    params,
  );
  return rows;
}

export async function updateUser(actor, userId, payload = {}) {
  const user = await one('SELECT * FROM users WHERE id = $1', [userId]);
  if (!user) throw AppError.notFound('Pengguna tidak ditemukan.');
  if (user.id === actor.id && (payload.role || payload.status)) {
    const requestedRole = payload.role ?? user.role;
    const requestedStatus = payload.status ?? user.status;
    if (requestedRole !== user.role || requestedStatus !== user.status) {
      throw AppError.validation('Kamu tidak dapat mengubah role atau status akun sendiri.');
    }
  }

  const role = payload.role !== undefined
    ? validate.oneOf(payload.role, 'Role', ['warga', 'admin'])
    : user.role;
  const status = payload.status !== undefined
    ? validate.oneOf(payload.status, 'Status', ['active', 'suspended'])
    : user.status;

  if (user.role === 'admin' && role !== 'admin') {
    const admins = await one(`SELECT COUNT(*)::int AS c FROM users WHERE role = 'admin' AND status = 'active'`);
    if (Number(admins?.c || 0) <= 1) {
      throw AppError.conflict('Minimal harus ada satu admin aktif.');
    }
  }

  await query('UPDATE users SET role = $1, status = $2 WHERE id = $3', [role, status, userId]);

  await recordAudit({
    actorId: actor.id,
    action: 'user.update',
    entityType: 'user',
    entityId: userId,
    description: `${actor.name} mengubah akun ${user.name} (role: ${role}, status: ${status})`,
    metadata: { before: { role: user.role, status: user.status }, after: { role, status } },
  });
  if (status !== user.status) {
    await notify({
      userId,
      type: 'moderation',
      title: status === 'suspended' ? 'Akun dinonaktifkan' : 'Akun diaktifkan kembali',
      body:
        status === 'suspended'
          ? 'Hubungi admin komunitas jika kamu merasa ini kekeliruan.'
          : 'Kamu sudah dapat kembali menggunakan PinjamPakai.',
      link: '#/',
    });
  }
  return { id: userId, role, status };
}

export async function listAdminItems({ status = '', q = '' } = {}) {
  const params = [];
  const clauses = ["i.moderation_status <> 'deleted'"];
  if (status) {
    params.push(validate.oneOf(status, 'Status', ['active', 'pending', 'blocked']));
    clauses.push(`i.moderation_status = $${params.length}`);
  }
  if (q) {
    params.push(`%${String(q).slice(0, 60)}%`);
    clauses.push(`i.name ILIKE $${params.length}`);
  }
  const rows = await query(
    `SELECT i.*, u.name AS owner_name, b.name AS block_name, c.name AS category_name
     FROM items i JOIN users u ON u.id = i.owner_id
     JOIN blocks b ON b.id = i.block_id JOIN categories c ON c.id = i.category_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY CASE i.moderation_status WHEN 'pending' THEN 0 ELSE 1 END, i.created_at DESC
     LIMIT 200`,
    params,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    condition: row.condition,
    availability: row.availability,
    moderation_status: row.moderation_status,
    is_verified: Boolean(row.is_verified),
    photos: parsePhotos(row.photos),
    deposit: Number(row.deposit || 0),
    fee: Number(row.fee || 0),
    borrow_count: Number(row.borrow_count || 0),
    created_at: row.created_at,
    owner: { id: row.owner_id, name: row.owner_name },
    block_name: row.block_name,
    category_name: row.category_name,
  }));
}

export async function moderateItem(actor, itemId, action) {
  const item = await one('SELECT * FROM items WHERE id = $1', [itemId]);
  if (!item) throw AppError.notFound('Barang tidak ditemukan.');
  const allowed = ['verify', 'unverify', 'block', 'unblock'];
  validate.oneOf(action, 'Aksi', allowed);

  if (action === 'block') {
    const active = await one(
      `SELECT id FROM loans WHERE item_id = $1 AND status = 'active' LIMIT 1`,
      [itemId],
    );
    if (active) {
      throw AppError.conflict('Barang sedang dipinjam. Tunggu pengembalian sebelum memblokir.');
    }
  }

  await transaction(async (tx) => {
    if (action === 'verify') {
      await tx.query(`UPDATE items SET is_verified = TRUE, moderation_status = 'active' WHERE id = $1`, [itemId]);
    } else if (action === 'unverify') {
      await tx.query(`UPDATE items SET is_verified = FALSE WHERE id = $1`, [itemId]);
    } else if (action === 'block') {
      await tx.query(
        `UPDATE items SET moderation_status = 'blocked', availability = 'inactive' WHERE id = $1`,
        [itemId],
      );
      const openRequests = await tx.query(
        `SELECT id, borrower_id FROM borrow_requests WHERE item_id = $1 AND status IN ('pending','queued','ready')`,
        [itemId],
      );
      await tx.query(
        `UPDATE borrow_requests SET status = 'cancelled', decided_at = $2
         WHERE item_id = $1 AND status IN ('pending','queued','ready')`,
        [itemId, nowISO()],
      );
      await tx.query(`UPDATE queue_entries SET status = 'cancelled' WHERE item_id = $1`, [itemId]);
      for (const request of openRequests) {
        await notify(
          {
            userId: request.borrower_id,
            type: 'moderation',
            title: `Permintaan dibatalkan: ${item.name}`,
            body: 'Barang diblokir sementara oleh admin komunitas.',
            link: '#/permintaan-saya',
          },
          tx,
        );
      }
    } else if (action === 'unblock') {
      await tx.query(
        `UPDATE items SET moderation_status = 'active', availability = 'available' WHERE id = $1`,
        [itemId],
      );
    }
    await recordAudit(
      {
        actorId: actor.id,
        action: `item.${action}`,
        entityType: 'item',
        entityId: itemId,
        description: `${actor.name} melakukan ${action} pada barang "${item.name}"`,
      },
      tx,
    );
    await notify(
      {
        userId: item.owner_id,
        type: 'moderation',
        title:
          action === 'verify'
            ? 'Barang berhasil diverifikasi'
            : action === 'block'
              ? 'Barang diblokir admin'
              : action === 'unblock'
                ? 'Barang diaktifkan kembali'
                : 'Verifikasi barang dicabut',
        body: `Barang: ${item.name}`,
        link: '#/barang-saya',
      },
      tx,
    );
  });
  return { id: itemId, action };
}

export async function adminCreateCategory(actor, payload) {
  const category = await createCategory(payload, actor.id);
  await recordAudit({
    actorId: actor.id,
    action: 'category.create',
    entityType: 'category',
    entityId: category.id,
    description: `${actor.name} menambahkan kategori "${category.name}"`,
  });
  await pushAction({
    actorId: actor.id,
    type: 'category.create',
    description: `Menambahkan kategori "${category.name}"`,
    payload: { categoryId: category.id },
  });
  return category;
}

export async function adminUpdateCategory(actor, id, payload) {
  const before = await one('SELECT * FROM categories WHERE id = $1', [id]);
  if (!before) throw AppError.notFound('Kategori tidak ditemukan.');
  const updated = await updateCategory(id, payload);
  await recordAudit({
    actorId: actor.id,
    action: 'category.update',
    entityType: 'category',
    entityId: id,
    description: `${actor.name} mengubah kategori "${before.name}"`,
    metadata: { before, after: updated },
  });
  return updated;
}

export async function adminDeleteCategory(actor, id) {
  const category = await deleteCategory(id);
  await recordAudit({
    actorId: actor.id,
    action: 'category.delete',
    entityType: 'category',
    entityId: id,
    description: `${actor.name} menghapus kategori "${category.name}"`,
    metadata: { category },
  });
  return { id };
}

export async function listReports({ status = '' } = {}) {
  const params = [];
  const clauses = ['1=1'];
  if (status) {
    params.push(validate.oneOf(status, 'Status', ['open', 'resolved', 'dismissed']));
    clauses.push(`r.status = $${params.length}`);
  }
  const rows = await query(
    `SELECT r.*, u.name AS reporter_name, i.name AS item_name, tu.name AS target_user_name
     FROM reports r
     JOIN users u ON u.id = r.reporter_id
     LEFT JOIN items i ON r.target_type = 'item' AND i.id = r.target_id
     LEFT JOIN users tu ON r.target_type = 'user' AND tu.id = r.target_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY r.status = 'open' DESC, r.created_at DESC LIMIT 100`,
    params,
  );
  return rows;
}

export async function resolveReport(actor, reportId, status) {
  validate.oneOf(status, 'Status laporan', ['resolved', 'dismissed']);
  const report = await one('SELECT * FROM reports WHERE id = $1', [reportId]);
  if (!report) throw AppError.notFound('Laporan tidak ditemukan.');
  await query(`UPDATE reports SET status = $1, resolved_at = $2 WHERE id = $3`, [
    status,
    nowISO(),
    reportId,
  ]);
  await recordAudit({
    actorId: actor.id,
    action: `report.${status}`,
    entityType: 'report',
    entityId: reportId,
    description: `${actor.name} menandai laporan sebagai ${status}`,
  });
  await notify({
    userId: report.reporter_id,
    type: 'report',
    title: 'Laporanmu sudah ditinjau',
    body: status === 'resolved' ? 'Admin telah menindaklanjuti laporanmu.' : 'Laporan ditutup tanpa tindakan.',
    link: '#/bantuan',
  });
  return { id: reportId, status };
}

export async function createReport(actor, payload) {
  const targetType = validate.oneOf(payload.target_type, 'Jenis target', ['item', 'user']);
  const targetId = validate.text(payload.target_id, 'Target', { min: 2, max: 60 });
  const reason = validate.text(payload.reason, 'Alasan', { min: 5, max: 200 });
  const details = validate.text(payload.details, 'Detail', { min: 0, max: 600, required: false });
  const target =
    targetType === 'item'
      ? await one('SELECT id FROM items WHERE id = $1', [targetId])
      : await one('SELECT id FROM users WHERE id = $1', [targetId]);
  if (!target) throw AppError.notFound('Target laporan tidak ditemukan.');
  const id = newId('rep');
  await query(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, status, created_at, resolved_at)
     VALUES ($1,$2,$3,$4,$5,$6,'open',$7,NULL)`,
    [id, actor.id, targetType, targetId, reason, details, nowISO()],
  );
  await recordAudit({
    actorId: actor.id,
    action: 'report.create',
    entityType: 'report',
    entityId: id,
    description: `${actor.name} melaporkan ${targetType} ${targetId}`,
  });
  const admins = await query(`SELECT id FROM users WHERE role = 'admin' AND status = 'active'`);
  for (const admin of admins) {
    await notify({
      userId: admin.id,
      type: 'report',
      title: 'Laporan baru dari warga',
      body: reason,
      link: '#/admin?panel=reports',
    });
  }
  return { id };
}

export async function listBlocksAdmin() {
  return query(
    `SELECT b.*,
       (SELECT COUNT(*)::int FROM users u WHERE u.block_id = b.id AND u.status = 'active') AS member_count,
       (SELECT COUNT(*)::int FROM items i WHERE i.block_id = b.id AND i.moderation_status <> 'deleted') AS item_count
     FROM blocks b ORDER BY b.name`,
  );
}

export async function createBlock(actor, payload) {
  const name = validate.text(payload.name, 'Nama blok', { min: 3, max: 60 });
  const rt = validate.text(payload.rt, 'RT', { min: 1, max: 5, required: false });
  const rw = validate.text(payload.rw, 'RW', { min: 1, max: 5, required: false });
  const description = validate.text(payload.description, 'Deskripsi', {
    min: 0,
    max: 200,
    required: false,
  });
  const id = newId('blk');
  await query(
    `INSERT INTO blocks (id, name, rt, rw, community, description, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, name, rt, rw, 'Perumahan Sukamaju', description, nowISO()],
  );
  await recordAudit({
    actorId: actor.id,
    action: 'block.create',
    entityType: 'block',
    entityId: id,
    description: `${actor.name} menambahkan blok "${name}"`,
  });
  await pushAction({
    actorId: actor.id,
    type: 'block.create',
    description: `Menambahkan blok "${name}"`,
    payload: { blockId: id },
  });
  return one('SELECT * FROM blocks WHERE id = $1', [id]);
}

export async function updateBlock(actor, id, payload) {
  const block = await one('SELECT * FROM blocks WHERE id = $1', [id]);
  if (!block) throw AppError.notFound('Blok tidak ditemukan.');
  const name = payload.name !== undefined
    ? validate.text(payload.name, 'Nama blok', { min: 3, max: 60 })
    : block.name;
  const description = payload.description !== undefined
    ? validate.text(payload.description, 'Deskripsi', { min: 0, max: 200, required: false })
    : block.description;
  await query('UPDATE blocks SET name = $1, description = $2 WHERE id = $3', [name, description, id]);
  await recordAudit({
    actorId: actor.id,
    action: 'block.update',
    entityType: 'block',
    entityId: id,
    description: `${actor.name} mengubah blok "${block.name}"`,
    metadata: { before: block, after: { name, description } },
  });
  return one('SELECT * FROM blocks WHERE id = $1', [id]);
}

export async function deleteBlock(actor, id) {
  const block = await one('SELECT * FROM blocks WHERE id = $1', [id]);
  if (!block) throw AppError.notFound('Blok tidak ditemukan.');
  const users = await one('SELECT id FROM users WHERE block_id = $1 LIMIT 1', [id]);
  const items = await one('SELECT id FROM items WHERE block_id = $1 LIMIT 1', [id]);
  const edges = await one(
    'SELECT id FROM block_edges WHERE from_block = $1 OR to_block = $1 LIMIT 1',
    [id],
  );
  if (users || items || edges) {
    throw AppError.conflict('Blok masih dipakai pengguna, barang, atau jalur kedekatan.');
  }
  await query('DELETE FROM blocks WHERE id = $1', [id]);
  await recordAudit({
    actorId: actor.id,
    action: 'block.delete',
    entityType: 'block',
    entityId: id,
    description: `${actor.name} menghapus blok "${block.name}"`,
  });
  return { id };
}

export async function listBlockEdges() {
  return query(
    `SELECT e.*, fb.name AS from_name, tb.name AS to_name
     FROM block_edges e
     JOIN blocks fb ON fb.id = e.from_block
     JOIN blocks tb ON tb.id = e.to_block
     ORDER BY e.from_block, e.to_block`,
  );
}

export async function createBlockEdge(actor, payload) {
  const from = validate.text(payload.from_block, 'Blok asal', { min: 2, max: 40 });
  const to = validate.text(payload.to_block, 'Blok tujuan', { min: 2, max: 40 });
  if (from === to) throw AppError.validation('Blok asal dan tujuan tidak boleh sama.');
  const meters = validate.integer(payload.meters, 'Jarak', { min: 10, max: 10_000 });
  const exists = await one('SELECT id FROM block_edges WHERE from_block = $1 AND to_block = $2', [from, to]);
  if (exists) throw AppError.conflict('Jalur kedekatan ini sudah ada.');
  const id = newId('edg');
  await query(
    `INSERT INTO block_edges (id, from_block, to_block, meters) VALUES ($1,$2,$3,$4)`,
    [id, from, to, meters],
  );
  await recordAudit({
    actorId: actor.id,
    action: 'edge.create',
    entityType: 'block_edge',
    entityId: id,
    description: `${actor.name} menambahkan jalur ${from}–${to} (${meters} m)`,
  });
  return one('SELECT * FROM block_edges WHERE id = $1', [id]);
}

export async function deleteBlockEdge(actor, id) {
  const edge = await one('SELECT * FROM block_edges WHERE id = $1', [id]);
  if (!edge) throw AppError.notFound('Jalur tidak ditemukan.');
  await query('DELETE FROM block_edges WHERE id = $1', [id]);
  await recordAudit({
    actorId: actor.id,
    action: 'edge.delete',
    entityType: 'block_edge',
    entityId: id,
    description: `${actor.name} menghapus jalur ${edge.from_block}–${edge.to_block}`,
  });
  return { id };
}

export async function getSettings() {
  const rows = await query('SELECT key, value FROM settings');
  const settings = {};
  for (const row of rows) settings[row.key] = row.value;
  return settings;
}

export async function updateSettings(actor, payload = {}) {
  const current = await getSettings();
  const next = { ...current };
  if (payload.community_name !== undefined) {
    next.community_name = validate.text(payload.community_name, 'Nama komunitas', { min: 3, max: 80 });
  }
  if (payload.city !== undefined) {
    next.city = validate.text(payload.city, 'Kota', { min: 2, max: 60 });
  }
  if (payload.address !== undefined) {
    next.address = validate.text(payload.address, 'Alamat', { min: 3, max: 160 });
  }
  if (payload.default_max_days !== undefined) {
    next.default_max_days = validate.integer(payload.default_max_days, 'Durasi default', { min: 1, max: 30 });
  }
  if (payload.late_return_notice_days !== undefined) {
    next.late_return_notice_days = validate.integer(payload.late_return_notice_days, 'Pengingat', { min: 0, max: 14 });
  }
  if (payload.allow_queue !== undefined) next.allow_queue = Boolean(payload.allow_queue);
  if (payload.require_admin_verification !== undefined) {
    next.require_admin_verification = Boolean(payload.require_admin_verification);
  }
  if (payload.contact_policy !== undefined) {
    next.contact_policy = validate.oneOf(payload.contact_policy, 'Kebijakan kontak', [
      'on_approval',
      'always',
      'never',
    ]);
  }
  next.updated_at = nowISO();

  for (const [key, value] of Object.entries(next)) {
    await query(
      `INSERT INTO settings (key, value) VALUES ($1,$2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(value)],
    );
  }
  await recordAudit({
    actorId: actor.id,
    action: 'settings.update',
    entityType: 'settings',
    entityId: 'community',
    description: `${actor.name} memperbarui pengaturan komunitas`,
    metadata: { before: current, after: next },
  });
  return next;
}

export async function getLateMonitoring() {
  const today = todayISO();
  const [active, returned] = await Promise.all([
    query(
      `SELECT l.*, i.name AS item_name, ou.name AS owner_name, bu.name AS borrower_name,
              bu.phone AS borrower_phone
       FROM loans l JOIN items i ON i.id = l.item_id
       JOIN users ou ON ou.id = l.owner_id JOIN users bu ON bu.id = l.borrower_id
       WHERE l.status = 'active' AND l.end_date < $1 ORDER BY l.end_date ASC`,
      [today],
    ),
    query(
      `SELECT l.*, i.name AS item_name, bu.name AS borrower_name
       FROM loans l JOIN items i ON i.id = l.item_id JOIN users bu ON bu.id = l.borrower_id
       WHERE l.status = 'returned' AND l.late_days > 0 ORDER BY l.returned_at DESC LIMIT 20`,
    ),
  ]);
  return { active, returned };
}
