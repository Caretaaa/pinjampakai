import { query } from '../db/index.js';
import { newId } from '../utils/ids.js';
import { nowISO } from '../utils/dates.js';

async function run(sql, params, tx) {
  if (tx) return tx.query(sql, params);
  return query(sql, params);
}

export async function notify(
  { userId, type = 'info', title, body = '', link = null },
  tx = null,
) {
  // Notifikasi untuk diri sendiri tetap disimpan agar riwayat aktivitas lengkap,
  // namun service pemanggil menghindari duplikasi.
  await run(
    `INSERT INTO notifications (id, user_id, type, title, body, link, is_read, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [newId('ntf'), userId, type, title, body, link, false, nowISO()],
    tx,
  );
}

export async function listNotifications(userId, { limit = 30 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  return query(
    `SELECT * FROM notifications WHERE user_id = $1
     ORDER BY is_read ASC, created_at DESC LIMIT $2`,
    [userId, safeLimit],
  );
}

export async function unreadCount(userId) {
  const rows = await query(
    `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
    [userId],
  );
  return Number(rows[0]?.count || 0);
}

export async function markRead(userId, notificationId) {
  const rows = await query(
    `UPDATE notifications SET is_read = TRUE
     WHERE id = $1 AND user_id = $2 RETURNING id`,
    [notificationId, userId],
  );
  return rows[0] || null;
}

export async function markAllRead(userId) {
  await query(`UPDATE notifications SET is_read = TRUE WHERE user_id = $1`, [userId]);
  return true;
}
