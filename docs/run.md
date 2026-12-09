# Menjalankan, menguji, dan deployment

## Menjalankan aplikasi

```bash
npm install
npm run seed      # hanya pertama kali / untuk reset data demo
npm start         # http://localhost:3000
```

Mode pengembangan dengan auto-reload server:

```bash
npm run dev
```

## Pembayaran Midtrans

Isi `MIDTRANS_SERVER_KEY` di `.env` dengan **Server Key** Midtrans. Kunci
sandbox yang diawali `SB-` memakai endpoint sandbox; untuk produksi, ganti
dengan Server Key produksi dan set `MIDTRANS_ENV=production`. Jangan pernah
memasukkan Server Key ke file frontend.

Atur URL publik aplikasi di `APP_BASE_URL`, lalu daftarkan URL notifikasi
berikut di Midtrans Dashboard → Settings → Configuration:

```text
https://domain-aplikasi/api/midtrans/notification
```

Pembayaran online menagih biaya sewa/pemeliharaan. Deposit jaminan dibayar
langsung kepada pemilik saat serah-terima dan dikembalikan setelah barang
kembali. Peminjam baru dapat membuka pembayaran setelah permintaannya
disetujui pemilik. Setelah pembayaran, halaman **Permintaan saya** menampilkan
tombol untuk meminta kontak dan mengatur pengambilan atau pengiriman.

Frontend tidak perlu build. File `public/index.html` memuat ES module langsung
dari `/js/app.js`; halaman dimuat lazily oleh router hash.

## Pengujian

```bash
npm test          # 8 unit test struktur data (Tree, Queue, LinkedList, Graph, Stack, recursion)
npm run test:api  # 23 pemeriksaan REST end-to-end pada database uji .data/test-pg
npm run test:ui   # pemeriksaan render + interaksi dengan Chromium
```

Catatan:

- `test:api` memakai database terpisah (`.data/test-pg`) dan tidak mengubah data
  demo utama. Server tidak perlu dijalankan untuk `npm test`; `test:api`
  menjalankan instance server sendiri.
- `test:ui` membutuhkan server berjalan di port 3100 dan Chromium di
  `/usr/bin/chromium`. Ubah konstanta `BASE`/`executablePath` dalam skrip bila
  berbeda.
- Kedua skrip UI:
  - `scripts/ui-check.mjs` — login `ratna@warga.id`, kunjungi semua halaman,
    cek tidak ada error page/console error, ambil screenshot.
  - `scripts/ui-check-admin.mjs` — login admin & warga, kunjungi semua panel
    admin, uji alur pengajuan dan pembatalan, lalu cek console error.
  - `scripts/ui-check-upload.mjs` — uji unggah foto, pratinjau, dan pembuatan
    barang baru lewat UI; barang uji dihapus otomatis setelahnya.

Screenshot dihasilkan di `/tmp/pp-shots/`.

## Alur verifikasi manual singkat

1. Buka `/`, cari barang, klik chip kategori, buka filter dan terapkan.
2. Buka detail barang → pilih tanggal → **Ajukan peminjaman**.
3. Masuk sebagai `ratna@warga.id` → Dashboard → **Permintaan masuk** → setujui.
4. Cek status barang berubah jadi “Sedang dipinjam”, tombol pengembalian muncul.
5. Masuk sebagai warga lain → ajukan barang yang sama → akan masuk antrean FIFO.
6. Setelah pengembalian, head antrean jadi “Siap diambil”; pemilik klik
   **Konfirmasi serah terima**.
7. Cek `/riwayat`, unduh CSV, lalu buka `/struktur` untuk melihat struktur data
   yang berubah langsung.
8. Klik ikon hati pada kartu barang untuk menyimpan ke wishlist; daftar bisa
   dibuka dari sidebar **Tersimpan**.
9. Ganti tema lewat tombol Sun/Moon (tersimpan di `localStorage`) dan uji
   "Lupa kata sandi?" pada halaman masuk.
8. Admin: verifikasi barang pending, tambah kategori/blok/jalur, ubah
   pengaturan, lalu coba undo LIFO.

## Deployment

### Backend Rust

Jalankan server PostgreSQL melalui layanan Compose untuk pengembangan, atau
atur `DATABASE_URL` ke PostgreSQL hosted. Rust tidak memiliki fallback PGlite;
startup menjalankan migrasi SQLx dan seed demo hanya ketika tabel `users`
kosong.

```bash
docker compose up -d postgres
export DATABASE_URL='postgresql://pinjampakai:pinjampakai@localhost:5432/pinjampakai_test?sslmode=disable'
cargo run --manifest-path rust/Cargo.toml
```

Hosted PostgreSQL wajib memakai koneksi TLS dengan verifikasi sertifikat dan
hostname (`sslmode=verify-full`). Ambil backup sebelum migrasi dengan
`pg_dump --format=custom --no-owner --file=pinjampakai.dump "$DATABASE_URL"`;
pulihkan dengan `pg_restore --no-owner --no-privileges --dbname="$DATABASE_URL"
pinjampakai.dump` sebelum menjalankan Rust. Data PGlite lama tidak disalin
otomatis; PGlite perlu diekspor dahulu sebagai SQL menggunakan `pg_dump` WASM
dari `@electric-sql/pglite-tools`, lalu diimpor ke PostgreSQL.

`cargo run --manifest-path rust/Cargo.toml -- seed` mengisi database yang
kosong. Tambahkan `--reset` hanya untuk menghapus seluruh data dan membuat
ulang demo.

Contoh dengan PostgreSQL hosted (Supabase/Neon):

```bash
cp .env.example .env
# isi DATABASE_URL, JWT_SECRET, NODE_ENV=production
npm install
npm start
```

Rekomendasi produksi:

- `NODE_ENV=production` agar SSL DB aktif.
- `JWT_SECRET` random ≥ 32 karakter; jangan simpan di frontend.
- Simpan foto di object storage S3-compatible (lihat
  [`installation.md`](installation.md) bagian Opsi C). Aplikasi sudah mendukung
  Neon/storage privat lewat proxy `/api/uploads/storage/<key>`. Jika memakai
  lokal, `public/uploads` harus berada di volume persisten.
- Jalankan di balik reverse proxy (HTTPS). Pemeriksaan Origin sudah aktif.
- Jangan jalankan `npm run seed` pada database produksi yang sudah dipakai.
- Pastikan satu instance server per PGlite directory. Untuk beberapa instance,
  pakai `DATABASE_URL` PostgreSQL bersama.

## Struktur hasil build

Tidak ada langkah build. Asset statis:

```
public/css/{tokens,base,layout,components,pages}.css
public/js/core/*.js
public/js/components/*.js
public/js/pages/*.js
public/assets/*.svg
public/uploads/     (dibuat saat ada unggahan)
```

## Port & health check

`GET /api/health` mengembalikan `{ ok, app, time }`. Gunakan untuk health check
container/load balancer.
