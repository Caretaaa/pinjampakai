# PinjamPakai — Perpustakaan Barang Warga

PinjamPakai adalah aplikasi web untuk meminjam dan berbagi barang antarwarga di lingkungan RT/RW atau perumahan. Warga dapat menawarkan barang yang jarang digunakan, mencari barang milik tetangga, dan mengajukan peminjaman dengan sistem antrean FIFO yang adil.

Aplikasi ini mendukung **SDG 11 (Kota dan Komunitas Berkelanjutan)** dan **SDG 12 (Konsumsi dan Produksi yang Bertanggung Jawab)**.

## Fitur Utama

- **Marketplace:** Cari dan filter barang berdasarkan kategori, kondisi, lokasi, dan ketersediaan.
- **Peminjaman:** Ajukan peminjaman, kelola permintaan, dan ikuti antrean FIFO.
- **Manajemen Barang:** Tambah, edit, unggah foto, dan atur ketersediaan barang.
- **Dashboard:** Statistik, riwayat, tenggat peminjaman, dan aktivitas pengguna.
- **Lokasi Terdekat:** Peta blok, pencarian rute, serta algoritma Dijkstra dan BFS.
- **Admin RT/RW:** Kelola pengguna, barang, kategori, laporan, dan pengaturan.
- **Autentikasi:** Sistem login dengan peran warga dan admin.
- **Tema:** Tampilan terang dan gelap.

## Teknologi

- Frontend: HTML, CSS, JavaScript (ES Modules)
- Backend: Node.js dan Express
- Database: PGlite atau PostgreSQL
- Penyimpanan foto: Local storage atau S3-compatible storage
- Struktur data: Tree, Queue, Linked List, Graph, dan Stack

## Mulai Menjalankan Aplikasi

Pastikan Node.js versi 20 atau lebih baru sudah terpasang.

```bash
git clone https://github.com/Caretaaa/pinjampakai.git
cd pinjampakai
npm install
```

Isi data demo (opsional):

```bash
npm run seed
```

Jalankan aplikasi:

```bash
npm start
```

Buka aplikasi di browser:

https://pinjampakai-delta.vercel.app/

## Akun Demo

Password untuk semua akun demo: `demo1234`

| Email | Peran |
|---|---|
| ratna@warga.id | Warga (pemilik barang) |
| agus@warga.id | Warga (peminjam) |
| admin@pinjampakai.id | Admin |
| Email | Peran | Catatan |
| --- | --- | --- |
| `ratna@warga.id` | warga (pemilik) | Punya barang & permintaan masuk |
| `agus@warga.id` | warga (peminjam) | Punya riwayat peminjaman |
| `admin@pinjampakai.id` | admin | Akses panel RT/RW |

Tombol demo di halaman masuk mengisi email & kata sandi otomatis.

## Backend Rust (migrasi bertahap)

Backend Node tetap memakai PGlite bila `DATABASE_URL` kosong. Binary Rust tidak
memiliki mode PGlite dan memerlukan server PostgreSQL; data lama
`.data/pglite` tidak disalin otomatis. Untuk PostgreSQL lokal:

```bash
docker compose up -d postgres
DATABASE_URL='postgresql://pinjampakai:pinjampakai@localhost:5432/pinjampakai_test?sslmode=disable' \
  cargo run --manifest-path rust/Cargo.toml
```

PowerShell:

```powershell
docker compose up -d postgres
$env:DATABASE_URL = 'postgresql://pinjampakai:pinjampakai@localhost:5432/pinjampakai_test?sslmode=disable'
cargo run --manifest-path rust/Cargo.toml
```

Saat start, Rust menjalankan migrasi SQLx dan mengisi akun demo hanya bila
tabel `users` kosong. `cargo run --manifest-path rust/Cargo.toml -- seed`
mengisi database kosong; `-- seed --reset` menghapus seluruh isi database lalu
membuat ulang data demo. Jangan gunakan `--reset` pada database warga.

Untuk memakai data PGlite lama, ekspor manual ke SQL dengan `pg_dump` WASM
PGlite (`@electric-sql/pglite-tools`), lalu impor dump ke PostgreSQL sebelum
menjalankan binary Rust. Untuk database PostgreSQL yang sudah ada, buat backup
custom dengan `pg_dump --format=custom --no-owner --file=pinjampakai.dump
"$DATABASE_URL"` dan pulihkan dengan `pg_restore --no-owner --no-privileges
--dbname="$DATABASE_URL" pinjampakai.dump`. Migrasi Rust mempertahankan tabel
dan baris yang sudah ada; ia tidak mengimpor `.data/pglite` dengan sendirinya.

## Perintah

```bash
npm start       # Menjalankan aplikasi
npm run dev     # Menjalankan dengan auto-reload
npm run seed    # Mengisi ulang data demo
npm test        # Menjalankan unit test
npm run test:api # Menjalankan API test
npm run test:ui  # Menjalankan UI test
```

## Konfigurasi

Salin file `.env.example` menjadi `.env` untuk mengatur konfigurasi aplikasi.

Secara default, aplikasi menggunakan PGlite sehingga tidak membutuhkan database server tambahan. Jika `DATABASE_URL` diisi, aplikasi akan menggunakan PostgreSQL seperti Supabase atau Neon.

## Struktur Project

```text
public/       Frontend aplikasi
server/       Backend, API, database, dan struktur data
test/         Unit test dan integrasi
scripts/      Script pengujian dan seed
docs/         Dokumentasi instalasi, API, dan database
```
Salin `.env.example` menjadi `.env`. Variabel penting:

- `DATABASE_URL` — kosong = PGlite; diisi = PostgreSQL/Supabase/Neon.
- `JWT_SECRET` — wajib diganti di production.
- `PORT`, `NODE_ENV`, `JWT_EXPIRES_IN`.
- `ADMIN_REGISTRATION_CODE` — kode untuk registrasi admin.
- `UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, `PGLITE_PATH`, `PG_POOL_MAX`, `DEMO_MODE`.

Dokumen detail ada di [`docs/`](docs/):

- [`docs/installation.md`](docs/installation.md) — instalasi & database
- [`docs/schema.md`](docs/schema.md) — skema PostgreSQL
- [`docs/api.md`](docs/api.md) — referensi REST API
- [`docs/run.md`](docs/run.md) — menjalankan, testing, deployment

## Arsitektur singkat

```
public/
  index.html            SPA shell
  css/                  tokens → base → layout → components → pages
  js/core/              dom, icons, format, api, store, router
  js/components/        header/nav, ui, item card, charts, calendar, dash shell
  js/pages/             marketplace, detail, form, dashboard, antrean, nearby,
                        history, my-items, my-requests, categories, auth,
                        admin, help, structures, 404
  assets/               logo, favicon, empty & fallback illustrations
server/
  index.js              entry point
  app.js                Express + keamanan + routing
  config.js             env config
  db/                   schema.sql, driver PGlite/Postgres, seed
  structures/           Tree, Queue, LinkedList, Graph, Stack, recursion
  services/             logika bisnis + transaksi
  routes/               /api endpoint
  middleware/           auth, upload, security, error
test/, scripts/         unit test, API test, UI test, seed
```

Frontend adalah ES-module vanilla tanpa framework. Router hash memuat halaman
secara lazy; header/footer dirender sekali, hanya `<main>` yang diganti. Data
pengguna ditulis dengan `textContent` (bukan `innerHTML`). Sesi memakai bearer
token di `sessionStorage` per tab, dan CSRF dijaga lewat pemeriksaan same-origin.

## Lisensi

Proyek demo komunitas yang bebas digunakan dan dimodifikasi.
