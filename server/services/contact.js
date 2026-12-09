import { one, query } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import { nowISO } from '../utils/dates.js';
import * as validate from '../utils/validate.js';
import { notify } from './notifications.js';
import { recordAudit } from './audit.js';

/**
 * Kontak pemilik tidak pernah dikirim ke publik. Warga harus mengirim
 * permintaan kontak; nomor telepon hanya terbuka setelah pemilik menyetujui.
 */
export async function requestContact(actor, itemId, payload = {}) {
  const item = await one(
    `SELECT i.id, i.name, i.owner_id, u.name AS owner_name FROM items i
     JOIN users u ON u.id = i.owner_id WHERE i.id = $1`,
    [itemId],
  );
  if (!item) throw AppError.notFound('Barang tidak ditemukan.');
  if (item.owner_id === actor.id) {
    throw AppError.validation('Ini barang milikmu sendiri.');
  }
  const message = validate.text(payload.message, 'Pesan', { min: 5, max: 500 });
  const existing = await one(
    `SELECT id, status FROM contact_requests
     WHERE item_id = $1 AND from_user = $2 AND status IN ('pending','accepted') LIMIT 1`,
    [itemId, actor.id],
  );
  if (existing) {
    if (existing.status === 'accepted') {
      throw AppError.conflict('Kontak sudah disetujui. Cek halaman pesan kontak.');
    }
    throw AppError.conflict('Permintaan kontak masih menunggu jawaban pemilik.');
  }

  const id = newId('con');
  await query(
    `INSERT INTO contact_requests (id, item_id, from_user, to_user, message, status, created_at, decided_at)
     VALUES ($1,$2,$3,$4,$5,'pending',$6,NULL)`,
    [id, itemId, actor.id, item.owner_id, message, nowISO()],
  );
  await notify({
    userId: item.owner_id,
    type: 'contact',
    title: `Permintaan kontak: ${item.name}`,
    body: `${actor.name}: ${message}`,
    link: '#/dashboard?panel=masuk',
  });
  await recordAudit({
    actorId: actor.id,
    action: 'contact.request',
    entityType: 'contact',
    entityId: id,
    description: `${actor.name} meminta kontak pemilik "${item.name}"`,
  });
  return { id, status: 'pending' };
}

export async function listContacts(userId) {
  const rows = await query(
    `SELECT c.*, i.name AS item_name, i.photos AS item_photos,
            fu.name AS from_name, fu.phone AS from_phone, fu.block_id AS from_block_id,
            tu.name AS to_name, tu.phone AS to_phone,
            fb.name AS from_block, tb.name AS to_block
     FROM contact_requests c
     JOIN items i ON i.id = c.item_id
     JOIN users fu ON fu.id = c.from_user
     JOIN users tu ON tu.id = c.to_user
     LEFT JOIN blocks fb ON fb.id = fu.block_id
     LEFT JOIN blocks tb ON tb.id = tu.block_id
     WHERE c.from_user = $1 OR c.to_user = $1
     ORDER BY c.created_at DESC`,
    [userId],
  );
  return rows.map((row) => {
    const incoming = row.to_user === userId;
    const accepted = row.status === 'accepted';
    return {
      id: row.id,
      direction: incoming ? 'incoming' : 'outgoing',
      status: row.status,
      message: row.message,
      created_at: row.created_at,
      decided_at: row.decided_at,
      item: {
        id: row.item_id,
        name: row.item_name,
        photos: typeof row.item_photos === 'string' ? JSON.parse(row.item_photos) : row.item_photos,
      },
      counterpart: {
        name: incoming ? row.from_name : row.to_name,
        block_name: incoming ? row.from_block : row.to_block,
      },
      // Nomor hanya terlihat oleh kedua pihak setelah disetujui.
      shared_phone: accepted
        ? incoming
          ? row.from_phone
          : row.to_phone
        : null,
    };
  });
}

export async function respondContact(actor, contactId, status) {
  validate.oneOf(status, 'Status', ['accepted', 'declined']);
  const contact = await one('SELECT * FROM contact_requests WHERE id = $1', [contactId]);
  if (!contact) throw AppError.notFound('Permintaan kontak tidak ditemukan.');
  if (contact.to_user !== actor.id) {
    throw AppError.forbidden('Hanya pemilik barang yang dapat menjawab permintaan ini.');
  }
  if (contact.status !== 'pending') {
    throw AppError.conflict('Permintaan kontak ini sudah dijawab.');
  }
  const owner = await one('SELECT name, phone FROM users WHERE id = $1', [actor.id]);
  const checkoutRequest = status === 'accepted'
    ? await one(
        `SELECT r.id FROM borrow_requests r
         JOIN items i ON i.id = r.item_id
         WHERE r.item_id = $1 AND r.borrower_id = $2 AND r.owner_id = $3
           AND r.status = 'approved' AND i.fee > 0
           AND NOT EXISTS (
             SELECT 1 FROM payment_transactions p
             WHERE p.request_id = r.id AND p.status IN ('settlement','capture')
           )
         ORDER BY r.decided_at DESC NULLS LAST, r.requested_at DESC LIMIT 1`,
        [contact.item_id, contact.from_user, actor.id],
      )
    : null;
  await query(
    `UPDATE contact_requests SET status = $1, decided_at = $2 WHERE id = $3`,
    [status, nowISO(), contactId],
  );
  await notify({
    userId: contact.from_user,
    type: 'contact',
    title: status === 'accepted' ? 'Kontak pemilik disetujui' : 'Permintaan kontak ditolak',
    body:
      status === 'accepted'
        ? `Kamu sekarang dapat menghubungi ${owner.name}: ${owner.phone || 'nomor belum diisi'}.${checkoutRequest ? ' Buka notifikasi ini untuk lanjut ke pembayaran Midtrans.' : ''}`
        : 'Pemilik belum dapat membagikan kontaknya saat ini.',
    link: checkoutRequest
      ? `#/permintaan-saya?pay_request_id=${encodeURIComponent(checkoutRequest.id)}`
      : '#/permintaan-saya',
  });
  await recordAudit({
    actorId: actor.id,
    action: `contact.${status}`,
    entityType: 'contact',
    entityId: contactId,
    description: `${actor.name} menandai permintaan kontak sebagai ${status}`,
  });
  return { id: contactId, status, phone: status === 'accepted' ? owner.phone : null };
}
