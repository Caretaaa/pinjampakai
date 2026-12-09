/**
 * Data demo PinjamPakai — seluruh nama, alamat blok, dan kontak adalah fiktif.
 * Tanggal transaksi dihitung relatif terhadap hari ini oleh seed.js.
 */

export const blocks = [
  { id: 'blk_a', name: 'Blok A — Melati', rt: '05', rw: '08', community: 'Perumahan Sukamaju', description: '6 rumah, dekat gerbang utama dan pos ronda.' },
  { id: 'blk_b', name: 'Blok B — Anggrek', rt: '05', rw: '08', community: 'Perumahan Sukamaju', description: '8 rumah, bersebelahan dengan taman bermain.' },
  { id: 'blk_c', name: 'Blok C — Kenanga', rt: '05', rw: '08', community: 'Perumahan Sukamaju', description: '7 rumah, dekat warung dan lapangan kecil.' },
  { id: 'blk_d', name: 'Blok D — Cempaka', rt: '06', rw: '08', community: 'Perumahan Sukamaju', description: '6 rumah, dekat masjid komunitas.' },
  { id: 'blk_e', name: 'Blok E — Bougenville', rt: '06', rw: '08', community: 'Perumahan Sukamaju', description: '5 rumah, jalur paling dekat ke taman kota.' },
  { id: 'blk_f', name: 'Blok F — Dahlia', rt: '06', rw: '08', community: 'Perumahan Sukamaju', description: '6 rumah, dekat gerbang belakang.' },
];

export const blockEdges = [
  { id: 'edg_ab', from: 'blk_a', to: 'blk_b', meters: 120 },
  { id: 'edg_bc', from: 'blk_b', to: 'blk_c', meters: 180 },
  { id: 'edg_ac', from: 'blk_a', to: 'blk_c', meters: 260 },
  { id: 'edg_cd', from: 'blk_c', to: 'blk_d', meters: 150 },
  { id: 'edg_de', from: 'blk_d', to: 'blk_e', meters: 210 },
  { id: 'edg_be', from: 'blk_b', to: 'blk_e', meters: 320 },
  { id: 'edg_ef', from: 'blk_e', to: 'blk_f', meters: 240 },
  { id: 'edg_df', from: 'blk_d', to: 'blk_f', meters: 300 },
];

export const users = [
  { id: 'usr_ratna', name: 'Ratna Wulandari', email: 'ratna@warga.id', block_id: 'blk_a', rating: 4.9, review_count: 18, phone: '0812-1100-2201', bio: 'Ibu rumah tangga yang senang berbagi peralatan rumah.' },
  { id: 'usr_hendra', name: 'Hendra Saputra', email: 'hendra@warga.id', block_id: 'blk_b', rating: 4.7, review_count: 14, phone: '0812-1100-2202', bio: 'Sering merawat sepeda dan perkakas di garasi.' },
  { id: 'usr_sari', name: 'Sari Puspita', email: 'sari@warga.id', block_id: 'blk_c', rating: 4.8, review_count: 11, phone: '0812-1100-2203', bio: 'Pencinta tanaman dan olahraga pagi.' },
  { id: 'usr_dimas', name: 'Dimas Prakoso', email: 'dimas@warga.id', block_id: 'blk_a', rating: 4.5, review_count: 9, phone: '0812-1100-2204', bio: 'Tukang kayu rumahan, alat lengkap tapi jarang dipakai.' },
  { id: 'usr_yuni', name: 'Yuni Astuti', email: 'yuni@warga.id', block_id: 'blk_d', rating: 5.0, review_count: 21, phone: '0812-1100-2205', bio: 'Koordinator PKK RT 06.' },
  { id: 'usr_fajar', name: 'Fajar Nugroho', email: 'fajar@warga.id', block_id: 'blk_e', rating: 4.6, review_count: 12, phone: '0812-1100-2206', bio: 'Suka camping dan kegiatan outdoor keluarga.' },
  { id: 'usr_lestari', name: 'Neng Lestari', email: 'lestari@warga.id', block_id: 'blk_f', rating: 4.9, review_count: 16, phone: '0812-1100-2207', bio: 'Fotografer lepas, kamera dan lighting bisa dipinjam.' },
  { id: 'usr_toni', name: 'Toni Hermawan', email: 'toni@warga.id', block_id: 'blk_b', rating: 4.4, review_count: 7, phone: '0812-1100-2208', bio: 'Pengurus sound system kegiatan RT.' },

  { id: 'usr_agus', name: 'Agus Setiawan', email: 'agus@warga.id', block_id: 'blk_a', rating: 4.8, review_count: 10, phone: '0812-1100-3301', bio: 'Warga Blok A, sering renovasi kecil.' },
  { id: 'usr_bella', name: 'Bella Anjani', email: 'bella@warga.id', block_id: 'blk_c', rating: 4.9, review_count: 13, phone: '0812-1100-3302', bio: 'Guru SD, butuh proyektor untuk kelas.' },
  { id: 'usr_citra', name: 'Citra Maharani', email: 'citra@warga.id', block_id: 'blk_d', rating: 4.7, review_count: 8, phone: '0812-1100-3303', bio: 'Ibu muda yang aktif di kegiatan posyandu.' },
  { id: 'usr_doni', name: 'Doni Ramadhan', email: 'doni@warga.id', block_id: 'blk_e', rating: 4.5, review_count: 6, phone: '0812-1100-3304', bio: 'Mahasiswa, suka kegiatan alam.' },
  { id: 'usr_eka', name: 'Eka Pratiwi', email: 'eka@warga.id', block_id: 'blk_f', rating: 4.8, review_count: 9, phone: '0812-1100-3305', bio: 'Penata taman rumahan.' },
  { id: 'usr_farhan', name: 'Farhan Maulana', email: 'farhan@warga.id', block_id: 'blk_b', rating: 4.6, review_count: 5, phone: '0812-1100-3306', bio: 'Content creator pemula.' },
  { id: 'usr_gita', name: 'Gita Larasati', email: 'gita@warga.id', block_id: 'blk_c', rating: 4.9, review_count: 11, phone: '0812-1100-3307', bio: 'Sering mengadakan acara keluarga kecil.' },
  { id: 'usr_hana', name: 'Hana Safitri', email: 'hana@warga.id', block_id: 'blk_d', rating: 4.4, review_count: 4, phone: '0812-1100-3308', bio: 'Warga Blok D, hobi memasak.' },
  { id: 'usr_indra', name: 'Indra Gunawan', email: 'indra@warga.id', block_id: 'blk_e', rating: 4.7, review_count: 7, phone: '0812-1100-3309', bio: 'Gowes setiap akhir pekan.' },
  { id: 'usr_joko', name: 'Joko Susilo', email: 'joko@warga.id', block_id: 'blk_f', rating: 4.8, review_count: 12, phone: '0812-1100-3310', bio: 'Pak RT yang hobi memperbaiki barang.' },
  { id: 'usr_admin', name: 'Admin RT 05', email: 'admin@pinjampakai.id', role: 'admin', block_id: 'blk_a', rating: 5, review_count: 0, phone: '0812-1100-0001', bio: 'Pengelola komunitas PinjamPakai Sukamaju.' },
];

export const categories = [
  { id: 'cat_peralatan', name: 'Peralatan', slug: 'peralatan', parent_id: null, icon: 'tool', sort_order: 1 },
  { id: 'cat_pertukangan', name: 'Pertukangan', slug: 'pertukangan', parent_id: 'cat_peralatan', icon: 'hammer', sort_order: 1 },
  { id: 'cat_bor', name: 'Bor Listrik', slug: 'bor-listrik', parent_id: 'cat_pertukangan', icon: 'drill', sort_order: 1 },
  { id: 'cat_palu', name: 'Palu & Obeng', slug: 'palu-obeng', parent_id: 'cat_pertukangan', icon: 'wrench', sort_order: 2 },
  { id: 'cat_tangga', name: 'Tangga', slug: 'tangga', parent_id: 'cat_pertukangan', icon: 'ladder', sort_order: 3 },
  { id: 'cat_kebun', name: 'Kebun', slug: 'kebun', parent_id: 'cat_peralatan', icon: 'leaf', sort_order: 2 },
  { id: 'cat_pemotong', name: 'Mesin Potong Rumput', slug: 'mesin-potong-rumput', parent_id: 'cat_kebun', icon: 'mower', sort_order: 1 },
  { id: 'cat_selang', name: 'Selang Air', slug: 'selang-air', parent_id: 'cat_kebun', icon: 'hose', sort_order: 2 },

  { id: 'cat_elektronik', name: 'Elektronik', slug: 'elektronik', parent_id: null, icon: 'plug', sort_order: 2 },
  { id: 'cat_proyektor', name: 'Proyektor', slug: 'proyektor', parent_id: 'cat_elektronik', icon: 'projector', sort_order: 1 },
  { id: 'cat_kamera', name: 'Kamera', slug: 'kamera', parent_id: 'cat_elektronik', icon: 'camera', sort_order: 2 },
  { id: 'cat_speaker', name: 'Speaker', slug: 'speaker', parent_id: 'cat_elektronik', icon: 'speaker', sort_order: 3 },

  { id: 'cat_outdoor', name: 'Outdoor', slug: 'outdoor', parent_id: null, icon: 'tent', sort_order: 3 },
  { id: 'cat_tenda', name: 'Tenda', slug: 'tenda', parent_id: 'cat_outdoor', icon: 'tent', sort_order: 1 },
  { id: 'cat_kompor', name: 'Kompor Portable', slug: 'kompor-portable', parent_id: 'cat_outdoor', icon: 'stove', sort_order: 2 },
  { id: 'cat_kursi', name: 'Kursi Lipat', slug: 'kursi-lipat', parent_id: 'cat_outdoor', icon: 'chair', sort_order: 3 },

  { id: 'cat_rumahtangga', name: 'Rumah Tangga', slug: 'rumah-tangga', parent_id: null, icon: 'home', sort_order: 4 },
  { id: 'cat_vacuum', name: 'Vacuum Cleaner', slug: 'vacuum-cleaner', parent_id: 'cat_rumahtangga', icon: 'vacuum', sort_order: 1 },
  { id: 'cat_kebersihan', name: 'Alat Kebersihan', slug: 'alat-kebersihan', parent_id: 'cat_rumahtangga', icon: 'broom', sort_order: 2 },
  { id: 'cat_dapur', name: 'Peralatan Dapur', slug: 'peralatan-dapur', parent_id: 'cat_rumahtangga', icon: 'utensils', sort_order: 3 },
  { id: 'cat_furnitur', name: 'Furnitur', slug: 'furnitur', parent_id: 'cat_rumahtangga', icon: 'chair', sort_order: 4 },
  { id: 'cat_bayi', name: 'Perlengkapan Bayi', slug: 'perlengkapan-bayi', parent_id: 'cat_rumahtangga', icon: 'baby', sort_order: 5 },
  { id: 'cat_buku', name: 'Buku & Mainan', slug: 'buku-mainan', parent_id: 'cat_rumahtangga', icon: 'book', sort_order: 6 },

  { id: 'cat_olahraga', name: 'Olahraga', slug: 'olahraga', parent_id: null, icon: 'ball', sort_order: 5 },
  { id: 'cat_sepeda', name: 'Sepeda', slug: 'sepeda', parent_id: 'cat_olahraga', icon: 'bike', sort_order: 1 },
  { id: 'cat_fitness', name: 'Alat Fitness', slug: 'alat-fitness', parent_id: 'cat_olahraga', icon: 'dumbbell', sort_order: 2 },
  { id: 'cat_bolafutsal', name: 'Bola Futsal', slug: 'bola-futsal', parent_id: 'cat_olahraga', icon: 'ball', sort_order: 3 },

  { id: 'cat_lainnya', name: 'Lainnya', slug: 'lainnya', parent_id: null, icon: 'box', sort_order: 6 },
  { id: 'cat_acara', name: 'Perlengkapan Acara', slug: 'perlengkapan-acara', parent_id: 'cat_lainnya', icon: 'party', sort_order: 1 },
];

const photo = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1000&q=70`;

export const items = [
  {
    id: 'itm_bor', owner: 'usr_ratna', category: 'cat_bor', name: 'Bor Listrik Bosch GSB 550',
    description: 'Bor impact 550W dengan 3 mata bor (6, 8, 10 mm) dan kotak penyimpanan. Cocok untuk pekerjaan ringan rumah tangga seperti memasang rak atau merakit furnitur. Kabel 3 meter, kondisi prima.',
    condition: 'Sangat Baik', availability: 'available', maxDays: 3, deposit: 50000, fee: 0,
    rules: 'Gunakan kacamata pelindung. Kembalikan bersama kotak dan mata bor. Tidak untuk mengebor beton bertulang. Harap konfirmasi jika ada kerusakan.',
    photos: [photo('photo-1504148455328-c376907d081c')], verified: true, borrowCount: 4, viewCount: 68, daysAgo: 24,
  },
  {
    id: 'itm_tangga', owner: 'usr_hendra', category: 'cat_tangga', name: 'Tangga Aluminium 3 Meter',
    description: 'Tangga lipat aluminium 3 meter, ringan dan kokoh hingga 120 kg. Sering dipakai untuk membersihkan talang dan mengecat dinding.',
    condition: 'Baik', availability: 'borrowed', maxDays: 2, deposit: 0, fee: 0,
    rules: 'Hanya untuk penggunaan di dalam komunitas. Pastikan kaki tangga terkunci sebelum dipakai. Jangan dipakai saat hujan deras.',
    photos: [photo('photo-1513694203232-719a280e022f')], verified: true, borrowCount: 6, viewCount: 54, daysAgo: 60,
  },
  {
    id: 'itm_palu', owner: 'usr_dimas', category: 'cat_palu', name: 'Set Palu & Obeng 12 in 1',
    description: 'Set perkakas tangan lengkap: palu karet, obeng plus-minus, tang, dan meteran 5 meter. Rapi dalam tas kanvas.',
    condition: 'Sangat Baik', availability: 'available', maxDays: 3, deposit: 0, fee: 0,
    rules: 'Kembalikan di tas kanvas. Lap jika terkena minyak.',
    photos: [photo('photo-1586864387967-d02ef85d93e8')], verified: true, borrowCount: 1, viewCount: 21, daysAgo: 12,
  },
  {
    id: 'itm_pemotong', owner: 'usr_sari', category: 'cat_pemotong', name: 'Mesin Potong Rumput Listrik',
    description: 'Mesin potong rumput listrik 450W dengan kabel 10 meter. Ringan untuk halaman rumah, sudah termasuk mata pisau cadangan.',
    condition: 'Baik', availability: 'available', maxDays: 2, deposit: 100000, fee: 15000,
    rules: 'Biaya pemeliharaan Rp15.000 per peminjaman untuk penggantian pisau. Gunakan sepatu tertutup.',
    photos: [photo('photo-1416879595882-3373a0480b5b')], verified: true, borrowCount: 3, viewCount: 40, daysAgo: 35,
  },
  {
    id: 'itm_selang', owner: 'usr_sari', category: 'cat_selang', name: 'Selang Air 15 Meter + Sprayer',
    description: 'Selang elastis 15 meter dengan sprayer 3 mode. Cukup untuk menyiram taman depan rumah.',
    condition: 'Baik', availability: 'available', maxDays: 2, deposit: 0, fee: 0,
    rules: 'Kosongkan air sebelum dikembalikan dan gulung rapi.',
    photos: [photo('photo-1585320806297-9794b3e4eeae')], verified: true, borrowCount: 2, viewCount: 18, daysAgo: 20,
  },
  {
    id: 'itm_proyektor', owner: 'usr_yuni', category: 'cat_proyektor', name: 'Proyektor Epson Full HD',
    description: 'Proyektor 3300 lumens, full HD, dengan HDMI dan speaker bawaan. Cocok untuk acara RT, kelas belajar, atau nonton bareng. Termasuk tripod dan kabel HDMI 5 meter.',
    condition: 'Sangat Baik', availability: 'borrowed', maxDays: 3, deposit: 250000, fee: 25000,
    rules: 'Deposit dikembalikan penuh jika barang utuh. Biaya Rp25.000 untuk pemakaian lampu. Jangan memindahkan saat menyala.',
    photos: [photo('photo-1478720568477-152d9b164e26')], verified: true, borrowCount: 8, viewCount: 120, daysAgo: 90,
  },
  {
    id: 'itm_kamera', owner: 'usr_lestari', category: 'cat_kamera', name: 'Kamera Canon EOS M50 + Lensa Kit',
    description: 'Mirrorless 24MP dengan lensa 15-45mm, 2 baterai, dan tas kamera. Cocok untuk dokumentasi acara warga.',
    condition: 'Sangat Baik', availability: 'available', maxDays: 2, deposit: 300000, fee: 0,
    rules: 'Wajib menggunakan tali kamera. Tidak untuk area berdebu atau basah. Deposit dikembalikan setelah pengecekan.',
    photos: [photo('photo-1516035069371-29a1b244cc32')], verified: true, borrowCount: 3, viewCount: 88, daysAgo: 50,
  },
  {
    id: 'itm_speaker', owner: 'usr_toni', category: 'cat_speaker', name: 'Speaker Bluetooth JBL Charge 5',
    description: 'Speaker portabel tahan air dengan baterai 20 jam. Suara lantang untuk acara kecil di teras atau lapangan.',
    condition: 'Baik', availability: 'available', maxDays: 2, deposit: 100000, fee: 0,
    rules: 'Isi daya sebelum dikembalikan. Jangan menjatuhkan speaker.',
    photos: [photo('photo-1608043152269-423dbba4e7e1')], verified: true, borrowCount: 2, viewCount: 33, daysAgo: 18,
  },
  {
    id: 'itm_tenda', owner: 'usr_fajar', category: 'cat_tenda', name: 'Tenda Camping 4 Orang',
    description: 'Tenda dome kapasitas 4 orang, double layer, dengan frame aluminium. Sudah termasuk pasak dan tas tenda. Nyaman untuk camping keluarga.',
    condition: 'Baik', availability: 'available', maxDays: 4, deposit: 150000, fee: 0,
    rules: 'Kembalikan dalam keadaan kering dan bersih. Jika rusak, biaya perbaikan dipotong dari deposit.',
    photos: [photo('photo-1504280390367-361c6d9f38f4')], verified: true, borrowCount: 6, viewCount: 74, daysAgo: 45,
  },
  {
    id: 'itm_kompor', owner: 'usr_fajar', category: 'cat_kompor', name: 'Kompor Portable Gas 2 Tungku',
    description: 'Kompor portable dua tungku dengan pengatur api. Praktis untuk acara kebun, camping, atau masak darurat saat listrik padam.',
    condition: 'Baik', availability: 'borrowed', maxDays: 3, deposit: 50000, fee: 0,
    rules: 'Gunakan regulator standar. Jangan meninggalkan kompor menyala tanpa pengawasan.',
    photos: [photo('photo-1523987355523-c7b5b0dd90a7')], verified: true, borrowCount: 5, viewCount: 47, daysAgo: 70,
  },
  {
    id: 'itm_kursi', owner: 'usr_lestari', category: 'cat_kursi', name: 'Set Kursi Lipat 4 Buah',
    description: 'Empat kursi lipat metal dengan dudukan berlapis busa. Mudah dilipat dan disimpan, cocok untuk arisan atau hajatan kecil.',
    condition: 'Baik', availability: 'available', maxDays: 2, deposit: 75000, fee: 0,
    rules: 'Maksimal beban 100 kg per kursi. Kembalikan dalam kondisi bersih.',
    photos: [photo('photo-1503602642458-232111445657')], verified: true, borrowCount: 4, viewCount: 39, daysAgo: 28,
  },
  {
    id: 'itm_vacuum', owner: 'usr_ratna', category: 'cat_vacuum', name: 'Vacuum Cleaner Sharp 600W',
    description: 'Vacuum cleaner tabung 600W dengan filter HEPA, dilengkapi 3 nozzle untuk lantai, sofa, dan celah sempit.',
    condition: 'Sangat Baik', availability: 'available', maxDays: 2, deposit: 100000, fee: 0,
    rules: 'Bersihkan tabung debu sebelum dikembalikan. Jangan menyedot cairan.',
    photos: [photo('photo-1558317374-067fb5f30001')], verified: true, borrowCount: 5, viewCount: 61, daysAgo: 40,
  },
  {
    id: 'itm_pel', owner: 'usr_yuni', category: 'cat_kebersihan', name: 'Set Alat Kebersihan Rumah',
    description: 'Paket lengkap: pel putar, sapu, pengki, dan sikat lantai. Cocok untuk kerja bakti atau membersihkan rumah setelah renovasi.',
    condition: 'Baik', availability: 'available', maxDays: 3, deposit: 0, fee: 0,
    rules: 'Cuci alat setelah dipakai dan keringkan sebelum dikembalikan.',
    photos: [photo('photo-1581578731548-c64695cc6952')], verified: true, borrowCount: 1, viewCount: 15, daysAgo: 8,
  },
  {
    id: 'itm_sepeda', owner: 'usr_hendra', category: 'cat_sepeda', name: 'Sepeda Gunung Polygon 27.5',
    description: 'Sepeda gunung ukuran M, 21 kecepatan, rem cakram hidrolik. Rutin diservis dan cocok untuk gowes pagi di jalur kota.',
    condition: 'Baik', availability: 'borrowed', maxDays: 3, deposit: 200000, fee: 0,
    rules: 'Wajib memakai helm. Kembalikan dengan rantai bersih. Kerusakan akibat jatuh menjadi tanggung jawab peminjam.',
    photos: [photo('photo-1485965120184-e220f721d03e')], verified: true, borrowCount: 3, viewCount: 52, daysAgo: 55,
  },
  {
    id: 'itm_yoga', owner: 'usr_sari', category: 'cat_fitness', name: 'Matras Yoga + Dumbbell 5kg',
    description: 'Dua matras yoga anti-slip 6mm dan sepasang dumbbell 5kg. Bersih dan disimpan di dalam rumah.',
    condition: 'Sangat Baik', availability: 'available', maxDays: 3, deposit: 0, fee: 0,
    rules: 'Lap matras setelah dipakai. Jangan menjatuhkan dumbbell di lantai keramik.',
    photos: [photo('photo-1544367567-0f2fcb009e0b')], verified: true, borrowCount: 2, viewCount: 27, daysAgo: 14,
  },
  {
    id: 'itm_bola', owner: 'usr_fajar', category: 'cat_bolafutsal', name: 'Bola Futsal Size 4',
    description: 'Bola futsal original size 4, sudah dipakai beberapa kali dan masih empuk. Termasuk pompa kecil.',
    condition: 'Baik', availability: 'available', maxDays: 2, deposit: 0, fee: 0,
    rules: 'Kembalikan dengan tekanan angin yang cukup. Jangan dipakai di aspal kasar.',
    photos: [photo('photo-1579952363873-27f3bade9f55')], verified: true, borrowCount: 1, viewCount: 12, daysAgo: 6,
  },
  {
    id: 'itm_freezer', owner: 'usr_yuni', category: 'cat_acara', name: 'Freezer Box 60 Liter',
    description: 'Freezer box portable 60 liter, daya rendah, cocok untuk menyimpan makanan pada acara hajatan atau pengajian.',
    condition: 'Baik', availability: 'available', maxDays: 2, deposit: 150000, fee: 20000,
    rules: 'Biaya listrik Rp20.000 per hari. Harus diletakkan di tempat berventilasi.',
    photos: [photo('photo-1584568694244-14fbdf83bd30')], verified: true, borrowCount: 2, viewCount: 31, daysAgo: 33,
  },
  {
    id: 'itm_gazebo', owner: 'usr_dimas', category: 'cat_tenda', name: 'Tenda Gazebo 3x3 Meter',
    description: 'Tenda gazebo lipat 3x3 meter dengan atap kanvas. Baru dipasang sekali untuk acara keluarga.',
    condition: 'Baru', availability: 'available', maxDays: 2, deposit: 100000, fee: 0,
    rules: 'Minimal dua orang saat memasang. Jangan dipakai saat angin kencang.',
    photos: [photo('photo-1478146896981-b80fe463b330')], verified: false, moderation: 'pending', borrowCount: 0, viewCount: 6, daysAgo: 1,
  },
  {
    id: 'itm_blender', owner: 'usr_ratna', category: 'cat_dapur', name: 'Blender Philips 2 Liter',
    description: 'Blender rumah tangga kondisi baik, pisau tajam dan semua tombol berfungsi. Jarang dipakai sejak pindah rumah.',
    condition: 'Baik', availability: 'available', maxDays: 3, deposit: 0, fee: 0,
    rules: 'Cuci tabung setelah dipakai dan keringkan sebelum dikembalikan.',
    photos: [photo('photo-1570222094114-d054a817e56b')], verified: true, borrowCount: 0, viewCount: 0, daysAgo: 2,
  },
  {
    id: 'itm_stroller', owner: 'usr_citra', category: 'cat_bayi', name: 'Stroller Bayi Lipat',
    description: 'Stroller lipat ringan, rem dan sabuk pengaman berfungsi. Sudah dibersihkan dan masih nyaman untuk jalan santai.',
    condition: 'Baik', availability: 'available', maxDays: 3, deposit: 50000, fee: 0,
    rules: 'Beban maksimal 15 kg. Kembalikan dalam keadaan bersih dan kering.',
    photos: [photo('photo-1519689680058-324335c77eba')], verified: true, borrowCount: 0, viewCount: 0, daysAgo: 1,
  },
  {
    id: 'itm_rak', owner: 'usr_dimas', category: 'cat_furnitur', name: 'Rak Buku Kayu 4 Susun',
    description: 'Rak kayu bekas pakai yang masih kokoh dan rapi. Cocok untuk buku, tanaman kecil, atau penyimpanan di kamar.',
    condition: 'Baik', availability: 'available', maxDays: 5, deposit: 0, fee: 0,
    rules: 'Jangan diletakkan di tempat yang terkena hujan.',
    photos: [photo('photo-1594620302200-9a762244a156')], verified: true, borrowCount: 0, viewCount: 0, daysAgo: 3,
  },
];

export const requests = [
  // Pinjaman aktif
  { id: 'req_tangga_agus', item: 'itm_tangga', borrower: 'usr_agus', owner: 'usr_hendra', startOffset: -2, endOffset: 2, status: 'approved', requestedOffset: -3, decidedOffset: -2, loanId: 'ln_tangga', note: 'Untuk membersihkan talang rumah.' },
  { id: 'req_proyektor_bella', item: 'itm_proyektor', borrower: 'usr_bella', owner: 'usr_yuni', startOffset: -5, endOffset: 3, status: 'approved', requestedOffset: -6, decidedOffset: -5, loanId: 'ln_proyektor', note: 'Acara belajar bersama kelas 5 SD.' },
  { id: 'req_kompor_hana', item: 'itm_kompor', borrower: 'usr_hana', owner: 'usr_fajar', startOffset: -10, endOffset: -1, status: 'approved', requestedOffset: -11, decidedOffset: -10, loanId: 'ln_kompor', note: 'Untuk acara pengajian di rumah.' },
  { id: 'req_sepeda_indra', item: 'itm_sepeda', borrower: 'usr_indra', owner: 'usr_hendra', startOffset: -3, endOffset: 1, status: 'approved', requestedOffset: -4, decidedOffset: -3, loanId: 'ln_sepeda', note: 'Gowes pagi bersama komunitas.' },

  // Menunggu persetujuan pemilik
  { id: 'req_bor_agus', item: 'itm_bor', borrower: 'usr_agus', owner: 'usr_ratna', startOffset: 1, endOffset: 4, status: 'pending', requestedOffset: -1, note: 'Mau memasang rak dapur, butuh sekitar 2 jam saja.' },
  { id: 'req_vacuum_citra', item: 'itm_vacuum', borrower: 'usr_citra', owner: 'usr_ratna', startOffset: 2, endOffset: 4, status: 'pending', requestedOffset: 0, note: 'Membersihkan kamar setelah renovasi kecil.' },
  { id: 'req_tenda_doni', item: 'itm_tenda', borrower: 'usr_doni', owner: 'usr_fajar', startOffset: 3, endOffset: 6, status: 'pending', requestedOffset: 0, note: 'Camping akhir pekan di Ciwidey.' },

  // Antrean proyektor (barang sedang dipinjam Bella)
  { id: 'req_proyektor_citra', item: 'itm_proyektor', borrower: 'usr_citra', owner: 'usr_yuni', startOffset: 4, endOffset: 6, status: 'queued', requestedOffset: -2, note: 'Untuk rapat posyandu.' },
  { id: 'req_proyektor_doni', item: 'itm_proyektor', borrower: 'usr_doni', owner: 'usr_yuni', startOffset: 7, endOffset: 8, status: 'queued', requestedOffset: -1, note: 'Nonton bareng di lapangan.' },
  { id: 'req_proyektor_eka', item: 'itm_proyektor', borrower: 'usr_eka', owner: 'usr_yuni', startOffset: 9, endOffset: 10, status: 'queued', requestedOffset: 0, note: 'Presentasi UMKM warga.' },

  // Dibatalkan / ditolak
  { id: 'req_kursi_hana', item: 'itm_kursi', borrower: 'usr_hana', owner: 'usr_lestari', startOffset: 1, endOffset: 2, status: 'cancelled', requestedOffset: -3, decidedOffset: -2, note: 'Acara keluarga.' },
  { id: 'req_kamera_doni', item: 'itm_kamera', borrower: 'usr_doni', owner: 'usr_lestari', startOffset: 2, endOffset: 4, status: 'rejected', requestedOffset: -4, decidedOffset: -3, note: 'Dokumentasi kegiatan kampus.', rejectionReason: 'Maaf, kamera sudah dijanjikan ke warga lain pada tanggal tersebut.' },

  // Riwayat selesai
  { id: 'req_hist_tenda', item: 'itm_tenda', borrower: 'usr_gita', owner: 'usr_fajar', startOffset: -30, endOffset: -27, status: 'completed', requestedOffset: -32, decidedOffset: -31, loanId: 'ln_hist_tenda' },
  { id: 'req_hist_speaker', item: 'itm_speaker', borrower: 'usr_agus', owner: 'usr_toni', startOffset: -20, endOffset: -18, status: 'completed', requestedOffset: -22, decidedOffset: -21, loanId: 'ln_hist_speaker' },
  { id: 'req_hist_vacuum', item: 'itm_vacuum', borrower: 'usr_bella', owner: 'usr_ratna', startOffset: -15, endOffset: -12, status: 'completed', requestedOffset: -17, decidedOffset: -16, loanId: 'ln_hist_vacuum' },
  { id: 'req_hist_kamera', item: 'itm_kamera', borrower: 'usr_farhan', owner: 'usr_lestari', startOffset: -40, endOffset: -38, status: 'completed', requestedOffset: -42, decidedOffset: -41, loanId: 'ln_hist_kamera' },
  { id: 'req_hist_kursi', item: 'itm_kursi', borrower: 'usr_gita', owner: 'usr_lestari', startOffset: -12, endOffset: -10, status: 'completed', requestedOffset: -14, decidedOffset: -13, loanId: 'ln_hist_kursi' },
  { id: 'req_hist_bor', item: 'itm_bor', borrower: 'usr_joko', owner: 'usr_ratna', startOffset: -8, endOffset: -6, status: 'completed', requestedOffset: -10, decidedOffset: -9, loanId: 'ln_hist_bor' },
  { id: 'req_hist_selang', item: 'itm_selang', borrower: 'usr_eka', owner: 'usr_sari', startOffset: -25, endOffset: -23, status: 'completed', requestedOffset: -27, decidedOffset: -26, loanId: 'ln_hist_selang' },
];

export const loans = [
  { id: 'ln_tangga', item: 'itm_tangga', owner: 'usr_hendra', borrower: 'usr_agus', request: 'req_tangga_agus', startOffset: -2, endOffset: 2, status: 'active', returnedOffset: null, lateDays: 0 },
  { id: 'ln_proyektor', item: 'itm_proyektor', owner: 'usr_yuni', borrower: 'usr_bella', request: 'req_proyektor_bella', startOffset: -5, endOffset: 3, status: 'active', returnedOffset: null, lateDays: 0 },
  { id: 'ln_kompor', item: 'itm_kompor', owner: 'usr_fajar', borrower: 'usr_hana', request: 'req_kompor_hana', startOffset: -10, endOffset: -1, status: 'active', returnedOffset: null, lateDays: 0 },
  { id: 'ln_sepeda', item: 'itm_sepeda', owner: 'usr_hendra', borrower: 'usr_indra', request: 'req_sepeda_indra', startOffset: -3, endOffset: 1, status: 'active', returnedOffset: null, lateDays: 0 },

  { id: 'ln_hist_tenda', item: 'itm_tenda', owner: 'usr_fajar', borrower: 'usr_gita', request: 'req_hist_tenda', startOffset: -30, endOffset: -27, status: 'returned', returnedOffset: -27, lateDays: 0 },
  { id: 'ln_hist_speaker', item: 'itm_speaker', owner: 'usr_toni', borrower: 'usr_agus', request: 'req_hist_speaker', startOffset: -20, endOffset: -18, status: 'returned', returnedOffset: -18, lateDays: 0 },
  { id: 'ln_hist_vacuum', item: 'itm_vacuum', owner: 'usr_ratna', borrower: 'usr_bella', request: 'req_hist_vacuum', startOffset: -15, endOffset: -12, status: 'returned', returnedOffset: -12, lateDays: 0 },
  { id: 'ln_hist_kamera', item: 'itm_kamera', owner: 'usr_lestari', borrower: 'usr_farhan', request: 'req_hist_kamera', startOffset: -40, endOffset: -38, status: 'returned', returnedOffset: -39, lateDays: 0 },
  { id: 'ln_hist_kursi', item: 'itm_kursi', owner: 'usr_lestari', borrower: 'usr_gita', request: 'req_hist_kursi', startOffset: -12, endOffset: -10, status: 'returned', returnedOffset: -10, lateDays: 0 },
  { id: 'ln_hist_bor', item: 'itm_bor', owner: 'usr_ratna', borrower: 'usr_joko', request: 'req_hist_bor', startOffset: -8, endOffset: -6, status: 'returned', returnedOffset: -6, lateDays: 0 },
  { id: 'ln_hist_selang', item: 'itm_selang', owner: 'usr_sari', borrower: 'usr_eka', request: 'req_hist_selang', startOffset: -25, endOffset: -23, status: 'returned', returnedOffset: -20, lateDays: 3 },
];

export const queueEntries = [
  { id: 'que_proyektor_citra', item: 'itm_proyektor', request: 'req_proyektor_citra', user: 'usr_citra', position: 1, status: 'next', joinedOffset: -2 },
  { id: 'que_proyektor_doni', item: 'itm_proyektor', request: 'req_proyektor_doni', user: 'usr_doni', position: 2, status: 'waiting', joinedOffset: -1 },
  { id: 'que_proyektor_eka', item: 'itm_proyektor', request: 'req_proyektor_eka', user: 'usr_eka', position: 3, status: 'waiting', joinedOffset: 0 },
];

export const notifications = [
  { id: 'ntf_1', user: 'usr_ratna', type: 'request', title: 'Permintaan baru: Bor Listrik Bosch', body: 'Agus Setiawan ingin meminjam bor untuk 4 hari.', link: '#/dashboard?panel=masuk', hoursAgo: 2 },
  { id: 'ntf_2', user: 'usr_ratna', type: 'request', title: 'Permintaan baru: Vacuum Cleaner Sharp', body: 'Citra Maharani mengajukan peminjaman 3 hari.', link: '#/dashboard?panel=masuk', hoursAgo: 5 },
  { id: 'ntf_3', user: 'usr_citra', type: 'queue', title: 'Kamu giliran berikutnya', body: 'Antrean Proyektor Epson Full HD: posisi 1. Tunggu konfirmasi pemilik.', link: '#/antrean', hoursAgo: 7, isRead: true },
  { id: 'ntf_4', user: 'usr_hendra', type: 'due', title: 'Tangga dikembalikan dalam 2 hari', body: 'Peminjaman oleh Agus Setiawan berakhir 2 hari lagi.', link: '#/dashboard?panel=pinjaman', hoursAgo: 9 },
  { id: 'ntf_5', user: 'usr_hana', type: 'late', title: 'Pengembalian kompor terlambat', body: 'Batas pengembalian sudah lewat 1 hari. Segera hubungi pemilik.', link: '#/riwayat', hoursAgo: 20 },
  { id: 'ntf_6', user: 'usr_admin', type: 'moderation', title: '1 barang menunggu verifikasi', body: 'Tenda Gazebo 3x3 Meter dari Dimas Prakoso perlu ditinjau.', link: '#/admin?panel=moderation', hoursAgo: 22 },
  { id: 'ntf_7', user: 'usr_dimas', type: 'moderation', title: 'Barang sedang ditinjau admin', body: 'Tenda Gazebo 3x3 akan tampil setelah diverifikasi admin RT.', link: '#/barang-saya', hoursAgo: 23, isRead: true },
  { id: 'ntf_8', user: 'usr_fajar', type: 'request', title: 'Permintaan baru: Tenda Camping', body: 'Doni Ramadhan ingin meminjam tenda untuk camping.', link: '#/dashboard?panel=masuk', hoursAgo: 1 },
];

export const actions = [
  { id: 'act_gazebo', actor: 'usr_dimas', type: 'item.create', description: 'Menambahkan barang "Tenda Gazebo 3x3 Meter"', payload: { itemId: 'itm_gazebo' }, hoursAgo: 26, undone: false },
  {
    id: 'act_bor_update', actor: 'usr_ratna', type: 'item.update', description: 'Memperbarui "Bor Listrik Bosch GSB 550"',
    payload: {
      itemId: 'itm_bor',
      before: {
        name: 'Bor Listrik Bosch',
        description: 'Bor listrik 550W dengan mata bor. Bisa dipinjam tetangga.',
        deposit: 25000,
        rules: 'Kembalikan dalam kondisi bersih.',
      },
    },
    hoursAgo: 4, undone: false,
  },
];

export const auditLogs = [
  { id: 'aud_1', actor: 'usr_ratna', action: 'item.update', entityType: 'item', entityId: 'itm_bor', description: 'Ratna Wulandari memperbarui detail Bor Listrik Bosch GSB 550', hoursAgo: 4 },
  { id: 'aud_2', actor: 'usr_dimas', action: 'item.create', entityType: 'item', entityId: 'itm_gazebo', description: 'Dimas Prakoso menambahkan Tenda Gazebo 3x3 Meter', hoursAgo: 26 },
  { id: 'aud_3', actor: 'usr_yuni', action: 'request.approve', entityType: 'request', entityId: 'req_proyektor_bella', description: 'Yuni Astuti menyetujui peminjaman Proyektor Epson Full HD', hoursAgo: 120 },
  { id: 'aud_4', actor: 'usr_fajar', action: 'request.approve', entityType: 'request', entityId: 'req_kompor_hana', description: 'Fajar Nugroho menyetujui peminjaman Kompor Portable', hoursAgo: 240 },
  { id: 'aud_5', actor: 'usr_hendra', action: 'request.approve', entityType: 'request', entityId: 'req_tangga_agus', description: 'Hendra Saputra menyetujui peminjaman Tangga Aluminium', hoursAgo: 48 },
  { id: 'aud_6', actor: 'usr_admin', action: 'user.suspend', entityType: 'user', entityId: 'usr_joko', description: 'Admin meninjau laporan dan menutupnya tanpa sanksi', hoursAgo: 300 },
];

export const contactRequests = [
  { id: 'con_1', item: 'itm_bor', from: 'usr_agus', to: 'usr_ratna', message: 'Halo Bu Ratna, boleh saya tanya ukuran mata bor yang tersedia?', status: 'pending', hoursAgo: 3 },
];

export const reports = [
  { id: 'rep_1', reporter: 'usr_hana', targetType: 'item', targetId: 'itm_kompor', reason: 'Kondisi barang tidak sesuai deskripsi', details: 'Kompor datang dengan satu tungku yang sulit menyala.', status: 'open', hoursAgo: 18 },
  { id: 'rep_2', reporter: 'usr_doni', targetType: 'item', targetId: 'itm_gazebo', reason: 'Barang belum diverifikasi', details: 'Minta admin memeriksa kelayakan tenda gazebo.', status: 'resolved', hoursAgo: 40, resolvedHoursAgo: 20 },
];

export const settings = {
  community_name: 'RT 05 / RW 08 Sukamaju',
  city: 'Bandung',
  address: 'Perumahan Sukamaju, Kec. Cibiru',
  allow_queue: true,
  default_max_days: 7,
  require_admin_verification: false,
  contact_policy: 'on_approval',
  late_return_notice_days: 2,
  updated_at: null,
};
