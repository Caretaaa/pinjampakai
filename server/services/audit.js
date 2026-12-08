import { query } from '../db/index.js';
import { newId } from '../utils/ids.js';
import { nowISO } from '../utils/dates.js';

async function run(sql, params, tx) {
  if (tx) return tx.query(sql, params);
  return query(sql, params);
}

/**
 * Setiap perubahan penting dicatat di audit_logs. Ini tidak boleh dilewati
 * untuk aksi admin (verifikasi, suspend, moderasi, undo).
 */
export async function recordAudit(
  { actorId = null, action, entityType, entityId = null, description, metadata = {} },
  tx = null,
) {
  await run(
    `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, description, metadata, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      newId('aud'),
      actorId,
      action,
      entityType,
      entityId,
      description,
      JSON.stringify(metadata),
      nowISO(),
    ],
    tx,
  );
}

/**
 * Aksi yang aman di-undo dimasukkan ke stack (tabel actions).
 * Transaksi yang melibatkan pihak lain (approve/reject/return) sengaja
 * disimpan hanya sebagai audit, bukan undoable.
 */
export async function pushAction(
  { actorId, type, description, payload = {}, undoable = true },
  tx = null,
) {
  const id = newId('act');
  await run(
    `INSERT INTO actions (id, actor_id, type, description, payload, undoable, undone, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, actorId, type, description, JSON.stringify(payload), undoable, false, nowISO()],
    tx,
  );
  return id;
}

export async function listAuditLogs({ limit = 50, offset = 0 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return query(
    `SELECT a.*, u.name AS actor_name
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`,
    [safeLimit, Math.max(Number(offset) || 0, 0)],
  );
}
