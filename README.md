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

http://localhost:3000

## Akun Demo

Password untuk semua akun demo: `demo1234`

| Email | Peran |
|---|---|
| ratna@warga.id | Warga (pemilik barang) |
| agus@warga.id | Warga (peminjam) |
| admin@pinjampakai.id | Admin |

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

## Lisensi

Proyek demo komunitas yang bebas digunakan dan dimodifikasi.
