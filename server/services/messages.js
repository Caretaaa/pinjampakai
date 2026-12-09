import { one, query, transaction } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import { nowISO } from '../utils/dates.js';
import * as validate from '../utils/validate.js';
import { notify } from './notifications.js';
import { toWhatsAppUrl } from '../utils/whatsapp.js';

async function getEligibleRequest(actor, requestId, tx = null) {
  const getOne = tx ? tx.one.bind(tx) : one;
  const request = await getOne(
    `SELECT r.*, i.name AS item_name, i.fee AS item_fee,
            i.whatsapp_enabled AS item_whatsapp_enabled,
            bu.name AS borrower_name, ou.name AS owner_name,
            ou.phone AS owner_phone,
            (SELECT p.status FROM payment_transactions p
             WHERE p.request_id = r.id ORDER BY p.created_at DESC LIMIT 1) AS payment_status
     FROM borrow_requests r
     JOIN items i ON i.id = r.item_id
     JOIN users bu ON bu.id = r.borrower_id
     JOIN users ou ON ou.id = r.owner_id
     WHERE r.id = $1`,
    [requestId],
  );
  if (!request) throw AppError.notFound('Pesanan tidak ditemukan.');
  if (request.borrower_id !== actor.id && request.owner_id !== actor.id) {
    throw AppError.forbidden('Percakapan ini hanya untuk pemilik dan penyewa pesanan.');
  }
  const paid = Number(request.item_fee || 0) <= 0
    || ['settlement', 'capture'].includes(request.payment_status);
  if (request.status !== 'approved' || request.handover_status !== 'ready_for_pickup' || !paid) {
    throw AppError.conflict('Chat tersedia setelah pesanan disetujui dan pembayaran berhasil.');
  }
  const borrower = request.borrower_id === actor.id;
  return {
    id: request.id,
    item_name: request.item_name,
    partner_name: borrower ? request.owner_name : request.borrower_name,
    is_borrower: borrower,
    whatsapp_url: borrower && request.item_whatsapp_enabled
      ? toWhatsAppUrl(request.owner_phone, `Halo ${request.owner_name}, saya ${request.borrower_name}. Pembayaran sewa ${request.item_name} berhasil. Mari atur waktu pengambilan barang.`)
      : null,
  };
}

export async function listInbox(actor) {
  const rows = await query(
    `SELECT r.id AS request_id, r.borrower_id, r.item_id, i.name AS item_name,
            r.start_date, r.end_date, r.decided_at,
            CASE WHEN r.borrower_id = $1 THEN ou.name ELSE bu.name END AS partner_name,
            CASE WHEN r.borrower_id = $1 THEN ou.avatar_url ELSE bu.avatar_url END AS partner_avatar,
            (SELECT m.body FROM inbox_messages m WHERE m.request_id = r.id
             ORDER BY m.created_at DESC LIMIT 1) AS last_message,
            (SELECT m.created_at FROM inbox_messages m WHERE m.request_id = r.id
             ORDER BY m.created_at DESC LIMIT 1) AS last_message_at,
            (SELECT COUNT(*)::int FROM inbox_messages m
             WHERE m.request_id = r.id AND m.sender_id <> $1 AND m.read_at IS NULL) AS unread_count,
            i.fee AS item_fee, i.whatsapp_enabled AS item_whatsapp_enabled,
            ou.phone AS owner_phone, ou.name AS owner_name,
            bu.name AS borrower_name
     FROM borrow_requests r
     JOIN items i ON i.id = r.item_id
     JOIN users bu ON bu.id = r.borrower_id
     JOIN users ou ON ou.id = r.owner_id
     WHERE (r.borrower_id = $1 OR r.owner_id = $1)
       AND r.status = 'approved' AND r.handover_status = 'ready_for_pickup'
       AND (COALESCE(i.fee, 0) <= 0 OR EXISTS (
         SELECT 1 FROM payment_transactions p
         WHERE p.request_id = r.id AND p.status IN ('settlement','capture')
       ))
     ORDER BY COALESCE((SELECT MAX(m.created_at) FROM inbox_messages m WHERE m.request_id = r.id), r.decided_at) DESC`,
    [actor.id],
  );
  return rows.map((row) => ({
    id: row.request_id,
    item: { id: row.item_id, name: row.item_name },
    start_date: row.start_date,
    end_date: row.end_date,
    partner: { name: row.partner_name, avatar_url: row.partner_avatar || null },
    last_message: row.last_message || 'Pesanan siap. Mulai percakapan untuk mengatur pengambilan.',
    last_message_at: row.last_message_at || row.decided_at,
    unread_count: Number(row.unread_count || 0),
    whatsapp_url: row.borrower_id === actor.id && row.item_whatsapp_enabled
      ? toWhatsAppUrl(row.owner_phone, `Halo ${row.owner_name}, saya ${row.borrower_name}. Pembayaran sewa ${row.item_name} berhasil. Mari atur waktu pengambilan barang.`)
      : null,
  }));
}

export async function getConversation(actor, requestId) {
  const thread = await getEligibleRequest(actor, requestId);
  const readAt = nowISO();
  await query(
    `UPDATE inbox_messages SET read_at = $1
     WHERE request_id = $2 AND sender_id <> $3 AND read_at IS NULL`,
    [readAt, requestId, actor.id],
  );
  const messages = await query(
    `SELECT m.id, m.sender_id, m.body, m.created_at, m.read_at,
            u.name AS sender_name
     FROM inbox_messages m JOIN users u ON u.id = m.sender_id
     WHERE m.request_id = $1 ORDER BY m.created_at ASC LIMIT 300`,
    [requestId],
  );
  return {
    thread,
    messages: messages.map((message) => ({
      ...message,
      mine: message.sender_id === actor.id,
    })),
  };
}

export async function sendMessage(actor, requestId, payload = {}) {
  const body = validate.text(payload.body, 'Pesan', { min: 1, max: 1000 });
  return transaction(async (tx) => {
    const thread = await getEligibleRequest(actor, requestId, tx);
    const createdAt = nowISO();
    const id = newId('msg');
    await tx.query(
      `INSERT INTO inbox_messages (id, request_id, sender_id, body, created_at, read_at)
       VALUES ($1,$2,$3,$4,$5,NULL)`,
      [id, requestId, actor.id, body, createdAt],
    );
    const recipientId = thread.is_borrower
      ? (await tx.one('SELECT owner_id FROM borrow_requests WHERE id = $1', [requestId])).owner_id
      : (await tx.one('SELECT borrower_id FROM borrow_requests WHERE id = $1', [requestId])).borrower_id;
    await notify({
      userId: recipientId,
      type: 'chat',
      title: `Pesan baru · ${thread.item_name}`,
      body: `${actor.name}: ${body.slice(0, 120)}`,
      link: `#/inbox?request_id=${encodeURIComponent(requestId)}`,
    }, tx);
    return { id, body, created_at: createdAt, sender_id: actor.id, sender_name: actor.name, mine: true };
  });
}
