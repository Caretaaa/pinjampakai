# Instalasi & konfigurasi

## 1. Prasyarat

- Node.js **≥ 20** (dikembangkan & diuji dengan Node 26)
- npm
- Untuk UI test opsional: Chromium/Chrome (`/usr/bin/chromium`) dan `puppeteer-core`

Tidak perlu PostgreSQL untuk mencoba aplikasi: backend memakai **PGlite**
(PostgreSQL WASM embedded) secara default.

## 2. Instalasi

```bash
cd pinjampakai
npm install
cp .env.example .env     # opsional; nilai default sudah bisa dipakai
npm run seed             # buat .data/pglite + isi 19 users, 18 items, dll.
npm start
```

Buka `http://localhost:3000`, atau dengan `PORT=3100 npm start` →
`http://localhost:3100`.

Server akan otomatis membuat skema dan mengisi data demo bila tabel `users`
masih kosong.

## 3. Memilih database

### Opsi A — PGlite (default, nol konfigurasi)

Biarkan `DATABASE_URL` kosong.

- Data disimpan di `PGLITE_PATH` (default `.data/pglite`).
- SQL yang dipakai tetap PostgreSQL asli (`JSONB`, `ILIKE`, `::int`, index
  parsial, dll.).
- PGlite bersifat **single-connection**: kode server tidak pernah memanggil
  `query()` global di dalam `transaction()` (dapat menyebabkan deadlock).
  Semua query di dalam transaksi memakai objek `tx`/`t`.

### Opsi B — PostgreSQL / Supabase / Neon

Isi `.env`:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/pinjampakai?sslmode=require
JWT_SECRET=rahasia-acak-minimal-32-karakter
NODE_ENV=production
```

Aplikasi akan:

1. Memakai `pg.Pool` (SSL aktif otomatis saat `NODE_ENV=production`).
2. Menjalankan `server/db/schema.sql` (`CREATE TABLE IF NOT EXISTS`) saat start.
3. Mengisi data demo hanya jika database masih kosong.

Untuk mengisi ulang data:

```bash
npm run seed
```

> `npm run seed` **menghapus data demo yang ada**. Jangan dijalankan pada
> database produksi yang sudah berisi data warga.

Skema tidak memakai ekstensi khusus, sehingga kompatibel dengan Supabase dan
Neon. Penyesuaian kecil yang mungkin diperlukan: `ssl` pool (`PG_POOL_MAX`),
dan izin `CREATE TABLE` untuk user database.

### Opsi C — Neon Storage untuk foto (S3-compatible)

Isi kredensial storage di `.env`:

```env
AWS_ENDPOINT_URL_S3=https://<bucket>.storage.<region>.aws.neon.tech
AWS_ACCESS_KEY_ID=nak_live_...
AWS_SECRET_ACCESS_KEY=nsk_live_...
AWS_REGION=ap-southeast-1
S3_BUCKET=foto-barang
```

Perilaku:

- Multer memakai `memoryStorage`; foto dikirim dengan `PutObjectCommand`.
- Bucket Neon Storage bersifat privat dan tidak mendukung ACL/`PutBucketPolicy`,
  sehingga aplikasi menyimpan URL relatif
  `/api/uploads/storage/uploads/<nama-file>` di kolom `items.photos`.
- Browser memuat foto lewat endpoint proxy tersebut; backend mengambil objek
  dengan `GetObjectCommand` dan mengirimkannya dengan `Content-Type` asli.
- Kunci divalidasi ketat (harus diawali `uploads/`, tanpa `..`) agar tidak ada
  path traversal.
- Jika variabel tidak lengkap, aplikasi kembali ke `public/uploads`.

Gunakan bucket khusus foto barang (mis. `foto-barang`). Pastikan kredensial
memiliki izin `s3:PutObject`, `s3:GetObject`, dan `s3:ListBucket`.

## 4. Variabel lingkungan

| Variabel | Default | Fungsi |
| --- | --- | --- |
| `PORT` | `3000` | Port HTTP |
| `NODE_ENV` | `development` | `production` mengaktifkan SSL DB |
| `JWT_SECRET` | dev secret | Tanda tangan token; **wajib diganti** di production |
| `JWT_EXPIRES_IN` | `7d` | Masa berlaku sesi |
| `DATABASE_URL` | kosong | Jika diisi → `pg` Pool, jika kosong → PGlite |
| `PG_POOL_MAX` | `10` | Maksimal koneksi pool |
| `PGLITE_PATH` | `./.data/pglite` | Direktori data PGlite |
| `ADMIN_REGISTRATION_CODE` | `PINJAM-ADMIN` | Kode daftar admin RT |
| `DEMO_MODE` | `true` | `false` menyembunyikan akun demo |
| `UPLOAD_DIR` | `./public/uploads` | Folder foto unggahan |
| `MAX_UPLOAD_BYTES` | `5242880` | Batas per foto (5 MB) |
| `COMMUNITY_NAME` | RT 05 / RW 08 Sukamaju | Nama saat seed awal |
| `AWS_ENDPOINT_URL_S3` | kosong | Endpoint Neon Storage/S3 |
| `AWS_ACCESS_KEY_ID` | kosong | Key ID storage |
| `AWS_SECRET_ACCESS_KEY` | kosong | Secret storage |
| `AWS_REGION` | kosong | Region S3 (mis. `ap-southeast-1`) |
| `S3_BUCKET` | `foto-barang` | Bucket untuk foto barang |

## 5. Akun demo

| Email | Peran |
| --- | --- |
| `ratna@warga.id` | warga pemilik (permintaan masuk) |
| `agus@warga.id` | warga peminjam |
| `admin@pinjampakai.id` | admin RT |

Kata sandi: `demo1234`.

## 6. Masalah umum

- **Port sudah dipakai** → `PORT=3101 npm start`.
- **`EADDRINUSE` pada UI test** → matikan server lama atau ubah `PORT` dan
  `BASE` pada `scripts/ui-check*.mjs`.
- **Foto tidak tampil** → pastikan folder `public/uploads` bisa ditulis;
  foto fallback otomatis dipakai bila URL gagal dimuat.
- **Data demo berantakan** → `npm run seed` (server sebaiknya dimatikan dulu
  saat memakai PGlite).

## Backend Rust dan PostgreSQL

Backend Rust memerlukan server PostgreSQL dan tidak memakai PGlite. Untuk dev
lokal atau tes integrasi, jalankan PostgreSQL yang didefinisikan di
`docker-compose.yml`:

```bash
docker compose up -d postgres
export DATABASE_URL='postgresql://pinjampakai:pinjampakai@localhost:5432/pinjampakai_test?sslmode=disable'
cargo run --manifest-path rust/Cargo.toml
```

Migrasi SQLx berjalan saat start. Seed demo hanya berjalan bila `users` kosong.
Perintah `cargo run --manifest-path rust/Cargo.toml -- seed` mengisi database
kosong; `-- seed --reset` menghapus seluruh data lebih dulu. Reset tidak boleh
dijalankan pada database produksi.

`PGLITE_PATH` dan direktori `.data/pglite` tetap dipakai backend Node selama
migrasi bertahap, tetapi Rust mengabaikannya dan tidak menyalin datanya. Untuk
memindahkan PGlite lama, ekspor sebagai SQL memakai `pg_dump` WASM dari
`@electric-sql/pglite-tools`, lalu impor ke PostgreSQL kosong dengan `psql`.
Untuk PostgreSQL yang sudah berjalan, buat backup custom menggunakan
`pg_dump --format=custom --no-owner --file=pinjampakai.dump "$DATABASE_URL"`
dan pulihkan dengan `pg_restore --no-owner --no-privileges
--dbname="$DATABASE_URL" pinjampakai.dump` sebelum menyalakan Rust.

Contoh ekspor PGlite lama dari direktori sementara yang memasang
`@electric-sql/pglite` dan `@electric-sql/pglite-tools`:

```js
import { writeFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';

const pg = await PGlite.create('D:/Downloads/pinjampakai/.data/pglite');
try {
  const dump = await pgDump({ pg });
  await writeFile('pglite-export.sql', await dump.text());
} finally {
  await pg.close();
}
```

Impor dump ke database kosong sebelum startup Rust:

```bash
psql "$DATABASE_URL" --file=pglite-export.sql
```

Koneksi ke PostgreSQL remote memaksa `sslmode=verify-full` pada binary Rust;
sertifikat CA dan nama host harus valid. `sslmode=disable` hanya diizinkan
untuk alamat loopback saat `NODE_ENV` bukan `production`.
