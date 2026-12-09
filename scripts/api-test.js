/**
 * Uji integrasi API PinjamPakai (end-to-end, tanpa browser).
 * Jalankan: npm run test:api (server Node terisolasi) atau BASE_URL=... npm run test:api.
 * Mode lokal memakai database PGlite baru di direktori temp OS.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDaysISO, todayISO } from '../server/utils/dates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const externalBase = process.env.BASE_URL?.trim().replace(/\/+$/, '');
const goldenOutput = process.env.GOLDEN_OUTPUT?.trim();
if (goldenOutput && !externalBase) {
  process.env.MIDTRANS_SERVER_KEY = 'golden-test-server-key';
  process.env.MIDTRANS_ENV = 'sandbox';
  process.env.APP_BASE_URL = 'http://localhost:3000';
}
let base = externalBase;
let server;
let closeDb;
let testDbPath;
let ownsServer = false;

if (!base) {
  // A unique OS-temp database preserves any existing .data/test-pg directory.
  testDbPath = await fs.mkdtemp(path.join(os.tmpdir(), 'pinjampakai-api-'));
  process.env.PGLITE_MEMORY = 'true';
  process.env.PGLITE_PATH = testDbPath;
  process.env.JWT_SECRET = 'test-secret-pinjampakai';
  process.env.DEMO_MODE = 'true';
  // Isolated PGlite only; don't connect to values from a developer .env.
  // dotenv/config loads .env later, so blank values keep external services out.
  process.env.DATABASE_URL = '';
  process.env.AWS_ENDPOINT_URL_S3 = '';
  process.env.AWS_ACCESS_KEY_ID = '';
  process.env.AWS_SECRET_ACCESS_KEY = '';

  const db = await import('../server/db/index.js');
  closeDb = db.closeDb;
  await db.initDb({ reset: true });
  const { createApp } = await import('../server/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  ownsServer = true;
}
let passed = 0;
const recorded = [];
const originalFetch = globalThis.fetch;
let mockMidtransSnap = false;
globalThis.fetch = async (input, options) => {
  if (mockMidtransSnap && String(input).endsWith('/snap/v1/transactions')) {
    return new Response(JSON.stringify({
      token: 'golden-snap-token',
      redirect_url: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/golden',
    }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  }
  return originalFetch(input, options);
};

function normalizeGolden(value, key = '') {
  if (Array.isArray(value)) return value.map((entry) => normalizeGolden(entry));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        normalizeGolden(childValue, childKey),
      ]),
    );
  }
  if (typeof value !== 'string') return value;
  if (/token/i.test(key)) return '<TOKEN>';
  if (key === 'order_id') return '<ORDER_ID>';
  if (key === 'signature_key') return '<SIGNATURE>';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
    return '<TIMESTAMP>';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return '<DATE>';
  return value.replace(/\b([a-z]+)_[0-9a-f]{16}\b/gi, '$1_<RANDOM_ID>');
}

function makeClient() {
  let token = null;
  return {
    async call(route, { method = 'GET', body, headers = {} } = {}) {
      const response = await fetch(`${base}${route}`, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await response.json().catch(() => null);
      if (json?.token) token = json.token;
      recorded.push({
        method: method.toUpperCase(),
        path: normalizeGolden(route),
        status: response.status,
        body: normalizeGolden(json),
      });
      return { status: response.status, body: json, headers: response.headers };
    },
  };
}

async function login(email) {
  const client = makeClient();
  const result = await client.call('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'demo1234' },
  });
  assert.equal(result.status, 200, `login ${email}: ${JSON.stringify(result.body)}`);
  return client;
}

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ✔ ${name}`);
    })
    .catch((error) => {
      console.error(`  ✘ ${name}`);
      throw error;
    });
}

async function probeRouteInventory({ anonymous, borrower, admin }) {
  const notes = await fs.readFile(path.join(root, 'rust', 'MIGRATION_NOTES.md'), 'utf8');
  const routes = [...notes.matchAll(/^\| (GET|POST|PATCH|PUT|DELETE|OPTIONS|HEAD) \| `([^`]+)` \| ([^|]+) \|/gm)]
    .filter(([, , route]) => route.startsWith('/api/'));
  assert.equal(routes.length, 81, 'inventaris berisi 80 handler dan /api/health');

  let probed = 0;
  for (const [, method, template, role] of routes) {
    const route = template
      .replace(':requestId', 'req_bor_agus')
      .replace(':itemId', 'itm_bor')
      .replace(':orderId', 'missing-order')
      .replace(/:id/g, (match, offset, fullPath) => {
        const prefix = fullPath.slice(0, offset);
        if (prefix.includes('/categories/')) return 'cat_peralatan';
        if (prefix.includes('/blocks/')) return 'blk_a';
        if (prefix.includes('/items/')) return 'itm_bor';
        if (prefix.includes('/loans/')) return 'ln_hist_bor';
        if (prefix.includes('/requests/')) return 'req_bor_agus';
        if (prefix.includes('/contacts/')) return 'con_1';
        if (prefix.includes('/notifications/')) return 'ntf_1';
        if (prefix.includes('/users/')) return 'usr_admin';
        if (prefix.includes('/reports/')) return 'rep_1';
        return 'missing-id';
      })
      .replace(/\*$/, 'uploads/not-found.jpg');
    const client = method === 'GET'
      ? role.trim() === 'admin' ? admin : /login/.test(role) ? borrower : anonymous
      : anonymous;
    const result = await client.call(route, {
      method,
      ...(method === 'GET' || method === 'HEAD' ? {} : { body: {} }),
    });
    assert.ok(Number.isInteger(result.status), `${method} ${template} returned an HTTP response`);
    probed += 1;
  }
  console.log(`Endpoint inventory probes: ${probed}/${routes.length} handlers reached.`);
}

const today = todayISO();
const start = addDaysISO(today, 1);
const end = addDaysISO(today, 2);

try {
  console.log('\nPinjamPakai API integration test\n');

  const anonymous = makeClient();
  const agus = await login('agus@warga.id');
  const lestari = await login('lestari@warga.id');
  const doni = await login('doni@warga.id');
  const citra = await login('citra@warga.id');
  const ratna = await login('ratna@warga.id');
  const admin = await login('admin@pinjampakai.id');

  await check('health & katalog publik', async () => {
    const health = await anonymous.call('/api/health');
    assert.equal(health.status, 200);
    const items = await anonymous.call('/api/items?limit=50');
    assert.equal(items.status, 200);
    assert.ok(items.body.total >= 15, 'minimal 15 barang demo');
  });

  await check('filter kategori bertingkat + status', async () => {
    const result = await anonymous.call('/api/items?category=peralatan&status=available');
    assert.equal(result.status, 200);
    assert.ok(result.body.items.length > 0);
    assert.ok(
      result.body.items.every((item) => item.availability === 'available'),
      'semua barang tersedia',
    );
    assert.ok(
      result.body.items.every((item) => item.category.path[0] === 'Peralatan'),
      'termasuk subkategori Peralatan',
    );
  });

  await check('detail barang tidak membocorkan kontak pemilik', async () => {
    const detail = await anonymous.call('/api/items/itm_bor');
    assert.equal(detail.status, 200);
    assert.ok(detail.body.item.owner.name);
    assert.equal(detail.body.item.owner.phone, undefined);
    assert.equal(detail.body.item.owner.email, undefined);
    assert.ok(Array.isArray(detail.body.item.photos));
    assert.ok(Array.isArray(detail.body.item.similar));
  });

  await check('proteksi endpoint: 401 tamu, 403 warga untuk admin', async () => {
    const guestCreate = await anonymous.call('/api/items', {
      method: 'POST',
      body: { name: 'Test' },
    });
    assert.equal(guestCreate.status, 401);
    const wargaAdmin = await agus.call('/api/admin/overview');
    assert.equal(wargaAdmin.status, 403);
  });

  let kameraLoanId = null;
  let doniRequestId = null;
  let gerindaId = null;

  await check('pengajuan peminjaman barang tersedia', async () => {
    const created = await agus.call('/api/items/itm_kamera/requests', {
      method: 'POST',
      body: { start_date: start, end_date: end, note: 'Dokumentasi acara RT.' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.request.status, 'pending');
    assert.equal(created.body.request.owner.name, 'Neng Lestari');

    const duplicate = await agus.call('/api/items/itm_kamera/requests', {
      method: 'POST',
      body: { start_date: start, end_date: end },
    });
    assert.equal(duplicate.status, 409);
  });

  await check('durasi melebihi batas ditolak validasi', async () => {
    const tooLong = await agus.call('/api/items/itm_kamera/requests', {
      method: 'POST',
      body: { start_date: start, end_date: addDaysISO(today, 9) },
    });
    assert.equal(tooLong.status, 422);
  });

  await check('pemilik menyetujui permintaan & barang menjadi dipinjam', async () => {
    const incoming = await lestari.call('/api/requests/incoming');
    assert.equal(incoming.status, 200);
    const request = incoming.body.requests.find((row) => row.borrower.id === 'usr_agus');
    assert.ok(request, 'permintaan Agus masuk');
    const approved = await lestari.call(`/api/requests/${request.id}/approve`, { method: 'POST' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    kameraLoanId = approved.body.loan_id;
    const detail = await anonymous.call('/api/items/itm_kamera');
    assert.equal(detail.body.item.availability, 'borrowed');
    assert.equal(detail.body.item.active_loan.borrower_name, 'Agus Setiawan');
    const secondApprove = await lestari.call(`/api/requests/${request.id}/approve`, { method: 'POST' });
    assert.equal(secondApprove.status, 409);
  });

  await check('pengguna lain otomatis masuk antrean FIFO', async () => {
    const queued = await doni.call('/api/items/itm_kamera/requests', {
      method: 'POST',
      body: { start_date: start, end_date: end, note: 'Menyusul jika tersedia.' },
    });
    assert.equal(queued.status, 201, JSON.stringify(queued.body));
    assert.equal(queued.body.request.status, 'queued');
    assert.equal(queued.body.request.queue.position, 1);
    doniRequestId = queued.body.request.id;

    const itemQueue = await anonymous.call('/api/queue/item/itm_kamera');
    assert.equal(itemQueue.body.entries[0].status, 'next');
    assert.equal(itemQueue.body.entries[0].is_me, false);
  });

  await check('pengembalian mempromosikan antrean menjadi siap dipinjam', async () => {
    const returned = await lestari.call(`/api/loans/${kameraLoanId}/return`, { method: 'POST' });
    assert.equal(returned.status, 200, JSON.stringify(returned.body));
    assert.equal(returned.body.queue_promoted, true);
    assert.equal(returned.body.late_days, 0);
    const queue = await anonymous.call('/api/queue/item/itm_kamera');
    assert.equal(queue.body.entries[0].status, 'ready');
    assert.equal(queue.body.entries[0].position, 1);
  });

  await check('pemilik mengonfirmasi serah terima berikutnya', async () => {
    const confirmed = await lestari.call(`/api/requests/${doniRequestId}/confirm`, { method: 'POST' });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    const history = await doni.call('/api/history?filter=active');
    assert.equal(history.body.entries[0].item.id, 'itm_kamera');
    assert.equal(history.body.entries[0].role, 'borrower');
  });

  await check('pembatalan antrean merapikan posisi', async () => {
    const mine = await citra.call('/api/queue/mine');
    assert.ok(mine.body.queue.length >= 1);
    const entry = mine.body.queue.find((row) => row.item.id === 'itm_proyektor');
    assert.ok(entry);
    const cancelled = await citra.call(`/api/requests/${entry.request_id}/cancel`, { method: 'POST' });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const queue = await anonymous.call('/api/queue/item/itm_proyektor');
    assert.deepEqual(
      queue.body.entries.map((row) => row.position),
      queue.body.entries.map((_, index) => index + 1),
    );
    assert.equal(queue.body.entries[0].status, 'next');
  });

  await check('tidak bisa menyetujui permintaan saat barang masih dipinjam', async () => {
    const approveQueued = await lestari.call('/api/requests/req_proyektor_doni/approve', {
      method: 'POST',
    });
    assert.equal(approveQueued.status, 403, 'bukan pemilik proyektor');
    const ownerTry = await login('yuni@warga.id');
    const blocked = await ownerTry.call('/api/requests/req_proyektor_doni/approve', {
      method: 'POST',
    });
    assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
  });

  await check('permintaan kontak privasi: hanya terbuka setelah disetujui', async () => {
    const requested = await agus.call('/api/items/itm_vacuum/contact', {
      method: 'POST',
      body: { message: 'Halo Bu Ratna, apakah vacuum bisa dipakai besok pagi?' },
    });
    assert.equal(requested.status, 201, JSON.stringify(requested.body));

    const ownerContacts = await ratna.call('/api/contacts');
    const incoming = ownerContacts.body.contacts.find((row) => row.id === requested.body.id);
    assert.equal(incoming.status, 'pending');
    assert.equal(incoming.shared_phone, null);

    const accepted = await ratna.call(`/api/contacts/${requested.body.id}/respond`, {
      method: 'POST',
      body: { status: 'accepted' },
    });
    assert.equal(accepted.status, 200);
    assert.ok(accepted.body.phone, 'pemilik melihat nomornya sendiri');

    const incomingAfter = await agus.call('/api/contacts');
    const approved = incomingAfter.body.contacts.find((row) => row.id === requested.body.id);
    assert.equal(approved.status, 'accepted');
    assert.equal(approved.shared_phone, '0812-1100-2201');
  });

  await check('pemasangan barang baru + preview data', async () => {
    const created = await agus.call('/api/items', {
      method: 'POST',
      body: {
        name: 'Gerinda Tangan Makita',
        category_id: 'cat_palu',
        description: 'Gerinda tangan 4 inci untuk memotong besi ringan dan merapikan kayu.',
        condition: 'Baik',
        block_id: 'blk_a',
        pickup_address: 'Titik temu umum Blok A, Perumahan Sukamaju',
        maps_url: 'https://www.google.com/maps/search/?api=1&query=Blok+A+Sukamaju',
        max_days: 2,
        rules: 'Gunakan kacamata pelindung.',
        deposit: 25000,
        fee: 0,
        photos: ['/assets/item-fallback.svg'],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.item.name, 'Gerinda Tangan Makita');
    assert.equal(created.body.item.moderation_status, 'active');
    gerindaId = created.body.item.id;

    const detail = await agus.call(`/api/items/${created.body.item.id}`);
    assert.equal(detail.body.item.is_owner, true);
    assert.equal(detail.body.item.category.id, 'cat_palu');

    const deleted = await agus.call(`/api/items/${created.body.item.id}`, { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    const gone = await anonymous.call(`/api/items/${created.body.item.id}`);
    assert.equal(gone.status, 404);
  });

  await check('dashboard pemilik & peminjam terisi', async () => {
    const summary = await ratna.call('/api/dashboard/summary');
    assert.equal(summary.status, 200);
    assert.equal(summary.body.stats.items_owned, 3);
    assert.ok(summary.body.stats.incoming_pending >= 2);
    assert.equal(summary.body.monthly.length, 6);
    assert.ok(summary.body.categories.length > 0);

    const owner = await ratna.call('/api/dashboard/owner');
    assert.equal(owner.status, 200);
    assert.ok(owner.body.items.length >= 2);
    assert.ok(Array.isArray(owner.body.incoming));

    const borrower = await agus.call('/api/dashboard/borrower');
    assert.equal(borrower.status, 200);
    assert.ok(Array.isArray(borrower.body.requests));
    assert.ok(Array.isArray(borrower.body.loans_in));
  });

  await check('rekomendasi terdekat memakai graph & Dijkstra', async () => {
    const nearby = await ratna.call('/api/nearby');
    assert.equal(nearby.status, 200);
    const blockA = nearby.body.blocks.find((block) => block.id === 'blk_a');
    assert.equal(blockA.distance_m, 0);
    assert.equal(blockA.distance_label, 'Blok kamu');
    const blockB = nearby.body.blocks.find((block) => block.id === 'blk_b');
    assert.equal(blockB.distance_m, 120);
    assert.deepEqual(blockB.path, ['blk_a', 'blk_b']);
    assert.ok(nearby.body.closest_blocks.length > 0);
    assert.ok(nearby.body.items.every((item) => item.distance_m !== null));
  });

  await check('struktur data live: tree, linked list, queue, graph, stack', async () => {
    const overview = await ratna.call('/api/structures');
    assert.equal(overview.status, 200);
    assert.ok(overview.body.tree.total_nodes >= 20);
    assert.ok(overview.body.linked_list.size > 0);
    assert.ok(overview.body.graph.edges.length >= 6);
    assert.ok(overview.body.queues.groups.length >= 1);
    assert.ok(overview.body.stack.size >= 1);
    assert.equal(overview.body.recursion.roots.length, 6);
    const peralatan = overview.body.tree.roots.find((node) => node.id === 'cat_peralatan');
    assert.ok(peralatan.item_count >= 5);
  });

  await check('admin: overview, verifikasi barang, log', async () => {
    const overview = await admin.call('/api/admin/overview');
    assert.equal(overview.status, 200);
    assert.ok(overview.body.stats.users >= 18);
    assert.ok(overview.body.growth.length === 6);

    const verify = await admin.call('/api/admin/items/itm_gazebo/moderate', {
      method: 'POST',
      body: { action: 'verify' },
    });
    assert.equal(verify.status, 200);
    const publicItem = await anonymous.call('/api/items/itm_gazebo');
    assert.equal(publicItem.status, 200);
    assert.equal(publicItem.body.item.is_verified, true);

    const logs = await admin.call('/api/admin/logs?limit=10');
    assert.equal(logs.status, 200);
    assert.ok(logs.body.logs.some((log) => log.action === 'item.verify'));
  });

  await check('admin tidak dapat menurunkan dirinya sendiri', async () => {
    const self = await admin.call('/api/admin/users/usr_admin', {
      method: 'PATCH',
      body: { role: 'warga' },
    });
    assert.equal(self.status, 422);
  });

  await check('undo LIFO memulihkan listing yang dihapus + audit', async () => {
    const bor = await anonymous.call('/api/items/itm_bor');
    assert.match(bor.body.item.description, /mata bor/);

    const undoDelete = await admin.call('/api/admin/undo', { method: 'POST' });
    assert.equal(undoDelete.status, 200, JSON.stringify(undoDelete.body));
    assert.match(undoDelete.body.message, /dibatalkan/i);
    const restored = await anonymous.call(`/api/items/${gerindaId}`);
    assert.equal(restored.status, 200, 'barang hasil undo delete tampil kembali');

    const undoCreate = await admin.call('/api/admin/undo', { method: 'POST' });
    assert.equal(undoCreate.status, 200);
    const gone = await anonymous.call(`/api/items/${gerindaId}`);
    assert.equal(gone.status, 404, 'undo kedua membatalkan pembuatan barang');

    const after = await anonymous.call('/api/items/itm_bor');
    assert.match(after.body.item.description, /mata bor/);
    assert.ok(after.body.item.photos.length > 0, 'foto tidak hilang setelah undo');
    const logs = await admin.call('/api/admin/logs?limit=8');
    assert.ok(logs.body.logs.some((log) => log.action === 'undo'));
  });

  await check('laporan warga & moderasi admin', async () => {
    const report = await agus.call('/api/reports', {
      method: 'POST',
      body: {
        target_type: 'item',
        target_id: 'itm_tangga',
        reason: 'Kondisi tangga perlu diperiksa',
        details: 'Ada anak tangga yang goyang.',
      },
    });
    assert.equal(report.status, 201, JSON.stringify(report.body));
    const list = await admin.call('/api/admin/reports?status=open');
    assert.ok(list.body.reports.some((row) => row.id === report.body.id));
    const resolved = await admin.call(`/api/admin/reports/${report.body.id}`, {
      method: 'PATCH',
      body: { status: 'resolved' },
    });
    assert.equal(resolved.status, 200);
  });

  await check('registrasi, sesi login, dan validasi kredensial', async () => {
    const fresh = makeClient();
    const email = `warga${Date.now()}@test.id`;
    const registered = await fresh.call('/api/auth/register', {
      method: 'POST',
      body: { name: 'Warga Baru', email, password: 'rahasia123', block_id: 'blk_c' },
    });
    assert.equal(registered.status, 201, JSON.stringify(registered.body));
    const me = await fresh.call('/api/auth/me');
    assert.equal(me.body.user.email, email);
    assert.equal(me.body.user.role, 'warga');
    assert.ok(me.body.unread_notifications >= 1);

    const bad = await makeClient().call('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'salah-sekali' },
    });
    assert.equal(bad.status, 401);
  });

  await check('validasi input barang & sanitasi', async () => {
    const invalid = await agus.call('/api/items', {
      method: 'POST',
      body: { name: 'x', category_id: 'cat_peralatan', description: 'pendek' },
    });
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body.error.details?.field);
  });

  if (goldenOutput && ownsServer) {
    await check('pembayaran Midtrans + webhook bertanda tangan valid', async () => {
      const sari = await login('sari@warga.id');
      const created = await agus.call('/api/items/itm_pemotong/requests', {
        method: 'POST',
        body: { start_date: start, end_date: end, note: 'Menyewa mesin potong rumput.' },
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const requestId = created.body.request.id;
      const approved = await sari.call(`/api/requests/${requestId}/approve`, { method: 'POST' });
      assert.equal(approved.status, 200, JSON.stringify(approved.body));

      mockMidtransSnap = true;
      const checkout = await agus.call(`/api/requests/${requestId}/payment`, { method: 'POST' });
      mockMidtransSnap = false;
      assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
      assert.equal(checkout.body.payment.amount, 15000);
      assert.equal(checkout.body.payment.status, 'pending');

      const payment = checkout.body.payment;
      const grossAmount = '15000.00';
      const signed = {
        order_id: payment.order_id,
        status_code: '200',
        gross_amount: grossAmount,
        transaction_status: 'settlement',
      };
      const signature = createHash('sha512')
        .update(`${signed.order_id}${signed.status_code}${signed.gross_amount}golden-test-server-key`)
        .digest('hex');
      const invalidSignature = await anonymous.call('/api/midtrans/notification', {
        method: 'POST',
        body: { ...signed, signature_key: '0'.repeat(128) },
      });
      assert.equal(invalidSignature.status, 403);

      const webhook = await anonymous.call('/api/midtrans/notification', {
        method: 'POST',
        body: { ...signed, signature_key: signature },
      });
      assert.equal(webhook.status, 200, JSON.stringify(webhook.body));
      const refreshed = await agus.call(`/api/requests/${requestId}/payment`);
      assert.equal(refreshed.body.payment.status, 'settlement');
      const returned = await sari.call(`/api/loans/${approved.body.loan_id}/return`, {
        method: 'POST',
      });
      assert.equal(returned.status, 200, JSON.stringify(returned.body));
      assert.equal(returned.body.loan.status, 'returned');
    });
  }

  console.log(`\n${passed} pemeriksaan lulus.\n`);
  if (goldenOutput) {
    await probeRouteInventory({ anonymous, borrower: agus, admin });
    const outputPath = path.isAbsolute(goldenOutput) ? goldenOutput : path.join(root, goldenOutput);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(
      outputPath,
      `${JSON.stringify({ schema: 1, scenario: 'node-api-acceptance-v1', entries: recorded }, null, 2)}\n`,
      'utf8',
    );
    console.log(`Golden master tersimpan: ${path.relative(root, outputPath)} (${recorded.length} request).`);
  }
} finally {
  globalThis.fetch = originalFetch;
  if (ownsServer) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await closeDb();
    await fs.rm(testDbPath, { recursive: true, force: true });
  }
}
