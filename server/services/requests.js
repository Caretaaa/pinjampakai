import { one, query, transaction } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import {
  addDaysISO,
  diffDays,
  nowISO,
  rangesOverlap,
  todayISO,
} from '../utils/dates.js';
import * as validate from '../utils/validate.js';
import { parsePhotos, publicUser } from './mappers.js';
import { notify } from './notifications.js';
import { recordAudit, pushAction } from './audit.js';
import { toWhatsAppUrl } from '../utils/whatsapp.js';

const REQUEST_SELECT = `
  SELECT r.*,
         i.name AS item_name, i.photos AS item_photos, i.deposit AS item_deposit, i.fee AS item_fee,
         i.pickup_address AS item_pickup_address, i.maps_url AS item_maps_url,
         i.whatsapp_enabled AS item_whatsapp_enabled,
         i.max_days AS item_max_days, ib.name AS item_block_name,
         bu.name AS borrower_name, bu.avatar_url AS borrower_avatar,
         bu.rating AS borrower_rating, bu.review_count AS borrower_reviews,
         bb.name AS borrower_block,
         ou.name AS owner_name, ou.avatar_url AS owner_avatar,
         ou.phone AS owner_phone,
         ou.rating AS owner_rating, ou.review_count AS owner_reviews,
         ob.name AS owner_block,
         q.id AS queue_id, q.position AS queue_position, q.status AS queue_status,
         l.id AS loan_ref, l.status AS loan_status, l.end_date AS loan_end_date,
         l.returned_at AS loan_returned_at, l.late_days AS loan_late_days,
         p.id AS payment_ref, p.order_id AS payment_order_id,
         p.amount AS payment_amount, p.status AS payment_status,
         p.paid_at AS payment_paid_at
  FROM borrow_requests r
  JOIN items i ON i.id = r.item_id
  JOIN users bu ON bu.id = r.borrower_id
  JOIN users ou ON ou.id = r.owner_id
  LEFT JOIN blocks ib ON ib.id = i.block_id
  LEFT JOIN blocks bb ON bb.id = bu.block_id
  LEFT JOIN blocks ob ON ob.id = ou.block_id
  LEFT JOIN queue_entries q ON q.request_id = r.id AND q.status IN ('waiting','next','ready')
  LEFT JOIN loans l ON l.id = r.loan_id
  LEFT JOIN payment_transactions p ON p.id = (
    SELECT p2.id FROM payment_transactions p2
    WHERE p2.request_id = r.id ORDER BY p2.created_at DESC LIMIT 1
  )`;

function mapRequest(row, includePickupLocation = false) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    start_date: row.start_date,
    end_date: row.end_date,
    note: row.note || '',
    rejection_reason: row.rejection_reason || '',
    requested_at: row.requested_at,
    decided_at: row.decided_at,
    ready_at: row.ready_at,
    handover_status: row.handover_status,
    pickup_location: includePickupLocation
      && row.status === 'approved'
      && row.handover_status === 'ready_for_pickup'
      && (Number(row.item_fee || 0) <= 0 || ['settlement', 'capture'].includes(row.payment_status))
      && row.item_pickup_address && row.item_maps_url
      ? { address: row.item_pickup_address, maps_url: row.item_maps_url }
      : null,
    item: {
      id: row.item_id,
      name: row.item_name,
      photos: parsePhotos(row.item_photos),
      deposit: Number(row.item_deposit || 0),
      fee: Number(row.item_fee || 0),
      max_days: Number(row.item_max_days || 0),
      pickup_location_configured: Boolean(row.item_pickup_address && row.item_maps_url),
      whatsapp_url: includePickupLocation
        && row.status === 'approved'
        && row.handover_status === 'ready_for_pickup'
        && (Number(row.item_fee || 0) <= 0 || ['settlement', 'capture'].includes(row.payment_status))
        && row.item_whatsapp_enabled
        ? toWhatsAppUrl(row.owner_phone, `Halo ${row.owner_name}, saya ${row.borrower_name}. Pembayaran sewa ${row.item_name} berhasil. Mari atur waktu pengambilan barang.`)
        : null,
      block_name: row.item_block_name || null,
    },
    payment: row.payment_ref
      ? {
          id: row.payment_ref,
          order_id: row.payment_order_id,
          amount: Number(row.payment_amount || 0),
          status: row.payment_status,
          paid_at: row.payment_paid_at,
          paid: ['settlement', 'capture'].includes(row.payment_status),
        }
      : null,
    borrower: publicUser({
      id: row.borrower_id,
      name: row.borrower_name,
      avatar_url: row.borrower_avatar,
      rating: row.borrower_rating,
      review_count: row.borrower_reviews,
      block_name: row.borrower_block,
    }),
    owner: publicUser({
      id: row.owner_id,
      name: row.owner_name,
      avatar_url: row.owner_avatar,
      rating: row.owner_rating,
      review_count: row.owner_reviews,
      block_name: row.owner_block,
    }),
    queue: row.queue_id
      ? {
          id: row.queue_id,
          position: Number(row.queue_position),
          status: row.queue_status,
        }
      : null,
    loan: row.loan_ref
      ? {
          id: row.loan_ref,
          status: row.loan_status,
          end_date: row.loan_end_date,
          returned_at: row.loan_returned_at,
          late_days: Number(row.loan_late_days || 0),
        }
      : null,
    estimated_available:
      row.loan_status === 'active' ? row.loan_end_date : row.queue_status === 'ready' ? todayISO() : null,
  };
}

export async function getRequestById(id, tx = null) {
  const q = tx ? tx.query.bind(tx) : query;
  const rows = await q(`${REQUEST_SELECT} WHERE r.id = $1`, [id]);
  return mapRequest(rows[0]);
}

/**
 * Sinkronisasi antrean FIFO untuk satu barang.
 * - Barang sedang dipinjam: entri terdepan = "next", sisanya "waiting".
 * - Barang tersedia: entri terdepan = "ready" (menunggu konfirmasi pemilik).
 * Posisi dinomori ulang 1..n agar konsisten setelah pembatalan.
 */
export async function syncQueue(tx, itemId) {
  const entries = await tx.query(
    `SELECT * FROM queue_entries
     WHERE item_id = $1 AND status IN ('waiting','next','ready')
     ORDER BY position ASC, joined_at ASC`,
    [itemId],
  );
  if (!entries.length) return [];

  const activeLoan = await tx.one(
    `SELECT id FROM loans WHERE item_id = $1 AND status = 'active' LIMIT 1`,
    [itemId],
  );

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const desiredStatus = !activeLoan
      ? index === 0
        ? 'ready'
        : 'waiting'
      : index === 0
        ? 'next'
        : 'waiting';

    if (entry.position !== index + 1 || entry.status !== desiredStatus) {
      await tx.query(
        `UPDATE queue_entries SET position = $1, status = $2 WHERE id = $3`,
        [index + 1, desiredStatus, entry.id],
      );
    }

    const requestStatus = desiredStatus === 'ready' ? 'ready' : 'queued';
    const request = await tx.one(
      `SELECT id, status, ready_at FROM borrow_requests WHERE id = $1`,
      [entry.request_id],
    );
    if (request && request.status !== requestStatus) {
      await tx.query(
        `UPDATE borrow_requests SET status = $1, ready_at = $2 WHERE id = $3`,
        [
          requestStatus,
          desiredStatus === 'ready' ? nowISO() : request.ready_at,
          entry.request_id,
        ],
      );
      if (desiredStatus === 'ready' && request.status !== 'ready') {
        await notify(
          {
            userId: entry.user_id,
            type: 'queue',
            title: 'Giliranmu sudah tiba',
            body: 'Barang sudah dikembalikan. Pemilik akan mengonfirmasi serah terima berikutnya.',
            link: '#/antrean',
          },
          tx,
        );
      }
    }

    entries[index] = {
      ...entry,
      position: index + 1,
      status: desiredStatus,
    };
  }
  return entries;
}

async function findActiveLoan(tx, itemId) {
  return tx.one(
    `SELECT * FROM loans WHERE item_id = $1 AND status = 'active' LIMIT 1`,
    [itemId],
  );
}

export async function createRequest(borrower, itemId, payload = {}) {
  const startDate = validate.isoDate(payload.start_date, 'Tanggal mulai');
  const endDate = validate.isoDate(payload.end_date, 'Tanggal selesai');
  const note = validate.text(payload.note, 'Catatan', { min: 0, max: 500, required: false });
  if (startDate < todayISO()) {
    throw AppError.validation('Tanggal mulai tidak boleh di masa lalu.', {
      field: 'start_date',
    });
  }
  if (endDate < startDate) {
    throw AppError.validation('Tanggal selesai harus setelah tanggal mulai.', {
      field: 'end_date',
    });
  }

  const requestId = await transaction(async (tx) => {
    const item = await tx.one(
      `SELECT i.*, u.name AS owner_name FROM items i JOIN users u ON u.id = i.owner_id WHERE i.id = $1`,
      [itemId],
    );
    if (!item || item.moderation_status === 'deleted') {
      throw AppError.notFound('Barang tidak ditemukan.');
    }
    if (item.moderation_status !== 'active') {
      throw AppError.conflict('Barang belum diverifikasi admin sehingga belum dapat dipinjam.');
    }
    if (item.owner_id === borrower.id) {
      throw AppError.validation('Kamu tidak dapat meminjam barang milik sendiri.');
    }
    const duration = diffDays(startDate, endDate) + 1;
    if (duration > item.max_days) {
      throw AppError.validation(
        `Durasi maksimal peminjaman barang ini ${item.max_days} hari.`,
        { field: 'end_date', max_days: item.max_days },
      );
    }
    if (item.availability === 'inactive') {
      throw AppError.conflict('Barang sedang tidak aktif.');
    }

    const duplicate = await tx.one(
      `SELECT id FROM borrow_requests
       WHERE item_id = $1 AND borrower_id = $2
         AND status IN ('pending','queued','ready','approved') LIMIT 1`,
      [itemId, borrower.id],
    );
    if (duplicate) {
      throw AppError.conflict('Kamu sudah memiliki permintaan aktif untuk barang ini.');
    }

    const activeLoan = await findActiveLoan(tx, itemId);
    const openQueue = await tx.query(
      `SELECT id FROM queue_entries WHERE item_id = $1 AND status IN ('waiting','next','ready')`,
      [itemId],
    );
    const mustQueue = Boolean(activeLoan) || openQueue.length > 0;

    const id = newId('req');
    const createdAt = nowISO();
    await tx.query(
      `INSERT INTO borrow_requests
        (id, item_id, borrower_id, owner_id, start_date, end_date, status, note,
         rejection_reason, requested_at, decided_at, ready_at, loan_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'', $9, NULL, NULL, NULL)`,
      [
        id,
        itemId,
        borrower.id,
        item.owner_id,
        startDate,
        endDate,
        mustQueue ? 'queued' : 'pending',
        note,
        createdAt,
      ],
    );

    if (mustQueue) {
      const maxRow = await tx.one(
        `SELECT COALESCE(MAX(position), 0)::int AS max FROM queue_entries
         WHERE item_id = $1 AND status IN ('waiting','next','ready')`,
        [itemId],
      );
      await tx.query(
        `INSERT INTO queue_entries (id, item_id, request_id, user_id, position, status, joined_at)
         VALUES ($1,$2,$3,$4,$5,'waiting',$6)`,
        [newId('que'), itemId, id, borrower.id, Number(maxRow?.max || 0) + 1, createdAt],
      );
    }

    await notify(
      {
        userId: item.owner_id,
        type: 'request',
        title: `Permintaan baru: ${item.name}`,
        body: `${borrower.name} mengajukan peminjaman ${duration} hari.`,
        link: '#/dashboard?panel=masuk',
      },
      tx,
    );

    await recordAudit(
      {
        actorId: borrower.id,
        action: mustQueue ? 'request.queue' : 'request.create',
        entityType: 'request',
        entityId: id,
        description: `${borrower.name} mengajukan peminjaman "${item.name}"`,
        metadata: { itemId, startDate, endDate, queued: mustQueue },
      },
      tx,
    );

    if (mustQueue) {
      const synced = await syncQueue(tx, itemId);
      const own = synced.find((entry) => entry.request_id === id);
      await notify(
        {
          userId: borrower.id,
          type: 'queue',
          title: `Masuk antrean: ${item.name}`,
          body: `Posisi antreanmu ${own?.position ?? 1}. Kami kabari saat giliran tiba.`,
          link: '#/antrean',
        },
        tx,
      );
    }
    return id;
  });

  return getRequestById(requestId);
}

export async function approveRequest(actor, requestId) {
  return transaction(async (tx) => {
    const request = await tx.one('SELECT * FROM borrow_requests WHERE id = $1', [requestId]);
    if (!request) throw AppError.notFound('Permintaan tidak ditemukan.');
    if (request.owner_id !== actor.id && actor.role !== 'admin') {
      throw AppError.forbidden('Hanya pemilik barang yang dapat menyetujui permintaan ini.');
    }
    if (request.status === 'ready') {
      throw AppError.conflict('Permintaan ini sudah siap. Gunakan tombol konfirmasi serah terima.');
    }
    if (request.status !== 'pending') {
      throw AppError.conflict('Permintaan ini sudah tidak menunggu persetujuan.');
    }

    const item = await tx.one('SELECT * FROM items WHERE id = $1', [request.item_id]);
    if (!item) throw AppError.notFound('Barang tidak ditemukan.');
    if (!item.pickup_address || !item.maps_url) {
      throw AppError.conflict('Lengkapi alamat dan tautan Google Maps pada barang sebelum menyetujui pesanan.');
    }
    if (item.availability !== 'available') {
      throw AppError.conflict(
        'Barang sedang dipinjam. Konfirmasi pengembalian atau peminjam berikutnya terlebih dahulu.',
      );
    }

    const active = await findActiveLoan(tx, request.item_id);
    if (active) {
      throw AppError.conflict('Barang masih memiliki pinjaman aktif.');
    }
    if (rangesOverlap(active?.start_date, active?.end_date, request.start_date, request.end_date)) {
      throw AppError.conflict('Jadwal bertabrakan dengan pinjaman lain.');
    }
    const openQueue = await tx.one(
      `SELECT id FROM queue_entries WHERE item_id = $1 AND status IN ('waiting','next','ready') LIMIT 1`,
      [request.item_id],
    );
    if (openQueue) {
      throw AppError.conflict('Ada antrean aktif. Selesaikan antrean sesuai urutan FIFO.');
    }

    const loanId = newId('ln');
    const createdAt = nowISO();
    await tx.query(
      `INSERT INTO loans (id, item_id, owner_id, borrower_id, request_id, start_date,
         end_date, returned_at, status, late_days, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,'active',0,$8)`,
      [
        loanId,
        request.item_id,
        request.owner_id,
        request.borrower_id,
        request.id,
        request.start_date,
        request.end_date,
        createdAt,
      ],
    );
    await tx.query(
      `UPDATE items SET availability = 'borrowed', borrow_count = borrow_count + 1 WHERE id = $1`,
      [request.item_id],
    );
    await tx.query(
      `UPDATE borrow_requests SET status = 'approved', decided_at = $1, loan_id = $2,
         handover_status = $3, handover_ready_at = $4 WHERE id = $5`,
      [createdAt, loanId, Number(item.fee) > 0 ? 'awaiting_payment' : 'ready_for_pickup',
        Number(item.fee) > 0 ? null : createdAt, request.id],
    );

    await notify(
      {
        userId: request.borrower_id,
        type: 'approval',
        title: `Peminjaman disetujui: ${item.name}`,
        body: item.fee > 0
          ? 'Permintaanmu disetujui. Halaman pesanan akan membuka pembayaran Midtrans secara otomatis.'
          : 'Permintaan disetujui. Pesanan siap diambil; alamat dan peta tersedia di halaman pesanan.',
        link: item.fee > 0
          ? `#/permintaan-saya?pay_request_id=${encodeURIComponent(request.id)}`
          : '#/permintaan-saya',
      },
      tx,
    );
    await recordAudit(
      {
        actorId: actor.id,
        action: 'request.approve',
        entityType: 'request',
        entityId: request.id,
        description: `${actor.name} menyetujui peminjaman "${item.name}"`,
        metadata: { itemId: item.id, borrowerId: request.borrower_id, loanId },
      },
      tx,
    );
    await pushAction(
      {
        actorId: actor.id,
        type: 'request.approve',
        description: `Menyetujui peminjaman "${item.name}"`,
        payload: { requestId: request.id, loanId },
        undoable: false,
      },
      tx,
    );
    return loanId;
  });
}

export async function rejectRequest(actor, requestId, payload = {}) {
  const reason = validate.text(payload.reason, 'Alasan penolakan', {
    min: 3,
    max: 300,
    required: false,
  });
  return transaction(async (tx) => {
    const request = await tx.one('SELECT * FROM borrow_requests WHERE id = $1', [requestId]);
    if (!request) throw AppError.notFound('Permintaan tidak ditemukan.');
    if (request.owner_id !== actor.id && actor.role !== 'admin') {
      throw AppError.forbidden('Hanya pemilik barang yang dapat menolak permintaan ini.');
    }
    if (!['pending', 'queued', 'ready'].includes(request.status)) {
      throw AppError.conflict('Permintaan ini sudah diproses.');
    }
    const item = await tx.one('SELECT name FROM items WHERE id = $1', [request.item_id]);
    await tx.query(`UPDATE queue_entries SET status = 'cancelled' WHERE request_id = $1`, [request.id]);
    await tx.query(
      `UPDATE borrow_requests SET status = 'rejected', rejection_reason = $1, decided_at = $2 WHERE id = $3`,
      [reason || 'Tidak disebutkan', nowISO(), request.id],
    );
    await syncQueue(tx, request.item_id);
    await notify(
      {
        userId: request.borrower_id,
        type: 'rejection',
        title: `Permintaan ditolak: ${item?.name || 'barang'}`,
        body: reason || 'Pemilik belum dapat menyetujui permintaan ini.',
        link: '#/permintaan-saya',
      },
      tx,
    );
    await recordAudit(
      {
        actorId: actor.id,
        action: 'request.reject',
        entityType: 'request',
        entityId: request.id,
        description: `${actor.name} menolak permintaan "${item?.name || ''}"`,
        metadata: { reason },
      },
      tx,
    );
    return getRequestById(request.id, tx);
  });
}

export async function cancelRequest(actor, requestId) {
  return transaction(async (tx) => {
    const request = await tx.one('SELECT * FROM borrow_requests WHERE id = $1', [requestId]);
    if (!request) throw AppError.notFound('Permintaan tidak ditemukan.');
    if (request.borrower_id !== actor.id && actor.role !== 'admin') {
      throw AppError.forbidden('Hanya pemohon yang dapat membatalkan permintaan ini.');
    }
    if (!['pending', 'queued', 'ready'].includes(request.status)) {
      throw AppError.conflict('Permintaan yang sudah disetujui tidak dapat dibatalkan langsung. Hubungi pemilik.');
    }
    const item = await tx.one('SELECT name FROM items WHERE id = $1', [request.item_id]);
    await tx.query(`UPDATE queue_entries SET status = 'cancelled' WHERE request_id = $1`, [request.id]);
    await tx.query(
      `UPDATE borrow_requests SET status = 'cancelled', decided_at = $1 WHERE id = $2`,
      [nowISO(), request.id],
    );
    await syncQueue(tx, request.item_id);
    await notify(
      {
        userId: request.owner_id,
        type: 'info',
        title: `Permintaan dibatalkan: ${item?.name || 'barang'}`,
        body: `${actor.name} membatalkan permintaannya.`,
        link: '#/dashboard?panel=masuk',
      },
      tx,
    );
    await recordAudit(
      {
        actorId: actor.id,
        action: 'request.cancel',
        entityType: 'request',
        entityId: request.id,
        description: `${actor.name} membatalkan permintaan "${item?.name || ''}"`,
      },
      tx,
    );
    return getRequestById(request.id, tx);
  });
}

export async function returnLoan(actor, loanId) {
  return transaction(async (tx) => {
    const loan = await tx.one('SELECT * FROM loans WHERE id = $1', [loanId]);
    if (!loan) throw AppError.notFound('Pinjaman tidak ditemukan.');
    if (![loan.owner_id, loan.borrower_id].includes(actor.id) && actor.role !== 'admin') {
      throw AppError.forbidden('Hanya pihak peminjaman atau admin yang dapat mengonfirmasi pengembalian.');
    }
    if (loan.status !== 'active') {
      throw AppError.conflict('Pinjaman ini sudah dikembalikan.');
    }
    const item = await tx.one('SELECT id, name FROM items WHERE id = $1', [loan.item_id]);
    const today = todayISO();
    const lateDays = Math.max(0, diffDays(loan.end_date, today));
    const returnedAt = nowISO();

    await tx.query(
      `UPDATE loans SET status = 'returned', returned_at = $1, late_days = $2 WHERE id = $3`,
      [returnedAt, lateDays, loan.id],
    );
    await tx.query(
      `UPDATE items SET availability = 'available' WHERE id = $1`,
      [loan.item_id],
    );
    await tx.query(
      `UPDATE borrow_requests SET status = 'completed', decided_at = COALESCE(decided_at, $1)
       WHERE loan_id = $2`,
      [returnedAt, loan.id],
    );

    const synced = await syncQueue(tx, loan.item_id);
    const ready = synced.find((entry) => entry.status === 'ready');

    await notify(
      {
        userId: loan.owner_id,
        type: 'return',
        title: `Barang dikembalikan: ${item?.name || ''}`,
        body:
          lateDays > 0
            ? `Dikembalikan terlambat ${lateDays} hari.`
            : 'Barang sudah kembali. Terima kasih sudah berbagi.',
        link: '#/dashboard?panel=pinjaman',
      },
      tx,
    );
    await notify(
      {
        userId: loan.borrower_id,
        type: 'return',
        title: `Pengembalian dicatat: ${item?.name || ''}`,
        body: lateDays > 0 ? `Tercatat terlambat ${lateDays} hari.` : 'Terima kasih telah mengembalikan tepat waktu.',
        link: '#/riwayat',
      },
      tx,
    );

    await recordAudit(
      {
        actorId: actor.id,
        action: 'loan.return',
        entityType: 'loan',
        entityId: loan.id,
        description: `${actor.name} mencatat pengembalian "${item?.name || ''}"${lateDays ? ` (terlambat ${lateDays} hari)` : ''}`,
        metadata: { lateDays, readyFor: ready?.request_id || null },
      },
      tx,
    );

    return {
      loan: await tx.one('SELECT * FROM loans WHERE id = $1', [loan.id]),
      queue_promoted: Boolean(ready),
      next_request_id: ready?.request_id || null,
      item_id: loan.item_id,
      late_days: lateDays,
    };
  });
}

/** Pemilik mengonfirmasi serah terima untuk peminjam yang sudah "ready" di antrean. */
export async function confirmNext(actor, requestId) {
  return transaction(async (tx) => {
    const request = await tx.one('SELECT * FROM borrow_requests WHERE id = $1', [requestId]);
    if (!request) throw AppError.notFound('Permintaan tidak ditemukan.');
    if (request.owner_id !== actor.id && actor.role !== 'admin') {
      throw AppError.forbidden('Hanya pemilik barang yang dapat mengonfirmasi serah terima.');
    }
    if (request.status !== 'ready') {
      throw AppError.conflict('Peminjam ini belum siap menerima barang.');
    }
    const item = await tx.one('SELECT * FROM items WHERE id = $1', [request.item_id]);
    if (!item?.pickup_address || !item?.maps_url) {
      throw AppError.conflict('Lengkapi alamat dan tautan Google Maps pada barang sebelum mengonfirmasi antrean.');
    }
    const active = await findActiveLoan(tx, request.item_id);
    if (active) throw AppError.conflict('Barang masih dipinjam.');

    const entry = await tx.one(
      `SELECT * FROM queue_entries WHERE request_id = $1 AND status = 'ready' LIMIT 1`,
      [request.id],
    );
    if (!entry) throw AppError.conflict('Entri antrean tidak ditemukan atau sudah diproses.');

    const loanId = newId('ln');
    const createdAt = nowISO();
    await tx.query(
      `INSERT INTO loans (id, item_id, owner_id, borrower_id, request_id, start_date, end_date,
         returned_at, status, late_days, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,'active',0,$8)`,
      [
        loanId,
        request.item_id,
        request.owner_id,
        request.borrower_id,
        request.id,
        todayISO(),
        addDaysISO(todayISO(), Math.max(1, diffDays(request.start_date, request.end_date) + 1) - 1),
        createdAt,
      ],
    );
    await tx.query(`UPDATE items SET availability = 'borrowed', borrow_count = borrow_count + 1 WHERE id = $1`, [
      request.item_id,
    ]);
    await tx.query(
      `UPDATE borrow_requests SET status = 'approved', decided_at = $1, loan_id = $2, ready_at = NULL,
         handover_status = $3, handover_ready_at = $4 WHERE id = $5`,
      [createdAt, loanId, Number(item.fee) > 0 ? 'awaiting_payment' : 'ready_for_pickup',
        Number(item.fee) > 0 ? null : createdAt, request.id],
    );
    await tx.query(`UPDATE queue_entries SET status = 'converted' WHERE id = $1`, [entry.id]);
    await syncQueue(tx, request.item_id);

    await notify(
      {
        userId: request.borrower_id,
        type: 'approval',
        title: `Siap dipinjam: ${item?.name || ''}`,
        body: Number(item.fee) > 0
          ? 'Giliranmu disetujui. Halaman pesanan akan membuka pembayaran Midtrans secara otomatis.'
          : 'Giliranmu disetujui dan siap diambil. Alamat dan peta tersedia di halaman pesanan.',
        link: Number(item.fee) > 0
          ? `#/permintaan-saya?pay_request_id=${encodeURIComponent(request.id)}`
          : '#/permintaan-saya',
      },
      tx,
    );
    await recordAudit(
      {
        actorId: actor.id,
        action: 'queue.confirm_next',
        entityType: 'request',
        entityId: request.id,
        description: `${actor.name} mengonfirmasi serah terima "${item?.name || ''}" ke antrean berikutnya`,
        metadata: { loanId, queueId: entry.id },
      },
      tx,
    );
    return { loan_id: loanId, request: await getRequestById(request.id, tx) };
  });
}

export async function listMyRequests(userId) {
  return query(
    `${REQUEST_SELECT} WHERE r.borrower_id = $1
     ORDER BY CASE r.status WHEN 'ready' THEN 0 WHEN 'pending' THEN 1 WHEN 'queued' THEN 2
              WHEN 'approved' THEN 3 ELSE 4 END, r.requested_at DESC`,
    [userId],
  ).then((rows) => rows.map((row) => mapRequest(row, true)));
}

export async function listIncomingRequests(userId) {
  return query(
    `${REQUEST_SELECT} WHERE r.owner_id = $1 AND r.status <> 'cancelled'
     ORDER BY CASE r.status WHEN 'ready' THEN 0 WHEN 'pending' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END,
              r.requested_at DESC`,
    [userId],
  ).then((rows) => rows.map(mapRequest));
}

export async function getItemQueue(itemId, viewer) {
  const rows = await query(
    `SELECT q.*, u.name AS user_name, u.avatar_url, u.rating, b.name AS block_name,
            r.start_date, r.end_date, r.status AS request_status
     FROM queue_entries q
     JOIN users u ON u.id = q.user_id
     JOIN borrow_requests r ON r.id = q.request_id
     LEFT JOIN blocks b ON b.id = u.block_id
     WHERE q.item_id = $1 AND q.status IN ('waiting','next','ready')
     ORDER BY q.position`,
    [itemId],
  );
  const item = await one('SELECT id, name, availability, owner_id FROM items WHERE id = $1', [itemId]);
  if (!item) throw AppError.notFound('Barang tidak ditemukan.');
  const active = await one(
    `SELECT end_date FROM loans WHERE item_id = $1 AND status = 'active'`,
    [itemId],
  );
  return {
    item: { id: item.id, name: item.name, availability: item.availability },
    estimated_available: active?.end_date || (item.availability === 'available' ? todayISO() : null),
    can_manage: Boolean(viewer && (viewer.id === item.owner_id || viewer.role === 'admin')),
    entries: rows.map((row) => ({
      id: row.id,
      position: Number(row.position),
      status: row.status,
      user: publicUser({
        id: row.user_id,
        name: row.user_name,
        avatar_url: row.avatar_url,
        rating: row.rating,
        block_name: row.block_name,
      }),
      start_date: row.start_date,
      end_date: row.end_date,
      request_id: row.request_id,
      is_me: Boolean(viewer && viewer.id === row.user_id),
      joined_at: row.joined_at,
    })),
  };
}

export async function getMyQueue(userId) {
  const rows = await query(
    `SELECT q.*, i.name AS item_name, i.photos AS item_photos, i.availability,
            i.max_days, b.name AS block_name, r.start_date, r.end_date
     FROM queue_entries q
     JOIN borrow_requests r ON r.id = q.request_id
     JOIN items i ON i.id = q.item_id
     LEFT JOIN blocks b ON b.id = i.block_id
     WHERE q.user_id = $1 AND q.status IN ('waiting','next','ready')
     ORDER BY CASE q.status WHEN 'ready' THEN 0 WHEN 'next' THEN 1 ELSE 2 END, q.position`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    position: Number(row.position),
    status: row.status,
    joined_at: row.joined_at,
    start_date: row.start_date,
    end_date: row.end_date,
    request_id: row.request_id,
    item: {
      id: row.item_id,
      name: row.item_name,
      photos: parsePhotos(row.item_photos),
      availability: row.availability,
      block_name: row.block_name,
    },
  }));
}

export async function listHistory(userId, filter = 'all') {
  const rows = await query(
    `SELECT l.*, i.name AS item_name, i.photos AS item_photos, i.block_id,
            ob.name AS owner_block, bb.name AS borrower_block,
            r.id AS request_status_id, r.status AS request_status,
            ou.name AS owner_name, bu.name AS borrower_name,
            ou.avatar_url AS owner_avatar, bu.avatar_url AS borrower_avatar
     FROM loans l
     JOIN items i ON i.id = l.item_id
     JOIN users ou ON ou.id = l.owner_id
     JOIN users bu ON bu.id = l.borrower_id
     LEFT JOIN blocks ob ON ob.id = ou.block_id
     LEFT JOIN blocks bb ON bb.id = bu.block_id
     LEFT JOIN borrow_requests r ON r.id = l.request_id
     WHERE (l.borrower_id = $1 OR l.owner_id = $1)
     ORDER BY COALESCE(l.returned_at, l.start_date) DESC`,
    [userId],
  );

  const cancelled = await query(
    `SELECT r.*, i.name AS item_name, i.photos AS item_photos,
            ou.name AS owner_name, bu.name AS borrower_name
     FROM borrow_requests r
     JOIN items i ON i.id = r.item_id
     JOIN users ou ON ou.id = r.owner_id
     JOIN users bu ON bu.id = r.borrower_id
     WHERE r.borrower_id = $1 AND r.status IN ('cancelled','rejected')
     ORDER BY r.requested_at DESC`,
    [userId],
  );

  const today = todayISO();
  let entries = rows.map((row) => {
    const isOverdue = row.status === 'active' && row.end_date < today;
    return {
      id: row.id,
      kind: 'loan',
      item: {
        id: row.item_id,
        name: row.item_name,
        photos: parsePhotos(row.item_photos),
      },
      owner: publicUser({ id: row.owner_id, name: row.owner_name, avatar_url: row.owner_avatar, block_name: row.owner_block }),
      borrower: publicUser({ id: row.borrower_id, name: row.borrower_name, avatar_url: row.borrower_avatar, block_name: row.borrower_block }),
      role: row.borrower_id === userId ? 'borrower' : 'owner',
      start_date: row.start_date,
      end_date: row.end_date,
      returned_at: row.returned_at,
      status: isOverdue ? 'late' : row.status,
      late_days: Number(row.late_days || 0),
      request_id: row.request_id,
      request_status: row.request_status,
    };
  });

  entries = entries.concat(
    cancelled.map((row) => ({
      id: row.id,
      kind: 'request',
      item: {
        id: row.item_id,
        name: row.item_name,
        photos: parsePhotos(row.item_photos),
      },
      owner: publicUser({ id: row.owner_id, name: row.owner_name }),
      borrower: publicUser({ id: row.borrower_id, name: row.borrower_name }),
      role: row.borrower_id === userId ? 'borrower' : 'owner',
      start_date: row.start_date,
      end_date: row.end_date,
      returned_at: null,
      status: row.status,
      late_days: 0,
      request_id: row.id,
      request_status: row.status,
    })),
  );

  const filtered =
    filter === 'all' ? entries : entries.filter((entry) => entry.status === filter);
  return filtered;
}

export async function getLoanDetail(loanId, viewer) {
  const row = await one(
    `SELECT l.*, i.name AS item_name, ou.name AS owner_name, bu.name AS borrower_name
     FROM loans l JOIN items i ON i.id = l.item_id
     JOIN users ou ON ou.id = l.owner_id JOIN users bu ON bu.id = l.borrower_id
     WHERE l.id = $1`,
    [loanId],
  );
  if (!row) throw AppError.notFound('Pinjaman tidak ditemukan.');
  if (![row.owner_id, row.borrower_id].includes(viewer.id) && viewer.role !== 'admin') {
    throw AppError.forbidden('Kamu tidak memiliki akses ke transaksi ini.');
  }
  return {
    ...row,
    is_overdue: row.status === 'active' && row.end_date < todayISO(),
  };
}

export { rangesOverlap };
