# Skema database

Sumber kebenaran: [`server/db/schema.sql`](../server/db/schema.sql). Sama
persisnya untuk PGlite dan PostgreSQL/Supabase/Neon.

## Konvensi

- ID berupa `TEXT` dengan prefix (`usr_`, `itm_`, `req_`, `que_`, `lon_`, dst.).
- Timestamp disimpan sebagai **TEXT ISO-8601**, tanggal sebagai `TEXT`
  `YYYY-MM-DD` — menghindari pergeseran zona waktu antara browser & server.
- Foto dan metadata disimpan sebagai `JSONB`.
- FK eksplisit dengan `ON DELETE CASCADE` untuk data turunan (antrean,
  notifikasi), `SET NULL` untuk kategori induk.

## Tabel

| Tabel | Isi | Relasi penting |
| --- | --- | --- |
| `blocks` | Blok RT/RW + RT/RW, deskripsi | induk `users`, `items`, `block_edges` |
| `block_edges` | Sisi graph: `from_block`, `to_block`, `meters` | → `blocks` |
| `users` | Akun, hash kata sandi, peran (`warga`/`admin`), blok, rating, status | → `blocks` |
| `categories` | Kategori bertingkat (`parent_id`), slug, ikon, urutan | self-reference |
| `items` | Barang: pemilik, kategori, blok, kondisi, harga, foto, status | → `users`, `categories`, `blocks` |
| `borrow_requests` | Pengajuan: tanggal, status, catatan, alasan tolak | → `items`, `users` |
| `queue_entries` | Antrean FIFO: `position`, status, waktu gabung | → `items`, `borrow_requests`, `users` |
| `loans` | Pinjaman aktif/selesai, keterlambatan | → `items`, `users` |
| `notifications` | Notifikasi warga + tautan | → `users` |
| `audit_logs` | Jejak aksi permanen (actor, entity, metadata JSONB) | actor → `users` (boleh null) |
| `actions` | Tumpukan undo (LIFO): `undoable`, `undone`, payload JSONB | actor → `users` |
| `contact_requests` | Permintaan kontak; nomor baru tampil setelah disetujui | → `items`, `users` |
| `reports` | Laporan warga (item/user), status `open/resolved/dismissed` | reporter → `users` |
| `settings` | Konfigurasi komunitas (key → JSONB value) | — |
| `password_resets` | Hash token reset, kedaluwarsa 30 menit, sekali pakai | → `users` |

## Status & transisi

### Barang

```
availability: available | borrowed | inactive
moderation:   pending   | active   | blocked | deleted
```

- `available` → `borrowed` saat admin/pemilik menyetujui permintaan.
- `borrowed` → `available` saat dikembalikan (atau `ready` jika ada antrean).
- `inactive` = listing dijeda pemilik (tidak bisa dipinjam, masih bisa diubah).
- `available_now` pada API create/update mengontrol `available ⇄ inactive`;
  diblokir bila ada pinjaman aktif.

### Permintaan & antrean

```
pending → approved → (loan aktif) → completed
       ↘ rejected
queued → next → ready → approved
 waiting/next/ready → cancelled  (posisi antrean dirapikan)
```

- `createRequest`: jika ada pinjaman aktif **atau** antrean terbuka → status
  `queued` + entri `queue_entries` di posisi `MAX(position)+1`.
- `syncQueue`: merapikan posisi menjadi 1..n setelah pembatalan/konfirmasi.
- `returnLoan`: pinjaman aktif ditutup; head antrean menjadi `ready`
  ("siap diambil"), bukan langsung pinjaman aktif.
- `confirmNext`: pemilik mengonfirmasi serah terima → pinjaman baru dibuat.

## Indeks & integritas

- `uniq_active_loan_per_item` — **index parsial unik** pada
  `loans(item_id) WHERE status = 'active'` → mencegah double booking.
- Indeks pada `items(category_id, owner_id, block_id, availability)`,
  `borrow_requests(item_id,status)`, `queue_entries(item_id,status,position)`,
  `audit_logs(created_at DESC)`, `actions(created_at)`.
- Cek `CHECK` untuk peran, status, kondisi, durasi 1–30 hari, deposit ≥ 0,
  bobot graph > 0.
- `bcryptjs` untuk kata sandi; JWT ditandatangani dan dikirim lewat cookie
  `httpOnly` `SameSite=Lax` (secure saat production).

## Transaksi

Operasi multi-tabel dibungkus `transaction()`:

- persetujuan pinjaman + update status barang + audit + notifikasi,
- pembatalan & penyesuaian antrean,
- pengembalian + promosi antrean,
- create/update/delete barang + `actions` + `audit_logs`,
- undo (dibungkus transaksi; state undo dibaca **setelah commit**).

## Data demo

Seed (`server/db/seed-data.js`) menghasilkan: 19 pengguna (17 warga + 2 admin),
18 barang, 6 blok, 25 kategori, 11 pinjaman, 18 permintaan, 3 antrean aktif,
notifikasi, log audit, laporan, dan pengaturan. Tanggal dihitung relatif terhadap
hari ini agar tenggat & keterlambatan selalu realistis.
