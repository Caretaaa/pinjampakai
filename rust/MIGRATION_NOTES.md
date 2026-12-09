# Catatan Migrasi PinjamPakai

Catatan ini dimulai pada Fase 0. Inventaris di bawah mencatat status migrasi per route.

## Fase 1 — Kerangka & infrastruktur (selesai)

- Crate binary `rust/` menyiapkan konfigurasi semua variabel `.env.example`, validasi secret production, error JSON bersama, tracing, listener Axum, graceful shutdown dengan batas 8 detik setelah sinyal, `/api/health`, static `public/`, `/uploads`, fallback SPA, batas body 1 MiB, security headers/CSP, same-origin, dan rate limit auth.
- Tes Fase 1: 9 lulus, 0 gagal. `cargo fmt --check` dan `cargo clippy -- -D warnings` lulus. Smoke test HTTP nyata menjawab `/api/health` sebelum dan setelah 9 detik.
- Crate yang dipakai: `axum` untuk routing HTTP dan JSON; `tokio` untuk runtime, listener dan sinyal; `tower-http` untuk static files dan tracing; `tower` untuk komposisi/tes service; `serde` dan `serde_json` untuk JSON; `chrono` untuk timestamp health; `dotenvy` untuk konfigurasi `.env`; `tracing` dan `tracing-subscriber` untuk logging.
- Keputusan port: `AuthRateLimiter` berbagi bucket IP antar-rute auth, mengikuti perilaku Node; hitungan lintas-rute dan batas berbeda per rute tetap merupakan keanehan yang menunggu keputusan pengguna.
- Git belum tersedia sebagai repository valid di workspace (`.git` kosong/read-only), jadi branch dan commit Fase 1 tidak dapat dibuat.

## Fase 2 — Database & migrasi (implementasi, tes PostgreSQL menunggu)

- Skema Node disalin tanpa mengubah DDL ke `rust/migrations/0001_baseline.sql`; semua tabel dan indeks dibuat dengan pola `IF NOT EXISTS`. Migrasi memuat update panel notifikasi dan backfill `handover_status` untuk permintaan approved yang masih pending.
- SQLx memakai PostgreSQL saja, koneksi pool, migrasi tertanam, dan `VerifyFull` untuk koneksi remote. TLS tanpa verifikasi hanya diizinkan untuk loopback development eksplisit (`sslmode=disable`).
- Seed demo disimpan sebagai snapshot JSON dari `server/db/seed-data.js`: 19 pengguna, 21 barang, 29 kategori, 19 permintaan, dan 11 pinjaman. Seed transaksional mempertahankan password `demo1234` dengan bcrypt cost 10. Startup seed otomatis saat tabel `users` kosong; reset hanya melalui `seed --reset`.
- `docker-compose.yml`, README, panduan instalasi, `.env.example`, dan panduan run menjelaskan PostgreSQL lokal/hosted, TLS, backup, reset, serta ekspor manual PGlite menggunakan `@electric-sql/pglite-tools`.
- Alasan crate Fase 2: `sqlx` menjalankan query PostgreSQL mentah, pool, TLS rustls, dan migrasi idempoten; `bcrypt` membuat hash demo yang dipakai oleh seed dan auth fase berikutnya.
- Verifikasi lokal: `cargo fmt --check` lulus; `cargo test` lulus 11/11 tes yang berjalan dengan 2 PostgreSQL integration tests diabaikan; `cargo clippy --all-targets -- -D warnings` lulus; `npm test` lulus 9/9. Hash SHA-256 `schema.sql` dan baseline migration sama, dan jumlah record snapshot seed cocok dengan sumber Node.
- Dua PostgreSQL integration tests sudah disiapkan tetapi belum dapat dijalankan karena Docker dan PostgreSQL tidak tersedia di lingkungan ini. Server disposable sementara juga gagal mengambil arsip PostgreSQL dari sumber unduhan.
- **Menunggu verifikasi:** `docker compose up -d postgres`, lalu set `TEST_DATABASE_URL` ke database `pinjampakai_test` dan jalankan `cargo test -- --ignored` dari direktori `rust`.
- Keputusan yang diminta prompt: apakah perlu mode SQLite sebagai pengganti demo tanpa server? Belum diimplementasikan.

## Fase 3 — Struktur data (selesai)

- Enam modul JavaScript telah dipindah ke `rust/src/structures/`: pohon kategori, helper rekursif, queue FIFO berindeks kepala, singly linked list, weighted graph dengan BFS dan Dijkstra, serta activity stack LIFO. Konversi tree nested/flat dan ringkasan kategori juga tersedia untuk kebutuhan endpoint berikutnya; belum ada HTTP route yang ditambahkan.
- Tes Rust mem-port perilaku dari `test/structures.test.js` dan menambah kondisi antrean kosong, penghapusan setelah dequeue, kategori dengan parent tidak dikenal/self-reference/siklus, ketersediaan default, serta graph terputus. Input cyclic parent dinormalisasi menjadi root agar traversal berhenti dan data tetap terlihat.
- Verifikasi Fase 3: `cargo test --offline` lulus 20, gagal 0, dengan 2 tes PostgreSQL Fase 2 diabaikan karena `TEST_DATABASE_URL` belum tersedia; `cargo fmt --all -- --check` lulus; `cargo clippy --all-targets --offline -- -D warnings` lulus; `npm test` lulus 9/9.
- Database tidak diperlukan untuk modul Fase 3. Tes PostgreSQL Fase 2 tetap tertunda dan harus dijalankan terhadap database disposable sebelum verifikasi database dianggap lengkap.

## Fase 4 — Auth & profil (implementasi; verifikasi PostgreSQL menunggu)

- Delapan method/path `/api/auth/*` diimplementasikan di `rust/src/routes/auth.rs`: register, login, forgot/reset password, logout, GET/PATCH me, dan demo accounts. Service auth menangani lookup pengguna, private view, validasi, bcrypt cost 10, JWT HS256, token reset SHA-256 sekali pakai, dan update profil.
- Middleware bearer token sekarang melampirkan hanya pengguna aktif. Token invalid/kedaluwarsa dan akun suspended menjadi tamu; route PATCH me memakai pesan `UNAUTHORIZED` yang sama dengan Node. `requireAdmin` tersedia untuk route fase selanjutnya.
- Helper `notify`, `record_audit`, dan `push_action` menggunakan SQLx executor sehingga dapat dipanggil lewat koneksi pool atau transaksi. Register serta reset password menulis efek audit/notifikasi dalam transaksi yang sama dengan perubahan pengguna.
- Crate baru: `jsonwebtoken` 12.0.0 untuk JWT HS256 interoperabel dengan `jsonwebtoken` Node; `rand` 0.10.4 dengan system RNG untuk ID/token acak kriptografis; `sha2` 0.11.3 untuk menyimpan hash token reset. Versi dan API dicocokkan dengan dokumentasi crate saat ini.
- Verifikasi lokal: `cargo test --offline` lulus 26, gagal 0, 3 tes PostgreSQL diabaikan; tes Rust memverifikasi token Node dan Node memverifikasi token Rust, hash bcryptjs `$2a$`/`$2b$`, expiry JWT, validasi, middleware tamu, cookie logout, dan error JSON rusak. `cargo fmt --all -- --check` dan `cargo clippy --all-targets --offline -- -D warnings` lulus; `npm test` lulus 9/9.
- Tes integrasi auth yang mencakup register/login/profil/reset/audit/notifikasi telah ditambahkan dengan schema disposable, tetapi belum dijalankan: Docker tidak tersedia, port localhost 5432 tidak menerima koneksi, dan `TEST_DATABASE_URL` tidak diset. Tes itu perlu dijalankan memakai `cargo test -- --ignored` dengan database test disposable.
- Belum ada endpoint notifikasi atau audit publik di fase ini; helper internal tersedia untuk dipakai rute fase berikutnya. Route non-auth tetap belum dimigrasikan.

## Fase 5 — Katalog baca (implementasi, PostgreSQL belum terverifikasi)

- Ditambahkan route baca katalog: kategori dan item per kategori, blok, ringkasan komunitas, nearby, overview struktur data, daftar/detail barang, dan antrean barang.
- Daftar barang mendukung search, kategori id/slug termasuk keturunan, status, kondisi, blok, rentang tanggal ketersediaan, jarak maksimum, tiga sort, dan pagination. Field alamat pengambilan hanya muncul untuk pemilik/admin.
- Detail barang memperbarui view_count dan menyertakan pinjaman aktif, antrean, dan item serupa. Route antrean mengembalikan ringkasan barang, estimasi tersedia, hak kelola, dan data publik pengguna.
- Verifikasi lokal terakhir: cargo test --offline lulus 26, gagal 0; 4 tes PostgreSQL diabaikan. Clippy --all-targets dengan -D warnings lulus; npm test lulus 9/9.
- Tes integrasi katalog telah ditambahkan dengan schema sementara dan memeriksa bentuk response serta field privat. Fase ini tetap terbuka sampai tes tersebut dijalankan pada database PostgreSQL disposable dan hasil endpoint dicocokkan dengan Node.

## Baseline Fase 0

- `npm test`: 9 tes lulus setelah skrip diarahkan ke `test/*.test.js`.
- `npm run test:api`: 23 pemeriksaan lulus dengan PGlite memori dan database demo baru.
- API test menerima `BASE_URL` untuk menjalankan pemeriksaan terhadap server eksternal. Tanpa `BASE_URL`, skrip menjalankan server Node lokal.
- `npm run test:golden`: 24 pemeriksaan sukses/gagal; merekam respons ternormalisasi untuk 152 request, termasuk probe pada 81/81 handler. Alur pembayaran memakai Snap tiruan, menguji signature webhook salah serta benar, lalu mencatat pengembalian. Skenario mencakup akun warga, pemilik, dan admin.
- Probe inventaris memakai konteks publik/login/admin untuk GET. Mutasi terlindungi dipanggil tanpa token agar probe tidak mengubah data; keberhasilan mutasi dicakup oleh skenario API yang ada, belum tiap endpoint mutasi secara individual.
- Normalisasi golden master menyamarkan token, order ID, ID acak, timestamp, dan tanggal relatif.
- Tes lokal memakai `PGLITE_MEMORY=true`; mode PGlite berbasis direktori abort saat initdb di Node 22 pada Windows yang digunakan untuk baseline ini.
- `.data/test-pg` telah ada sebelum pekerjaan dimulai. Baseline tidak menghapus atau memodifikasi direktori tersebut.

## Inventaris endpoint

Sumber: semua deklarasi handler di `server/routes/*.js` dan `/api/health` di `server/app.js`. Jumlah: 80 handler rute + health = 81.

| Method | Path | Peran | File Node | Status port |
|---|---|---|---|---|
| GET | `/api/admin/blocks` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| POST | `/api/admin/blocks` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| DELETE | `/api/admin/blocks/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| PATCH | `/api/admin/blocks/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/categories` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| POST | `/api/admin/categories` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| DELETE | `/api/admin/categories/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| PATCH | `/api/admin/categories/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/edges` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| POST | `/api/admin/edges` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| DELETE | `/api/admin/edges/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/items` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| DELETE | `/api/admin/items/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| POST | `/api/admin/items/:id/moderate` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/late` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/logs` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/overview` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/reports` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| PATCH | `/api/admin/reports/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/settings` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| PATCH | `/api/admin/settings` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| POST | `/api/admin/undo` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/admin/users` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| PATCH | `/api/admin/users/:id` | admin | `server/routes/admin.js` | Belum dimigrasikan |
| GET | `/api/auth/demo-accounts` | publik | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| POST | `/api/auth/forgot-password` | publik | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| POST | `/api/auth/login` | publik | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| POST | `/api/auth/logout` | publik | `server/routes/auth.js` | Rust diimplementasikan |
| GET | `/api/auth/me` | publik/login | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| PATCH | `/api/auth/me` | login | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| POST | `/api/auth/register` | publik | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| POST | `/api/auth/reset-password` | publik | `server/routes/auth.js` | Rust diimplementasikan; tes PostgreSQL menunggu |
| GET | `/api/blocks` | publik | `server/routes/community.js` | Belum dimigrasikan |
| GET | `/api/categories` | publik | `server/routes/community.js` | Belum dimigrasikan |
| GET | `/api/categories/:id/items` | publik | `server/routes/community.js` | Belum dimigrasikan |
| GET | `/api/community` | publik | `server/routes/community.js` | Belum dimigrasikan |
| GET | `/api/nearby` | publik/login | `server/routes/community.js` | Belum dimigrasikan |
| GET | `/api/structures` | publik/login | `server/routes/community.js` | Belum dimigrasikan |
| GET | `/api/contacts` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/contacts/:id/respond` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/dashboard/borrower` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/dashboard/deadlines` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/dashboard/owner` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/dashboard/summary` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/history` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/inbox` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/inbox/:requestId` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/inbox/:requestId` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/items` | publik/login | `server/routes/items.js` | Belum dimigrasikan |
| POST | `/api/items` | login | `server/routes/items.js` | Belum dimigrasikan |
| GET | `/api/items/mine` | login | `server/routes/items.js` | Belum dimigrasikan |
| GET | `/api/items/:id` | publik/login | `server/routes/items.js` | Belum dimigrasikan |
| PATCH | `/api/items/:id` | login | `server/routes/items.js` | Belum dimigrasikan |
| DELETE | `/api/items/:id` | login | `server/routes/items.js` | Belum dimigrasikan |
| POST | `/api/items/:id/contact` | login | `server/routes/items.js` | Belum dimigrasikan |
| GET | `/api/items/:id/queue` | publik/login | `server/routes/items.js` | Belum dimigrasikan |
| POST | `/api/items/:id/requests` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| GET | `/api/loans/:id` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| POST | `/api/loans/:id/return` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| POST | `/api/midtrans/notification` | publik + signature | `server/routes/payments.js` | Belum dimigrasikan |
| GET | `/api/notifications` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/notifications/:id/read` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/notifications/read-all` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/notifications/unread-count` | login | `server/routes/me.js` | Belum dimigrasikan |
| GET | `/api/payments/order/:orderId` | login | `server/routes/payments.js` | Belum dimigrasikan |
| GET | `/api/queue/item/:itemId` | publik/login | `server/routes/transactions.js` | Belum dimigrasikan |
| GET | `/api/queue/mine` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| POST | `/api/reports` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/requests/:id/approve` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| POST | `/api/requests/:id/cancel` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| POST | `/api/requests/:id/confirm` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| GET | `/api/requests/:id/payment` | login | `server/routes/payments.js` | Belum dimigrasikan |
| POST | `/api/requests/:id/payment` | login | `server/routes/payments.js` | Belum dimigrasikan |
| POST | `/api/requests/:id/reject` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| GET | `/api/requests/incoming` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| GET | `/api/requests/mine` | login | `server/routes/transactions.js` | Belum dimigrasikan |
| GET | `/api/undo` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/undo` | login | `server/routes/me.js` | Belum dimigrasikan |
| POST | `/api/uploads/photos` | login | `server/routes/uploads.js` | Belum dimigrasikan |
| GET | `/api/uploads/storage/*` | publik | `server/routes/uploads.js` | Belum dimigrasikan |
| GET | `/api/health` | publik | `server/app.js` | Belum dimigrasikan |

## Keanehan dan pertanyaan

- `server/middleware/security.js`: seluruh rute auth berbagi satu `Map` pembatas laju dengan kunci IP, sementara setiap rute memiliki `max` yang berbeda (register 20, login 30, forgot 10, reset 10 per 10 menit). Prompt meminta perilaku ini dipertahankan. **Menunggu jawaban:** apakah hitungan tetap berbagi antar-rute atau dipisah saat migrasi?
- `scripts/api-test.js` sebelumnya mengharapkan `items_owned === 2`, padahal seed memberi Ratna tiga barang (`itm_bor`, `itm_vacuum`, `itm_blender`). Ekspektasi tes diselaraskan ke data Node; kode produk tidak diubah.
- Di lingkungan ini `.git` berupa direktori kosong, sehingga branch `rust-migration` dan commit fase tidak dapat dibuat. Tidak ada `.env` yang dibaca atau dicetak.

## Status migrasi lanjutan (2026-12-07)

- Fase katalog, barang/upload lokal, transaksi/antrian, pembayaran Midtrans, dashboard, notifikasi, kontak, inbox, laporan, sebagian besar API admin, dan undo aksi barang sudah tersedia di backend Rust.
- Frontend dan backend Node tetap dipertahankan. Rust menjadi backend yang dapat dipilih dengan `DATABASE_URL` PostgreSQL; bila variabel itu kosong, Rust keluar dengan pesan konfigurasi yang jelas.
- Verifikasi lokal terkini: Rust `cargo test --offline` lulus 29, gagal 0, 7 integrasi PostgreSQL diabaikan; Clippy `-D warnings`, `cargo fmt --check`, dan `cargo build --release --offline` lulus. `npm test` lulus 9/9.
- Integrasi DB belum dijalankan karena belum tersedia database tes atau `TEST_DATABASE_URL`. Jalankan tes terabaikan hanya pada database kosong/disposable: `cargo test -- --ignored` dari folder `rust`.
- Batas parity yang masih ada: penyimpanan S3/Neon Storage di Rust belum diimplementasikan (gunakan penyimpanan lokal dengan variabel S3 kosong); analitik grafik bulanan/kategori dashboard belum dipindahkan; undo saat ini mendukung aksi barang saja; Midtrans memerlukan server key dan `curl` di host.

