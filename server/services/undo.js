import { one, query, transaction } from '../db/index.js';
import { ActivityStack } from '../structures/stack.js';
import { AppError } from '../utils/errors.js';
import { nowISO } from '../utils/dates.js';
import { recordAudit } from './audit.js';
import { notify } from './notifications.js';

function mapAction(row) {
  return {
    id: row.id,
    type: row.type,
    description: row.description,
    payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
    actor_id: row.actor_id,
    actor_name: row.actor_name || null,
    undoable: Boolean(row.undoable),
    undone: Boolean(row.undone),
    created_at: row.created_at,
  };
}

/**
 * Stack undo dibangun dari tabel actions (undoable & belum dibatalkan).
 * Urutan LIFO: aksi terbaru berada di puncak.
 */
export async function getUndoStack(limit = 20) {
  const rows = await query(
    `SELECT a.*, u.name AS actor_name FROM actions a
     LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.undoable = TRUE AND a.undone = FALSE
     ORDER BY a.created_at ASC LIMIT $1`,
    [limit],
  );
  return new ActivityStack(rows.map(mapAction));
}

export async function getUndoState() {
  const stack = await getUndoStack(30);
  const top = stack.peek();
  return {
    available: Boolean(top),
    top,
    stack: stack.toArray().slice(0, 10),
    size: stack.size,
  };
}

/** Terapkan kebalikan dari aksi. Hanya aksi aman (listing/kategori/blok). */
async function applyInverse(tx, action) {
  const payload = action.payload || {};
  switch (action.type) {
    case 'item.create': {
      const item = await tx.one('SELECT * FROM items WHERE id = $1', [payload.itemId]);
      if (!item) throw AppError.conflict('Barang sudah tidak ada.');
      const active = await tx.one(
        `SELECT id FROM loans WHERE item_id = $1 AND status = 'active' LIMIT 1`,
        [item.id],
      );
      const open = await tx.one(
        `SELECT id FROM borrow_requests WHERE item_id = $1 AND status IN ('pending','queued','ready') LIMIT 1`,
        [item.id],
      );
      if (active || open) {
        throw AppError.conflict(
          'Tidak dapat membatalkan: barang sudah melibatkan permintaan atau pinjaman aktif.',
        );
      }
      await tx.query(
        `UPDATE items SET moderation_status = 'deleted', availability = 'inactive' WHERE id = $1`,
        [item.id],
      );
      return `Penambahan "${item.name}" dibatalkan`;
    }
    case 'item.update': {
      const item = await tx.one('SELECT * FROM items WHERE id = $1', [payload.itemId]);
      if (!item) throw AppError.conflict('Barang tidak ditemukan.');
      const before = payload.before || {};
      // Status pinjaman aktif tidak boleh ditimpa oleh undo perubahan detail.
      const restoredAvailability =
        item.availability === 'borrowed'
          ? 'borrowed'
          : before.availability ?? item.availability;
      await tx.query(
        `UPDATE items SET name = $1, description = $2, category_id = $3, condition = $4,
           block_id = $5, pickup_address = $6, maps_url = $7, whatsapp_enabled = $8, max_days = $9, rules = $10,
           deposit = $11, fee = $12, photos = $13, availability = $14
         WHERE id = $15`,
        [
          before.name ?? item.name,
          before.description ?? item.description,
          before.category_id ?? item.category_id,
          before.condition ?? item.condition,
          before.block_id ?? item.block_id,
          before.pickup_address ?? item.pickup_address,
          before.maps_url ?? item.maps_url,
          before.whatsapp_enabled ?? Boolean(item.whatsapp_enabled),
          before.max_days ?? item.max_days,
          before.rules ?? item.rules,
          before.deposit ?? item.deposit,
          before.fee ?? item.fee,
          JSON.stringify(before.photos ?? (typeof item.photos === 'string' ? JSON.parse(item.photos) : item.photos) ?? []),
          restoredAvailability,
          item.id,
        ],
      );
      return `Perubahan "${before.name || item.name}" dikembalikan`;
    }
    case 'item.delete': {
      const item = await tx.one('SELECT * FROM items WHERE id = $1', [payload.itemId]);
      if (!item) throw AppError.conflict('Barang tidak ditemukan.');
      await tx.query(
        `UPDATE items SET moderation_status = 'active', availability = 'available' WHERE id = $1`,
        [item.id],
      );
      return `Penghapusan "${item.name}" dibatalkan`;
    }
    case 'category.create': {
      const categoryId = payload.categoryId;
      const used = await tx.one('SELECT id FROM items WHERE category_id = $1 LIMIT 1', [categoryId]);
      const children = await tx.one('SELECT id FROM categories WHERE parent_id = $1 LIMIT 1', [categoryId]);
      if (used || children) {
        throw AppError.conflict('Kategori sudah dipakai, tidak dapat dibatalkan.');
      }
      await tx.query('DELETE FROM categories WHERE id = $1', [categoryId]);
      return 'Penambahan kategori dibatalkan';
    }
    case 'block.create': {
      const blockId = payload.blockId;
      const users = await tx.one('SELECT id FROM users WHERE block_id = $1 LIMIT 1', [blockId]);
      const items = await tx.one('SELECT id FROM items WHERE block_id = $1 LIMIT 1', [blockId]);
      const edges = await tx.one(
        'SELECT id FROM block_edges WHERE from_block = $1 OR to_block = $1 LIMIT 1',
        [blockId],
      );
      if (users || items || edges) {
        throw AppError.conflict('Blok sudah dipakai, tidak dapat dibatalkan.');
      }
      await tx.query('DELETE FROM blocks WHERE id = $1', [blockId]);
      return 'Penambahan blok dibatalkan';
    }
    default:
      throw AppError.badRequest('Jenis aksi ini tidak mendukung undo.');
  }
}

export async function undoLast(actor) {
  const result = await transaction(async (tx) => {
    const action = await tx.one(
      `SELECT * FROM actions WHERE undoable = TRUE AND undone = FALSE
       ORDER BY created_at DESC LIMIT 1`,
    );
    if (!action) throw AppError.notFound('Tidak ada aksi yang dapat dibatalkan.');
    if (actor.role !== 'admin' && action.actor_id !== actor.id) {
      throw AppError.forbidden('Kamu hanya dapat membatalkan aksi milik sendiri.');
    }
    const parsed = {
      ...action,
      payload:
        typeof action.payload === 'string' ? JSON.parse(action.payload) : action.payload,
    };
    const message = await applyInverse(tx, parsed);
    await tx.query('UPDATE actions SET undone = TRUE WHERE id = $1', [action.id]);
    await recordAudit(
      {
        actorId: actor.id,
        action: 'undo',
        entityType: 'action',
        entityId: action.id,
        description: `${actor.name} melakukan undo: ${message}`,
        metadata: { original_action: action.type, original_description: action.description },
      },
      tx,
    );
    if (action.actor_id !== actor.id) {
      await notify(
        {
          userId: action.actor_id,
          type: 'info',
          title: 'Aksi dibatalkan admin',
          body: message,
          link: '#/riwayat',
        },
        tx,
      );
    }
    return {
      message,
      action_id: action.id,
      original: action.description,
      undone_at: nowISO(),
    };
  });
  // Dibangun setelah commit agar tidak menunggu koneksi yang sama (PGlite).
  return { ...result, undo: await getUndoState() };
}
