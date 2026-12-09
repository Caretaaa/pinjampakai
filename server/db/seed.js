import bcrypt from 'bcryptjs';
import { addDaysISO, nowISO, todayISO } from '../utils/dates.js';
import { newId } from '../utils/ids.js';
import * as seed from './seed-data.js';

const TABLES = [
  'password_resets',
  'contact_requests',
  'reports',
  'notifications',
  'queue_entries',
  'payment_transactions',
  'loans',
  'borrow_requests',
  'items',
  'actions',
  'audit_logs',
  'users',
  'categories',
  'block_edges',
  'blocks',
  'settings',
];

async function insert(tx, table, row) {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
  await tx.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
    Object.values(row),
  );
}

export async function runSeed(tx, { reset = false } = {}) {
  if (reset) {
    for (const table of TABLES) {
      await tx.query(`DELETE FROM ${table}`);
    }
  }

  const today = todayISO();
  const now = Date.now();
  const atHoursAgo = (hours = 0) =>
    new Date(now - Number(hours) * 3600_000).toISOString();
  const dateOffset = (offset) => addDaysISO(today, offset);
  const passwordHash = await bcrypt.hash('demo1234', 10);

  // 1. Blok komunitas & graph kedekatan (edge berbobot meter, data simulasi).
  for (const block of seed.blocks) {
    await insert(tx, 'blocks', { ...block, created_at: atHoursAgo(2000) });
  }
  for (const edge of seed.blockEdges) {
    await insert(tx, 'block_edges', {
      id: edge.id,
      from_block: edge.from,
      to_block: edge.to,
      meters: edge.meters,
    });
  }

  // 2. Kategori bertingkat (flat rows; tree dibangun di service).
  for (const category of seed.categories) {
    await insert(tx, 'categories', {
      icon: null,
      sort_order: 0,
      ...category,
    });
  }

  // 3. Pengguna: 8 pemilik, 10 peminjam, 1 admin. Password demo: demo1234
  const users = seed.users.map((user, index) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    password_hash: passwordHash,
    role: user.role || 'warga',
    block_id: user.block_id,
    phone: user.phone,
    bio: user.bio || '',
    avatar_url: null,
    rating: user.rating,
    review_count: user.review_count,
    status: 'active',
    created_at: atHoursAgo(3000 - index * 40),
  }));
  for (const user of users) await insert(tx, 'users', user);

  // 4. Barang
  for (const item of seed.items) {
    const owner = seed.users.find((u) => u.id === item.owner);
    const block = seed.blocks.find((row) => row.id === owner.block_id);
    const pickupAddress = `Lokasi demo: ${block.name}, Perumahan Sukamaju`;
    await insert(tx, 'items', {
      id: item.id,
      owner_id: item.owner,
      category_id: item.category,
      name: item.name,
      description: item.description,
      condition: item.condition,
      block_id: owner.block_id,
      pickup_address: pickupAddress,
      maps_url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pickupAddress)}`,
      availability: item.availability,
      max_days: item.maxDays,
      rules: item.rules,
      deposit: item.deposit,
      fee: item.fee,
      photos: JSON.stringify(item.photos || []),
      is_verified: item.verified,
      moderation_status: item.moderation || 'active',
      borrow_count: item.borrowCount,
      view_count: item.viewCount,
      created_at: atHoursAgo(item.daysAgo * 24),
    });
  }

  // 5. Permintaan peminjaman (termasuk antrean & riwayat)
  for (const request of seed.requests) {
    const requestedItem = seed.items.find((item) => item.id === request.item);
    const handoverStatus = request.status !== 'approved'
      ? 'pending'
      : requestedItem?.fee > 0 ? 'awaiting_payment' : 'ready_for_pickup';
    await insert(tx, 'borrow_requests', {
      id: request.id,
      item_id: request.item,
      borrower_id: request.borrower,
      owner_id: request.owner,
      start_date: dateOffset(request.startOffset),
      end_date: dateOffset(request.endOffset),
      status: request.status,
      handover_status: handoverStatus,
      handover_ready_at: handoverStatus === 'ready_for_pickup'
        ? atHoursAgo(Math.abs(request.decidedOffset || 0) * 24)
        : null,
      note: request.note || '',
      rejection_reason: request.rejectionReason || '',
      requested_at: atHoursAgo(Math.abs(request.requestedOffset || 0) * 24),
      decided_at:
        request.decidedOffset != null
          ? atHoursAgo(Math.abs(request.decidedOffset) * 24)
          : null,
      ready_at: request.status === 'ready' ? nowISO() : null,
      loan_id: request.loanId || null,
    });
  }

  // 6. Pinjaman aktif & selesai
  for (const loan of seed.loans) {
    await insert(tx, 'loans', {
      id: loan.id,
      item_id: loan.item,
      owner_id: loan.owner,
      borrower_id: loan.borrower,
      request_id: loan.request,
      start_date: dateOffset(loan.startOffset),
      end_date: dateOffset(loan.endOffset),
      returned_at:
        loan.returnedOffset != null
          ? dateOffset(loan.returnedOffset)
          : null,
      status: loan.status,
      late_days: loan.lateDays,
      created_at: atHoursAgo(Math.abs(loan.startOffset) * 24),
    });
  }

  // 7. Antrean FIFO
  for (const entry of seed.queueEntries) {
    await insert(tx, 'queue_entries', {
      id: entry.id,
      item_id: entry.item,
      request_id: entry.request,
      user_id: entry.user,
      position: entry.position,
      status: entry.status,
      joined_at: atHoursAgo(Math.abs(entry.joinedOffset) * 24 + 2),
    });
  }

  // 8. Notifikasi
  for (const notification of seed.notifications) {
    await insert(tx, 'notifications', {
      id: notification.id,
      user_id: notification.user,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      link: notification.link,
      is_read: Boolean(notification.isRead),
      created_at: atHoursAgo(notification.hoursAgo),
    });
  }

  // 9. Riwayat aktivitas (stack undo) & audit log
  for (const action of seed.actions) {
    await insert(tx, 'actions', {
      id: action.id,
      actor_id: action.actor,
      type: action.type,
      description: action.description,
      payload: JSON.stringify(action.payload || {}),
      undoable: true,
      undone: action.undone,
      created_at: atHoursAgo(action.hoursAgo),
    });
  }
  for (const log of seed.auditLogs) {
    await insert(tx, 'audit_logs', {
      id: log.id,
      actor_id: log.actor,
      action: log.action,
      entity_type: log.entityType,
      entity_id: log.entityId,
      description: log.description,
      metadata: JSON.stringify(log.metadata || {}),
      created_at: atHoursAgo(log.hoursAgo),
    });
  }

  // 10. Kontak, laporan, pengaturan
  for (const contact of seed.contactRequests) {
    await insert(tx, 'contact_requests', {
      id: contact.id,
      item_id: contact.item,
      from_user: contact.from,
      to_user: contact.to,
      message: contact.message,
      status: contact.status,
      created_at: atHoursAgo(contact.hoursAgo),
      decided_at: null,
    });
  }
  for (const report of seed.reports) {
    await insert(tx, 'reports', {
      id: report.id,
      reporter_id: report.reporter,
      target_type: report.targetType,
      target_id: report.targetId,
      reason: report.reason,
      details: report.details,
      status: report.status,
      created_at: atHoursAgo(report.hoursAgo),
      resolved_at:
        report.resolvedHoursAgo != null
          ? atHoursAgo(report.resolvedHoursAgo)
          : null,
    });
  }
  for (const [key, value] of Object.entries(seed.settings)) {
    await insert(tx, 'settings', {
      key,
      value: JSON.stringify(key === 'updated_at' ? nowISO() : value),
    });
  }

  return { users: users.length, items: seed.items.length };
}

export async function ensureCatalogCategories(tx) {
  for (const category of seed.categories) {
    await tx.query(
      `INSERT INTO categories (id, name, slug, parent_id, icon, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
      [category.id, category.name, category.slug, category.parent_id, category.icon || null, category.sort_order || 0],
    );
  }
}

export { newId, todayISO };
