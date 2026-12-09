import crypto from 'node:crypto';
import { one, query, transaction } from '../db/index.js';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import { nowISO } from '../utils/dates.js';
import { notify } from './notifications.js';

const CHECKOUT_LIFETIME_MS = 24 * 60 * 60 * 1000;

function apiRoot() {
  return config.midtrans.environment === 'sandbox'
    ? 'https://app.sandbox.midtrans.com'
    : 'https://app.midtrans.com';
}

function coreApiRoot() {
  return config.midtrans.environment === 'sandbox'
    ? 'https://api.sandbox.midtrans.com'
    : 'https://api.midtrans.com';
}

function authorization() {
  if (!config.midtrans.serverKey) {
    throw new AppError(503, 'MIDTRANS_NOT_CONFIGURED', 'Pembayaran online belum dikonfigurasi.');
  }
  return `Basic ${Buffer.from(`${config.midtrans.serverKey}:`).toString('base64')}`;
}

function safeRedirectBase(req) {
  const configured = config.midtrans.appBaseUrl;
  if (!configured && config.isProduction) {
    throw new AppError(500, 'APP_BASE_URL_REQUIRED', 'Atur APP_BASE_URL sebelum menerima pembayaran produksi.');
  }
  const raw = configured || `${req.protocol}://${req.get('host')}`;
  let url;
  try { url = new URL(raw); } catch { throw new AppError(500, 'INVALID_APP_URL', 'APP_BASE_URL tidak valid.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new AppError(500, 'INVALID_APP_URL', 'APP_BASE_URL harus berupa URL HTTP(S) yang valid.');
  }
  return url.origin;
}

function asPayment(row) {
  if (!row) return null;
  return {
    id: row.id,
    request_id: row.request_id,
    order_id: row.order_id,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status,
    redirect_url: row.redirect_url,
    created_at: row.created_at,
    updated_at: row.updated_at,
    paid_at: row.paid_at,
  };
}

async function latestPayment(requestId) {
  return one(
    `SELECT * FROM payment_transactions WHERE request_id = $1
     ORDER BY created_at DESC LIMIT 1`,
    [requestId],
  );
}

function midtransStatus(payload) {
  const status = String(payload?.transaction_status || '').toLowerCase();
  const fraud = String(payload?.fraud_status || '').toLowerCase();
  if (status === 'capture' && fraud === 'challenge') return 'challenge';
  if (status === 'authorize') return 'challenge';
  return ['pending', 'settlement', 'capture', 'deny', 'cancel', 'expire', 'refund', 'partial_refund', 'chargeback'].includes(status)
    ? status
    : 'failure';
}

function isPaid(status, fraudStatus = '') {
  return status === 'settlement' || (status === 'capture' && fraudStatus.toLowerCase() === 'accept');
}

async function saveProviderStatus(payment, payload) {
  const reportedStatus = midtransStatus(payload);
  const successful = String(payload?.status_code || '') === '200'
    && isPaid(reportedStatus, String(payload?.fraud_status || ''));
  const next = ['settlement', 'capture'].includes(reportedStatus) && !successful
    ? 'challenge'
    : reportedStatus;
  const amount = Math.round(Number(payload?.gross_amount));
  if (Number.isFinite(amount) && amount !== Number(payment.amount)) {
    throw AppError.conflict('Nominal pembayaran Midtrans tidak cocok dengan pesanan.');
  }
  const current = await one('SELECT * FROM payment_transactions WHERE id = $1', [payment.id]);
  if (!current) return null;
  const paidAt = isPaid(next, String(payload?.fraud_status || ''))
    ? current.paid_at || nowISO()
    : current.paid_at;
  const terminalCurrent = ['settlement', 'capture', 'refund', 'partial_refund', 'chargeback'].includes(current.status);
  const terminalIncoming = ['settlement', 'capture', 'refund', 'partial_refund', 'chargeback'].includes(next);
  const status = terminalCurrent && !terminalIncoming ? current.status : next;
  const rows = await query(
    `UPDATE payment_transactions
     SET status = $1,
         provider_transaction_id = COALESCE($2, provider_transaction_id),
         payment_type = COALESCE($3, payment_type),
         provider_status_code = COALESCE($4, provider_status_code),
         paid_at = $5,
         updated_at = $6
     WHERE id = $7 RETURNING *`,
    [
      status,
      payload?.transaction_id || null,
      payload?.payment_type || null,
      payload?.status_code || null,
      paidAt,
      nowISO(),
      payment.id,
    ],
  );
  const updated = rows[0] || null;
  if (updated && isPaid(updated.status)) {
    const ready = await query(
      `UPDATE borrow_requests SET handover_status = 'ready_for_pickup', handover_ready_at = $1
       WHERE id = $2 AND handover_status <> 'ready_for_pickup'
       RETURNING id, item_id, borrower_id, owner_id`,
      [updated.paid_at || nowISO(), updated.request_id],
    );
    if (ready[0]) {
      const item = await one('SELECT name FROM items WHERE id = $1', [ready[0].item_id]);
      const body = `Pembayaran diterima. ${item?.name || 'Barang'} siap diambil; alamat dan Google Maps tersedia di halaman pesanan.`;
      await Promise.all([
        notify({ userId: ready[0].borrower_id, type: 'approval', title: 'Pembayaran berhasil · siap diambil', body, link: '#/permintaan-saya' }),
        notify({ userId: ready[0].owner_id, type: 'approval', title: 'Pesanan siap diserahterimakan', body: `${item?.name || 'Barang'} siap diambil oleh penyewa.`, link: '#/dashboard?panel=pinjaman' }),
      ]);
    }
  }
  return updated;
}

async function createSnapCheckout({ payment, itemName, borrower, finishUrl }) {
  const body = {
    transaction_details: {
      order_id: payment.order_id,
      gross_amount: Number(payment.amount),
    },
    item_details: [{
      id: `fee-${payment.request_id}`,
      price: Number(payment.amount),
      quantity: 1,
      name: `Biaya pemeliharaan ${itemName}`.slice(0, 50),
    }],
    customer_details: {
      first_name: String(borrower.name || 'Peminjam').slice(0, 50),
      email: borrower.email,
      ...(borrower.phone ? { phone: borrower.phone } : {}),
    },
    callbacks: { finish: finishUrl },
  };
  const response = await fetch(`${apiRoot()}/snap/v1/transactions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authorization(),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.redirect_url) {
    throw new AppError(502, 'MIDTRANS_CHECKOUT_FAILED', 'Midtrans belum dapat membuat halaman pembayaran. Coba lagi sebentar.');
  }
  return result;
}

export async function startRequestPayment(actor, requestId, req) {
  const reservation = await transaction(async (tx) => {
    const request = await tx.one(
      `SELECT r.id, r.status, r.borrower_id, r.item_id, r.loan_id,
              i.name AS item_name, i.fee, bu.name AS borrower_name,
              bu.email AS borrower_email, bu.phone AS borrower_phone
       FROM borrow_requests r
       JOIN items i ON i.id = r.item_id
       JOIN users bu ON bu.id = r.borrower_id
       WHERE r.id = $1 FOR UPDATE OF r`,
      [requestId],
    );
    if (!request) throw AppError.notFound('Pesanan tidak ditemukan.');
    if (request.borrower_id !== actor.id) throw AppError.forbidden('Pembayaran ini bukan milik akunmu.');
    if (request.status !== 'approved' || !request.loan_id) {
      throw AppError.conflict('Pembayaran tersedia setelah pemilik menyetujui permintaan dan barang siap diserahterimakan.');
    }
    const fee = Number(request.fee || 0);
    if (fee <= 0) throw AppError.conflict('Pesanan ini tidak memiliki biaya online. Atur deposit langsung dengan pemilik.');

    const cutoff = new Date(Date.now() - CHECKOUT_LIFETIME_MS).toISOString();
    await tx.query(
      `UPDATE payment_transactions SET status = 'expire', updated_at = $1
       WHERE request_id = $2 AND status IN ('created','pending') AND created_at < $3`,
      [nowISO(), requestId, cutoff],
    );
    const existing = await tx.one(
      `SELECT * FROM payment_transactions WHERE request_id = $1
       AND status IN ('created','pending') ORDER BY created_at DESC LIMIT 1`,
      [requestId],
    );
    if (existing) return { existing, request };

    const createdAt = nowISO();
    const payment = {
      id: newId('pay'),
      request_id: requestId,
      order_id: `PP-${requestId}-${Date.now()}`,
      amount: fee,
      currency: 'IDR',
      status: 'created',
      created_at: createdAt,
    };
    await tx.query(
      `INSERT INTO payment_transactions
       (id, request_id, order_id, provider, amount, currency, status, created_at, updated_at)
       VALUES ($1,$2,$3,'midtrans',$4,'IDR','created',$5,$5)`,
      [payment.id, payment.request_id, payment.order_id, payment.amount, createdAt],
    );
    return { payment, request };
  });

  if (reservation.existing) {
    if (reservation.existing.redirect_url) {
      return { payment: asPayment(reservation.existing), redirect_url: reservation.existing.redirect_url };
    }
    throw AppError.conflict('Halaman pembayaran sedang disiapkan. Coba lagi dalam beberapa detik.');
  }

  const { payment, request } = reservation;
  const baseUrl = safeRedirectBase(req);
  const finishUrl = `${baseUrl}/#/permintaan-saya?midtrans_order_id=${encodeURIComponent(payment.order_id)}`;
  try {
    const snap = await createSnapCheckout({
      payment,
      itemName: request.item_name,
      borrower: { name: request.borrower_name, email: request.borrower_email, phone: request.borrower_phone },
      finishUrl,
    });
    const updated = await one(
      `UPDATE payment_transactions
       SET status = 'pending', snap_token = $1, redirect_url = $2, updated_at = $3
       WHERE id = $4 RETURNING *`,
      [snap.token || null, snap.redirect_url, nowISO(), payment.id],
    );
    return { payment: asPayment(updated), redirect_url: snap.redirect_url };
  } catch (error) {
    await query(
      `UPDATE payment_transactions SET status = 'failure', updated_at = $1 WHERE id = $2`,
      [nowISO(), payment.id],
    );
    if (error instanceof AppError) throw error;
    throw new AppError(502, 'MIDTRANS_UNAVAILABLE', 'Tidak dapat menghubungi Midtrans. Coba lagi sebentar.');
  }
}

async function refreshFromMidtrans(payment) {
  if (!config.midtrans.serverKey || !['created', 'pending'].includes(payment.status)) return payment;
  const response = await fetch(`${coreApiRoot()}/v2/${encodeURIComponent(payment.order_id)}/status`, {
    headers: { Accept: 'application/json', Authorization: authorization() },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return payment;
  if (!response.ok) return payment;
  const result = await response.json().catch(() => null);
  if (!result) return payment;
  return (await saveProviderStatus(payment, result)) || payment;
}

export async function getRequestPayment(actor, requestId) {
  const request = await one(
    `SELECT id, borrower_id, status, item_id FROM borrow_requests WHERE id = $1`,
    [requestId],
  );
  if (!request) throw AppError.notFound('Pesanan tidak ditemukan.');
  if (request.borrower_id !== actor.id) throw AppError.forbidden('Pembayaran ini bukan milik akunmu.');
  const payment = await latestPayment(requestId);
  if (!payment) return { payment: null };
  const refreshed = await refreshFromMidtrans(payment);
  return { payment: asPayment(refreshed) };
}

export async function refreshPaymentByOrder(actor, orderId) {
  const payment = await one(
    `SELECT p.*, r.borrower_id FROM payment_transactions p
     JOIN borrow_requests r ON r.id = p.request_id WHERE p.order_id = $1`,
    [orderId],
  );
  if (!payment) throw AppError.notFound('Transaksi pembayaran tidak ditemukan.');
  if (payment.borrower_id !== actor.id) throw AppError.forbidden('Transaksi pembayaran ini bukan milik akunmu.');
  return { payment: asPayment(await refreshFromMidtrans(payment)) };
}

export async function handleMidtransNotification(payload) {
  if (!config.midtrans.serverKey) {
    throw new AppError(503, 'MIDTRANS_NOT_CONFIGURED', 'Notifikasi Midtrans belum dikonfigurasi.');
  }
  const supplied = String(payload?.signature_key || '').toLowerCase();
  const orderId = String(payload?.order_id || '');
  const statusCode = String(payload?.status_code || '');
  const grossAmount = String(payload?.gross_amount || '');
  if (!orderId || !statusCode || !grossAmount || !supplied) {
    throw AppError.badRequest('Notifikasi pembayaran tidak lengkap.');
  }
  const expected = crypto.createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${config.midtrans.serverKey}`)
    .digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  const suppliedBuffer = Buffer.from(supplied, 'hex');
  if (expectedBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    throw AppError.forbidden('Tanda tangan notifikasi Midtrans tidak valid.');
  }
  const payment = await one('SELECT * FROM payment_transactions WHERE order_id = $1', [orderId]);
  if (!payment) return { ok: true, ignored: true };
  if (Math.round(Number(grossAmount)) !== Number(payment.amount)) {
    throw AppError.conflict('Nominal notifikasi tidak cocok dengan transaksi.');
  }
  await saveProviderStatus(payment, payload);
  return { ok: true };
}
