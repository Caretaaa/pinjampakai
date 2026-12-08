# REST API

Prefix: **`/api`**. Semua respons bertipe JSON. Error berbentuk:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "…", "details": { "field": "…" } } }
```

Autentikasi memakai cookie `pp_session` (`httpOnly`, `SameSite=Lax`). Kirim
`credentials: 'same-origin'` bila memanggil dari JS. CSRF dijaga dengan
pemeriksaan origin untuk mutation.

## Publik

| Method | Endpoint | Keterangan |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/auth/me` | Sesi + blok + info komunitas (tetap tersedia untuk tamu) |
| GET | `/api/categories` | Pohon kategori + daftar datar, sudah termasuk hitungan rekursif |
| GET | `/api/categories/:id/items` | Barang dalam kategori & turunannya |
| GET | `/api/blocks` | Daftar blok |
| GET | `/api/community` | Nama komunitas, blok, statistik |
| GET | `/api/nearby?block_id=&category=&limit=` | Graph, jarak Dijkstra, barang terdekat |
| GET | `/api/structures` | Kondisi live Tree/LinkedList/Queue/Graph/Stack |
| GET | `/api/items` | Katalog (lihat filter di bawah) |
| GET | `/api/items/:id` | Detail + pinjaman aktif + antrean + barang serupa |
| GET | `/api/items/:id/queue` | Antrean barang (publik) |

### Filter `GET /api/items`

`q`, `category` (id/slug, termasuk turunan), `status`
(`available|borrowed`), `condition`, `block`, `max_distance` (meter),
`available_from`, `available_to`, `sort` (`newest|popular|nearest`),
`page`, `limit` (1–48).

Respons: `{ items, total, page, limit, has_more, applied }`.

## Autentikasi

| Method | Endpoint | Peran |
| --- | --- | --- |
| POST | `/api/auth/register` | tamu |
| POST | `/api/auth/login` | tamu |
| POST | `/api/auth/forgot-password` | tamu | `{ email }` → kode reset 30 menit (demo mengembalikan `dev_token`) |
| POST | `/api/auth/reset-password` | tamu | `{ token, password }` → ganti kata sandi |
| POST | `/api/auth/logout` | semua |
| PATCH | `/api/auth/me` | semua |
| GET | `/api/auth/demo-accounts` | tamu (bisa dimatikan) |

Registrasi admin membutuhkan `role: 'admin'` + `admin_code` sesuai
`ADMIN_REGISTRATION_CODE`.

## Warga (perlu login)

| Method | Endpoint | Keterangan |
| --- | --- | --- |
| GET/POST | `/api/items` / `/api/items` | Pasang barang |
| GET/PATCH/DELETE | `/api/items/:id` | Lihat/ubah/hapus (pemilik atau admin) |
| GET | `/api/items/mine` | Barang milik sendiri |
| POST | `/api/items/:id/requests` | Ajukan pinjam `{ start_date, end_date, note }` |
| POST | `/api/items/:id/contact` | Minta kontak `{ message }` |
| POST | `/api/uploads/photos` | `multipart/form-data`, field `photos`, maks. 6; mengembalikan URL `/uploads/...` (lokal) atau `/api/uploads/storage/...` (S3) |
| GET | `/api/uploads/storage/<key>` | Proxy publik untuk foto privat di S3 (tanpa auth) |
| GET | `/api/requests/mine` | Permintaan sendiri |
| GET | `/api/requests/incoming` | Permintaan ke barang sendiri |
| POST | `/api/requests/:id/approve` | Setujui → buat pinjaman aktif |
| POST | `/api/requests/:id/reject` | Tolak `{ reason }` |
| POST | `/api/requests/:id/cancel` | Batalkan (antrean dirapikan) |
| POST | `/api/requests/:id/confirm` | Konfirmasi serah terima head antrean |
| GET | `/api/queue/mine` | Antrean sendiri |
| GET | `/api/queue/item/:itemId` | Antrean suatu barang |
| POST | `/api/loans/:id/return` | Tandai kembali |
| GET | `/api/loans/:id` | Detail pinjaman |
| GET | `/api/dashboard/summary` | Statistik + grafik + undo state |
| GET | `/api/dashboard/owner` | Panel pemilik |
| GET | `/api/dashboard/borrower` | Panel peminjam |
| GET | `/api/dashboard/deadlines` | Tenggat 7 hari |
| GET | `/api/history?filter=` | `all|completed|active|cancelled|late|rejected` |
| GET/POST | `/api/notifications`, `/api/notifications/:id/read`, `/read-all` | Notifikasi |
| GET | `/api/contacts` | Riwayat kontak (nomor hanya setelah disetujui) |
| POST | `/api/contacts/:id/respond` | Terima/tolak kontak (pemilik) |
| POST | `/api/reports` | Laporan `{ target_type, target_id, reason, details }` |
| GET | `/api/undo` | State tumpukan undo |
| POST | `/api/undo` | Batalkan aksi LIFO teratas milik sendiri |

## Admin (perlu peran `admin`)

| Method | Endpoint | Keterangan |
| --- | --- | --- |
| GET | `/api/admin/overview` | Statistik, pertumbuhan, moderasi, log |
| GET/PATCH | `/api/admin/users`, `/api/admin/users/:id` | Kelola peran & status |
| GET | `/api/admin/items` | Semua barang (`status`, `q`) |
| POST | `/api/admin/items/:id/moderate` | `verify|unverify|block|unblock` |
| DELETE | `/api/admin/items/:id` | Hapus barang |
| GET/POST/PATCH/DELETE | `/api/admin/categories` | Kelola pohon kategori |
| GET/POST/PATCH/DELETE | `/api/admin/blocks` | Kelola blok |
| GET/POST/DELETE | `/api/admin/edges` | Kelola sisi graph berbobot |
| GET/PATCH | `/api/admin/reports` | Laporan + penyelesaian |
| GET | `/api/admin/logs` | Audit log (`limit`, `offset`) |
| GET/PATCH | `/api/admin/settings` | Pengaturan komunitas |
| GET | `/api/admin/late` | Pengawasan pinjaman telat |
| POST | `/api/admin/undo` | Undo lintas warga (LIFO) |

## Keamanan

- Validasi input di server untuk semua field (panjang, tipe, format tanggal,
  batas URL foto).
- Sanitasi: teks pengguna dirender lewat `textContent`; tidak ada `innerHTML`
  untuk data API.
- Privasi: email/telepon/alamat tidak pernah masuk payload publik. Nomor hanya
  dibagikan lewat `contact_requests` yang disetujui pemilik.
- Proteksi: double booking dicegah index unik; pemilik tidak bisa menyetujui
  barang yang sedang dipinjam; peran dicek di middleware.
- Audit: setiap aksi penting tercatat; undo hanya untuk aksi aman dan bersifat
  LIFO (terbaru lebih dulu).
