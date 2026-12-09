import { one, query, transaction } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { newId } from '../utils/ids.js';
import { nowISO, todayISO, diffDays } from '../utils/dates.js';
import * as validate from '../utils/validate.js';
import { mapItem, parsePhotos } from './mappers.js';
import { loadCategoryData, resolveCategory, assertBlock, validateCategoryLeaf } from './categories.js';
import { buildBlockGraph, distanceMap } from './neighborhood.js';
import { recordAudit, pushAction } from './audit.js';
import { notify } from './notifications.js';
import { toWhatsAppUrl } from '../utils/whatsapp.js';

const ITEM_SELECT = `
  SELECT i.*, u.name AS owner_name, u.avatar_url AS owner_avatar,
         u.rating AS owner_rating, u.review_count AS owner_reviews,
         b.name AS block_name, c.name AS category_name, c.slug AS category_slug,
         (SELECT COUNT(*)::int FROM queue_entries q
            WHERE q.item_id = i.id AND q.status IN ('waiting','next','ready')) AS queue_count
  FROM items i
  JOIN users u ON u.id = i.owner_id
  JOIN blocks b ON b.id = i.block_id
  JOIN categories c ON c.id = i.category_id`;

const CONDITIONS = ['Baru', 'Sangat Baik', 'Baik', 'Perlu Perhatian'];

function parsePhotosSafe(value) {
  return parsePhotos(value);
}

function decorate(row, { tree, distances, viewer }) {
  const item = mapItem(row);
  const path = tree.getPath(row.category_id).map((node) => node.name);
  return {
    ...item,
    ...(viewer && (viewer.id === row.owner_id || viewer.role === 'admin')
      ? {
          pickup_address: row.pickup_address || '',
          maps_url: row.maps_url || '',
          whatsapp_enabled: Boolean(row.whatsapp_enabled),
        }
      : {}),
    category: {
      ...item.category,
      path,
      root_id: tree.getPath(row.category_id)[0]?.id || row.category_id,
    },
    distance_m: distances.get(row.block_id) ?? null,
    queue_count: Number(row.queue_count || 0),
    is_owner: Boolean(viewer && viewer.id === row.owner_id),
    next_available: row.next_available || null,
  };
}

async function availableUntilMap(itemIds) {
  if (!itemIds.length) return new Map();
  const placeholders = itemIds.map((_, index) => `$${index + 1}`).join(',');
  const rows = await query(
    `SELECT item_id, MAX(end_date) AS end_date FROM loans
     WHERE status = 'active' AND item_id IN (${placeholders}) GROUP BY item_id`,
    itemIds,
  );
  return new Map(rows.map((row) => [row.item_id, row.end_date]));
}

/**
 * Daftar barang dengan filter lengkap. Jarak dihitung dari graph blok warga.
 * Skala komunitas kecil, sehingga filter jarak/urut terdekat dilakukan setelah
 * query (tetap dibatasi 200 baris) agar query tetap sederhana dan aman.
 */
export async function listItems({ viewer, filters = {} } = {}) {
  const { tree } = await loadCategoryData();
  const params = [];
  const clauses = ["i.moderation_status = 'active'"];

  if (filters.q) {
    const term = validate.text(filters.q, 'Pencarian', { min: 1, max: 80 });
    params.push(`%${term}%`);
    const p = `$${params.length}`;
    clauses.push(`(i.name ILIKE ${p} OR i.description ILIKE ${p} OR u.name ILIKE ${p} OR c.name ILIKE ${p})`);
  }

  if (filters.category) {
    const node = resolveCategory(tree, filters.category);
    if (!node) throw AppError.validation('Kategori tidak ditemukan.', { field: 'category' });
    const ids = tree.getDescendantIds(node.id);
    params.push(...ids);
    const start = params.length - ids.length + 1;
    clauses.push(
      `i.category_id IN (${ids.map((_, index) => `$${start + index}`).join(',')})`,
    );
  }

  if (filters.status && filters.status !== 'all') {
    const status = validate.oneOf(filters.status, 'Status', ['available', 'borrowed']);
    params.push(status);
    clauses.push(`i.availability = $${params.length}`);
  }

  if (filters.condition) {
    const condition = validate.oneOf(filters.condition, 'Kondisi', CONDITIONS);
    params.push(condition);
    clauses.push(`i.condition = $${params.length}`);
  }

  if (filters.block) {
    const block = await assertBlock(filters.block);
    params.push(block);
    clauses.push(`i.block_id = $${params.length}`);
  }

  let startDate = null;
  let endDate = null;
  if (filters.available_from) {
    startDate = validate.isoDate(filters.available_from, 'Tanggal mulai');
    endDate = filters.available_to
      ? validate.isoDate(filters.available_to, 'Tanggal selesai')
      : startDate;
    if (endDate < startDate) {
      throw AppError.validation('Tanggal selesai tidak boleh sebelum tanggal mulai.', {
        field: 'available_to',
      });
    }
    params.push(startDate, endDate);
    clauses.push(
      `NOT EXISTS (
        SELECT 1 FROM loans l WHERE l.item_id = i.id AND l.status = 'active'
          AND l.start_date <= $${params.length} AND l.end_date >= $${params.length - 1}
      )`,
    );
  }

  const sort = filters.sort || 'newest';
  const orderBy =
    sort === 'popular'
      ? 'i.borrow_count DESC, i.view_count DESC, i.created_at DESC'
      : 'i.created_at DESC';

  const rows = await query(
    `${ITEM_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy} LIMIT 200`,
    params,
  );

  const { graph } = await buildBlockGraph();
  const distances = distanceMap(graph, viewer?.block_id);
  const until = await availableUntilMap(rows.map((row) => row.id));
  let items = rows.map((row) =>
    decorate({ ...row, next_available: until.get(row.id) || null }, { tree, distances, viewer }),
  );

  if (filters.max_distance) {
    const max = validate.integer(filters.max_distance, 'Jarak maksimum', {
      min: 1,
      max: 20_000,
    });
    items = items.filter(
      (item) => item.distance_m != null && item.distance_m <= max,
    );
  }

  if (sort === 'nearest') {
    items.sort((a, b) => {
      if (a.distance_m == null) return 1;
      if (b.distance_m == null) return -1;
      return a.distance_m - b.distance_m || b.borrow_count - a.borrow_count;
    });
  }

  const page = Math.max(Number(filters.page) || 1, 1);
  const limit = Math.min(Math.max(Number(filters.limit) || 24, 1), 48);
  const total = items.length;
  const paged = items.slice((page - 1) * limit, page * limit);

  return {
    items: paged,
    total,
    page,
    limit,
    has_more: page * limit < total,
    applied: {
      sort,
      max_distance: filters.max_distance || null,
      from_block: viewer?.block_id || null,
    },
  };
}

export async function getItemDetail(id, viewer) {
  const row = await one(`${ITEM_SELECT} WHERE i.id = $1`, [id]);
  if (!row) throw AppError.notFound('Barang tidak ditemukan.');
  const isOwner = viewer && viewer.id === row.owner_id;
  const isAdmin = viewer?.role === 'admin';
  if (row.moderation_status !== 'active' && !isOwner && !isAdmin) {
    throw AppError.notFound('Barang tidak tersedia untuk publik.');
  }

  const { tree } = await loadCategoryData();
  const { graph } = await buildBlockGraph();
  const distances = distanceMap(graph, viewer?.block_id);

  await query('UPDATE items SET view_count = view_count + 1 WHERE id = $1', [id]);
  row.view_count = Number(row.view_count || 0) + 1;

  const activeLoan = await one(
    `SELECT l.*, u.name AS borrower_name FROM loans l
     JOIN users u ON u.id = l.borrower_id
     WHERE l.item_id = $1 AND l.status = 'active' LIMIT 1`,
    [id],
  );

  const queue = await query(
    `SELECT q.*, u.name AS user_name, b.name AS block_name
     FROM queue_entries q
     JOIN users u ON u.id = q.user_id
     LEFT JOIN blocks b ON b.id = u.block_id
     WHERE q.item_id = $1 AND q.status IN ('waiting','next','ready')
     ORDER BY q.position`,
    [id],
  );

  const item = decorate(
    { ...row, next_available: activeLoan?.end_date || null },
    { tree, distances, viewer },
  );

  const path = tree.getPath(row.category_id);
  const rootId = path[0]?.id || row.category_id;
  const similarIds = tree.getDescendantIds(rootId).filter((catId) => catId !== row.category_id);

  const similarRows = await query(
    `${ITEM_SELECT}
     WHERE i.moderation_status = 'active' AND i.id <> $1
       AND i.availability = 'available'
       AND (i.category_id = $2 OR i.category_id IN (${similarIds.length ? similarIds.map((_, i) => `$${i + 3}`).join(',') : "''"}))
     ORDER BY i.borrow_count DESC LIMIT 6`,
    [id, row.category_id, ...similarIds],
  );
  const until = await availableUntilMap(similarRows.map((r) => r.id));
  const similar = similarRows
    .map((r) => decorate({ ...r, next_available: until.get(r.id) || null }, { tree, distances, viewer }))
    .sort((a, b) => {
      const da = a.distance_m ?? 1e9;
      const db = b.distance_m ?? 1e9;
      return da - db;
    })
    .slice(0, 3);

  return {
    ...item,
    category: { ...item.category, path: path.map((node) => node.name) },
    active_loan: activeLoan
      ? {
          id: activeLoan.id,
          borrower_name: activeLoan.borrower_name,
          start_date: activeLoan.start_date,
          end_date: activeLoan.end_date,
          is_overdue: activeLoan.end_date < todayISO(),
        }
      : null,
    queue: {
      count: queue.length,
      entries: queue.map((entry) => ({
        position: entry.position,
        status: entry.status,
        name: entry.user_name,
        block_name: entry.block_name,
        joined_at: entry.joined_at,
      })),
    },
    can_manage: isOwner,
    is_admin_view: isAdmin,
    similar,
  };
}

function validateItemFields(payload, { partial = false, current = {} } = {}) {
  const pick = (key, fallback) =>
    payload[key] !== undefined ? payload[key] : fallback;

  const name = partial
    ? pick('name', current.name)
    : validate.text(payload.name, 'Nama barang', { min: 3, max: 80 });
  if (partial && name !== current.name) {
    validate.text(name, 'Nama barang', { min: 3, max: 80 });
  }

  const description = partial
    ? pick('description', current.description)
    : validate.text(payload.description, 'Deskripsi', { min: 10, max: 2000 });
  if (partial && description !== current.description) {
    validate.text(description, 'Deskripsi', { min: 10, max: 2000 });
  }

  const categoryId = pick('category_id', current.category_id);
  if (!categoryId) {
    throw AppError.validation('Kategori wajib dipilih.', { field: 'category_id' });
  }

  const condition = validate.oneOf(
    pick('condition', current.condition),
    'Kondisi',
    CONDITIONS,
  );
  const blockId = pick('block_id', current.block_id);
  if (!blockId) throw AppError.validation('Lokasi blok wajib dipilih.', { field: 'block_id' });
  const maxDays = validate.integer(pick('max_days', current.max_days ?? 7), 'Durasi maksimal', {
    min: 1,
    max: 30,
  });
  const rules =
    pick('rules', current.rules ?? '') === null
      ? ''
      : validate.text(pick('rules', current.rules ?? ''), 'Aturan penggunaan', {
          min: 0,
          max: 1000,
          required: false,
        });
  const deposit = validate.integer(pick('deposit', current.deposit ?? 0), 'Deposit', {
    min: 0,
    max: 5_000_000,
  });
  const fee = validate.integer(pick('fee', current.fee ?? 0), 'Biaya pemeliharaan', {
    min: 0,
    max: 5_000_000,
  });
  const whatsappValue = pick('whatsapp_enabled', current.whatsapp_enabled ?? false);
  if (typeof whatsappValue !== 'boolean') {
    throw AppError.validation('Pilihan WhatsApp tidak valid.', { field: 'whatsapp_enabled' });
  }
  const pickupAddress = payload.pickup_address !== undefined || !partial
    ? validate.text(payload.pickup_address, 'Alamat pengambilan', { min: 8, max: 300 })
    : current.pickup_address || null;
  const mapsValue = payload.maps_url !== undefined || !partial
    ? validate.text(payload.maps_url, 'Tautan Google Maps', { min: 1, max: 500 })
    : current.maps_url || null;
  let mapsUrl = mapsValue;
  if (mapsUrl) {
    try {
      const url = new URL(mapsUrl);
      const host = url.hostname.toLowerCase();
      const googleMaps = host === 'maps.google.com'
        || host === 'maps.app.goo.gl'
        || (['google.com', 'www.google.com'].includes(host) && url.pathname.startsWith('/maps'));
      if (url.protocol !== 'https:' || !googleMaps) throw new Error('invalid map url');
    } catch {
      throw AppError.validation('Gunakan tautan Google Maps yang diawali https://.', { field: 'maps_url' });
    }
  }

  let photos = current.photos ? parsePhotos(current.photos) : [];
  if (payload.photos !== undefined) {
    if (!Array.isArray(payload.photos) || payload.photos.length > 6) {
      throw AppError.validation('Unggah 1–6 foto barang.', { field: 'photos' });
    }
    photos = payload.photos.map((value) => validate.photoUrl(value));
  }

  return { name, description, categoryId, condition, blockId, maxDays, rules, deposit, fee, pickupAddress, mapsUrl, photos, whatsappEnabled: whatsappValue };
}

export async function createItem(owner, payload = {}) {
  const fields = validateItemFields(payload);
  if (fields.whatsappEnabled) {
    const profile = await one('SELECT phone FROM users WHERE id = $1', [owner.id]);
    if (!toWhatsAppUrl(profile?.phone, 'Halo')) throw AppError.validation('Tambahkan nomor WhatsApp aktif di profil sebelum mengaktifkan tombol WhatsApp.', { field: 'whatsapp_enabled' });
  }
  await validateCategoryLeaf(fields.categoryId);
  await assertBlock(fields.blockId);

  const setting = await one(`SELECT value FROM settings WHERE key = 'require_admin_verification'`);
  const requireVerification =
    setting?.value === true || setting?.value === 'true';

  // Pemilik dapat langsung menjeda listing saat membuat barang.
  const availableNow = payload.available_now !== false;
  const availability = availableNow ? 'available' : 'inactive';

  const id = newId('itm');
  const createdAt = nowISO();
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO items (id, owner_id, category_id, name, description, condition, block_id,
         pickup_address, maps_url, whatsapp_enabled, availability, max_days, rules, deposit, fee, photos, is_verified,
         moderation_status, borrow_count, view_count, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,FALSE,$17,0,0,$18)`,
      [
        id,
        owner.id,
        fields.categoryId,
        fields.name,
        fields.description,
        fields.condition,
        fields.blockId,
        fields.pickupAddress,
        fields.mapsUrl,
        fields.whatsappEnabled,
        availability,
        fields.maxDays,
        fields.rules,
        fields.deposit,
        fields.fee,
        JSON.stringify(fields.photos),
        requireVerification ? 'pending' : 'active',
        createdAt,
      ],
    );
    await pushAction(
      {
        actorId: owner.id,
        type: 'item.create',
        description: `Menambahkan barang "${fields.name}"`,
        payload: { itemId: id },
      },
      tx,
    );
    await recordAudit(
      {
        actorId: owner.id,
        action: 'item.create',
        entityType: 'item',
        entityId: id,
        description: `${owner.name} menambahkan barang "${fields.name}"`,
        metadata: { moderation: requireVerification ? 'pending' : 'active' },
      },
      tx,
    );
    if (requireVerification) {
      const admins = await tx.query(`SELECT id FROM users WHERE role = 'admin' AND status = 'active'`);
      for (const admin of admins) {
        await notify(
          {
            userId: admin.id,
            type: 'moderation',
            title: 'Barang baru menunggu verifikasi',
            body: `${fields.name} dari ${owner.name} perlu ditinjau.`,
            link: '#/admin?panel=moderation',
          },
          tx,
        );
      }
    }
  });

  return getItemDetail(id, owner);
}

export async function updateItem(id, actor, payload = {}) {
  const current = await one('SELECT * FROM items WHERE id = $1', [id]);
  if (!current) throw AppError.notFound('Barang tidak ditemukan.');
  if (current.owner_id !== actor.id && actor.role !== 'admin') {
    throw AppError.forbidden('Hanya pemilik barang atau admin yang dapat mengubah barang ini.');
  }
  if (current.moderation_status === 'deleted') {
    throw AppError.notFound('Barang sudah dihapus.');
  }

  const fields = validateItemFields(payload, { partial: true, current });
  if (fields.whatsappEnabled) {
    const profile = await one('SELECT phone FROM users WHERE id = $1', [current.owner_id]);
    if (!toWhatsAppUrl(profile?.phone, 'Halo')) throw AppError.validation('Tambahkan nomor WhatsApp aktif di profil sebelum mengaktifkan tombol WhatsApp.', { field: 'whatsapp_enabled' });
  }
  await validateCategoryLeaf(fields.categoryId);
  await assertBlock(fields.blockId);

  // Jeda / aktifkan kembali listing. Barang yang sedang dipinjam tidak bisa dijeda.
  let nextAvailability = current.availability;
  if (payload.available_now !== undefined) {
    const activeLoan = await one(
      `SELECT id FROM loans WHERE item_id = $1 AND status = 'active' LIMIT 1`,
      [id],
    );
    if (payload.available_now === false) {
      if (activeLoan) {
        throw AppError.conflict(
          'Barang sedang dipinjam. Baru bisa dijeda setelah dikembalikan.',
        );
      }
      nextAvailability = 'inactive';
    } else if (!activeLoan) {
      nextAvailability = 'available';
    }
  }

  const before = {
    name: current.name,
    description: current.description,
    category_id: current.category_id,
    condition: current.condition,
    block_id: current.block_id,
    pickup_address: current.pickup_address,
    maps_url: current.maps_url,
    whatsapp_enabled: Boolean(current.whatsapp_enabled),
    max_days: current.max_days,
    rules: current.rules,
    deposit: current.deposit,
    fee: current.fee,
    photos: parsePhotosSafe(current.photos),
    availability: current.availability,
  };

  await transaction(async (tx) => {
    await tx.query(
      `UPDATE items SET name=$1, description=$2, category_id=$3, condition=$4, block_id=$5,
         pickup_address=$6, maps_url=$7, whatsapp_enabled=$8, max_days=$9, rules=$10, deposit=$11, fee=$12,
         photos=$13, availability=$14 WHERE id=$15`,
      [
        fields.name,
        fields.description,
        fields.categoryId,
        fields.condition,
        fields.blockId,
        fields.pickupAddress,
        fields.mapsUrl,
        fields.whatsappEnabled,
        fields.maxDays,
        fields.rules,
        fields.deposit,
        fields.fee,
        JSON.stringify(fields.photos),
        nextAvailability,
        id,
      ],
    );
    await pushAction(
      {
        actorId: actor.id,
        type: 'item.update',
        description: `Memperbarui "${fields.name}"`,
        payload: { itemId: id, before },
      },
      tx,
    );
    await recordAudit(
      {
        actorId: actor.id,
        action: 'item.update',
        entityType: 'item',
        entityId: id,
        description: `${actor.name} memperbarui detail "${fields.name}"`,
      },
      tx,
    );
  });

  return getItemDetail(id, actor);
}

export async function deleteItem(id, actor) {
  const current = await one('SELECT * FROM items WHERE id = $1', [id]);
  if (!current) throw AppError.notFound('Barang tidak ditemukan.');
  if (current.owner_id !== actor.id && actor.role !== 'admin') {
    throw AppError.forbidden('Hanya pemilik barang atau admin yang dapat menghapus barang ini.');
  }
  const activeLoan = await one(
    `SELECT id FROM loans WHERE item_id = $1 AND status = 'active' LIMIT 1`,
    [id],
  );
  if (activeLoan) {
    throw AppError.conflict('Barang sedang dipinjam. Selesaikan pengembalian terlebih dahulu.');
  }
  const openRequest = await one(
    `SELECT id FROM borrow_requests WHERE item_id = $1
     AND status IN ('pending','queued','ready') LIMIT 1`,
    [id],
  );
  if (openRequest) {
    throw AppError.conflict('Masih ada permintaan atau antrean aktif untuk barang ini.');
  }

  await transaction(async (tx) => {
    await tx.query(
      `UPDATE items SET moderation_status = 'deleted', availability = 'inactive' WHERE id = $1`,
      [id],
    );
    await tx.query(
      `UPDATE borrow_requests SET status = 'cancelled', decided_at = $2
       WHERE item_id = $1 AND status IN ('pending','queued','ready')`,
      [id, nowISO()],
    );
    await pushAction(
      {
        actorId: actor.id,
        type: 'item.delete',
        description: `Menghapus "${current.name}"`,
        payload: { itemId: id, previous: { moderation_status: current.moderation_status } },
      },
      tx,
    );
    await recordAudit(
      {
        actorId: actor.id,
        action: 'item.delete',
        entityType: 'item',
        entityId: id,
        description: `${actor.name} menghapus barang "${current.name}"`,
      },
      tx,
    );
  });
  return true;
}

export async function listMyItems(userId) {
  const { tree } = await loadCategoryData();
  const rows = await query(
    `${ITEM_SELECT} WHERE i.owner_id = $1 AND i.moderation_status <> 'deleted'
     ORDER BY i.created_at DESC`,
    [userId],
  );
  const until = await availableUntilMap(rows.map((row) => row.id));
  const { graph } = await buildBlockGraph();
  const distances = distanceMap(graph, null);
  return rows.map((row) =>
    decorate({ ...row, next_available: until.get(row.id) || null }, { tree, distances, viewer: null }),
  );
}

export async function incrementBorrowCount(itemId, tx = null) {
  const q = tx ? tx.query.bind(tx) : query;
  await q('UPDATE items SET borrow_count = borrow_count + 1 WHERE id = $1', [itemId]);
}

export function daysUntil(dateISO) {
  return diffDays(todayISO(), dateISO);
}
