# PinjamPakai — Perpustakaan Barang Warga

Aplikasi web pinjam-meminjam barang untuk komunitas RT/RW/perumahan. Warga bisa
memasang barang yang jarang dipakai (bor, tenda, projector, perkakas), mencari
barang tetangga, mengajukan peminjaman, dan mengikuti antrean FIFO yang adil.
Mendukung SDG 12 (konsumsi & produksi bertanggung jawab) dan SDG 11 (komunitas
berkelanjutan).

> **Demo siap jalan tanpa database server.** Secara default backend memakai
> PGlite — PostgreSQL sungguhan yang berjalan sebagai WASM di dalam proses Node.
> Jika `DATABASE_URL` diisi, aplikasi otomatis beralih ke `pg` Pool
> (kompatibel Supabase / Neon / PostgreSQL mana pun) dengan skema SQL yang sama.
>
> Foto unggahan juga bisa disimpan di **Neon Storage / S3-compatible** cukup
> dengan mengisi variabel `AWS_*` + `S3_BUCKET`; jika kosong, foto disimpan di
> `public/uploads`. Karena bucket bersifat privat, foto disajikan lewat proxy
> `/api/uploads/storage/<key>` (tanpa ACL publik dan tanpa URL presigned yang
> kedaluwarsa).

## Fitur utama

| Area | Yang bisa dilakukan |
| --- | --- |
| Marketplace | Hero, pencarian, chip kategori, filter (kategori, status, kondisi, blok, jarak, tanggal), 4 bagian kurasi, kartu foto besar |
| Detail barang | Galeri, pemilik, aturan, deposit, kalender ketersediaan, permintaan pinjam, permintaan kontak privacy, laporan, kontrol pemilik |
| Pasang/ubah barang | Upload 3–6 foto (multipart), pratinjau langsung, validasi, kategori daun, jeda/aktifkan listing |
| Dashboard | Statistik, grafik 6 bulan, kategori rekursif, tenggat, panel pemilik & peminjam, persetujuan, undo |
| Antrean | Posisi FIFO, status `waiting → next → ready`, konfirmasi serah terima oleh pemilik, notifikasi |
| Terdekat | Graph blok berbobot, Dijkstra, BFS, peta SVG, rute terpendek, jarak meter |
| Riwayat | Filter status, detail pinjaman, ekspor CSV |
| Admin RT | Verifikasi/modifikasi barang, pengguna, kategori, blok & sisi graph, laporan, log audit, pengaturan, undo |
| Lainnya | Auth (3 peran), RBAC, atur ulang kata sandi, wishlist lokal, theme terang/gelap, bantuan/FAQ, struktur data, 404 |

## Tema & tampilan

Tampilan mengikuti dua paleta lengkap:

- **Terang** — latar `#fbfcf9`, sidebar/permukaan sekunder `#f5df89`,
  aksen `#ca3648`, teks `#2e1968`.
- **Gelap** — latar `#000303`, sidebar/permukaan sekunder `#407263`,
  aksen `#c88964`, teks `#f7f1bf`.

Tombol Sun/Moon ada di sidebar desktop, header (tablet/mobile), drawer, dan
halaman masuk. Perpindahan instan (tanpa reload), tersimpan di `localStorage`,
transisi 220 ms, dan berlaku untuk seluruh halaman, modal, dropdown, dan
formulir. Sidebar marketplace desktop lebar 368 px berisi pencarian, navigasi
berikon Lucide, lokasi, kategori, wishlist, dan tombol **Pasang barang**.


## Struktur data yang benar-benar dipakai

| Struktur | Implementasi | Dipakai untuk |
| --- | --- | --- |
| Tree + rekursi | `server/structures/categoryTree.js`, `recursive.js` | Kategori bertingkat; pencarian induk mencakup turunan; hitung jumlah barang rekursif |
| Queue (FIFO) | `server/structures/queue.js` | Antrean peminjaman; `syncQueue` merapikan posisi setelah pembatalan/pengembalian |
| Singly linked list | `server/structures/linkedList.js` | Daftar barang tersedia di halaman struktur data (node → next) |
| Weighted graph | `server/structures/graph.js` | Blok sebagai simpul, jalur meter sebagai bobot; Dijkstra + BFS |
| Stack (LIFO) | `server/structures/stack.js` | Undo aksi aman; aksi dibangun dari tabel `actions`, audit tetap utuh |

Lihat `/struktur` di aplikasi untuk visualisasi data langsung dari database.

## Mulai cepat

Butuh Node.js ≥ 20.

```bash
cd pinjampakai
npm install
npm run seed        # opsional: reset + isi data demo
npm start           # http://localhost:3000
```

Port default 3000. Untuk port lain:

```bash
PORT=3100 npm start
```

Buka `http://localhost:3100/`.

### Akun demo

Kata sandi untuk semua akun demo: **`demo1234`**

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
npm start        # jalankan server
npm run dev      # jalankan dengan auto-reload (node --watch)
npm run seed     # reset + isi ulang data demo
npm test         # unit test struktur data (8 test)
npm run test:api # integrasi REST end-to-end (23 pemeriksaan)
npm run test:ui  # pemeriksaan UI via Chromium (butuh puppeteer-core + chromium)
```

`test:ui` memakai Chromium di `/usr/bin/chromium`; ubah `executablePath` pada
`scripts/ui-check*.mjs` bila beda.

## Konfigurasi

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

Dibuat sebagai proyek demo komunitas. Bebas dipakai dan dimodifikasi.
