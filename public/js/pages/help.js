import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { pageHead, alert } from '../components/ui.js';

const FAQS = [
  {
    q: 'Bagaimana cara meminjam barang?',
    a: 'Cari barang di marketplace, buka detailnya, lalu pilih tanggal mulai dan selesai. Pemilik mendapat notifikasi dan dapat menyetujui atau menolak. Jika ada biaya sewa, selesaikan pembayaran Midtrans; setelah siap diambil, atur serah-terima lewat Inbox.',
  },
  {
    q: 'Apa yang terjadi kalau barang sedang dipinjam?',
    a: 'Pengajuanmu otomatis masuk antrean FIFO. Posisi antrean dihitung dari waktu pengajuan; tidak ada yang bisa menyelingi. Saat barang dikembalikan, peminjam pertama naik ke status “siap diambil” dan pemilik mengonfirmasi serah terima.',
  },
  {
    q: 'Apakah saya harus membayar?',
    a: 'Sebagian besar barang gratis. Pemilik bisa menetapkan deposit yang dikembalikan setelah barang selesai dan biaya pemeliharaan kecil. Keduanya ditampilkan jelas di halaman detail sebelum kamu mengajukan.',
  },
  {
    q: 'Bagaimana privasi nomor telepon dijaga?',
    a: 'Email dan nomor telepon tidak tampil di kartu barang atau profil publik. Chat Inbox tersedia untuk pesanan yang sudah siap. Tombol WhatsApp hanya muncul setelah pembayaran berhasil jika pemilik mengaktifkannya untuk barang tersebut.',
  },
  {
    q: 'Bagaimana cara memakai Inbox dan WhatsApp?',
    a: 'Buka Inbox dari menu setelah pesanan siap untuk mengirim pesan di PinjamPakai. Jika pemilik mengizinkan WhatsApp, tombolnya juga muncul di pesanan setelah pembayaran berhasil.',
  },
  {
    q: 'Bagaimana cara membaca notifikasi?',
    a: 'Angka di ikon lonceng menunjukkan notifikasi yang belum dibaca. Tekan notifikasi lalu pilih “Buka” untuk menuju permintaan atau pesanan terkait. Gunakan “Tandai semua dibaca” jika ingin membersihkan jumlahnya.',
  },
  {
    q: 'Bisakah saya membatalkan permintaan?',
    a: 'Bisa, selama status masih menunggu, dalam antrean, atau siap diambil. Pembatalan otomatis menyusun ulang antrean agar tidak ada posisi kosong.',
  },
  {
    q: 'Apa yang bisa dibatalkan dengan undo?',
    a: 'Undo LIFO hanya berlaku untuk aksi aman: penambahan/perubahan/penghapusan barang, penambahan kategori, dan penambahan blok selama belum dipakai transaksi. Persetujuan, penolakan, dan pengembalian bersifat final dan hanya tercatat di audit.',
  },
  {
    q: 'Bagaimana jarak “terdekat” dihitung?',
    a: 'Setiap blok adalah simpul graph dengan sisi berbobot jarak meter. Kami menjalankan algoritma Dijkstra dari blok yang kamu pilih, lalu mengurutkan barang berdasarkan hasil tersebut.',
  },
  {
    q: 'Saya menemukan barang bermasalah, apa yang harus dilakukan?',
    a: 'Buka halaman barang lalu tekan “Laporan barang”. Laporan masuk ke panel admin RT dan identitas pelapor tidak ditampilkan ke pemilik.',
  },
];

const STEPS = [
  {
    title: 'Daftar & pilih blok',
    body: 'Gunakan email komunitas dan pilih blok tempat tinggal agar jarak dan antrean sesuai lokasimu.',
  },
  {
    title: 'Telusuri barang',
    body: 'Saring berdasarkan kategori, kondisi, status, blok, jarak, atau tanggal ketersediaan yang kamu butuhkan.',
  },
  {
    title: 'Ajukan peminjaman',
    body: 'Tentukan tanggal dan tulis catatan singkat. Jika barang sedang dipinjam, kamu otomatis masuk antrean.',
  },
  {
    title: 'Ambil & kembalikan',
    body: 'Bayar biaya sewa jika ada, lalu atur pengambilan di Inbox. Setelah barang kembali, tandai pengembalian agar antrean bergerak.',
  },
];

function faq(item, index) {
  const answer = el('div', { class: 'pp-faq__a', text: item.a, id: `faq-a-${index}` });
  const button = el(
    'button',
    {
      class: 'pp-faq__q',
      type: 'button',
      'aria-expanded': 'false',
      'aria-controls': `faq-a-${index}`,
      onclick: () => {
        const open = box.classList.toggle('is-open');
        button.setAttribute('aria-expanded', open ? 'true' : 'false');
      },
    },
    el('span', { text: item.q }),
    icon('chevronDown', { size: 16 }),
  );
  const box = el('section', { class: 'pp-faq' }, button, answer);
  return box;
}

function step(number, item) {
  return el(
    'div',
    { class: 'pp-step' },
    el('strong', { text: item.title }),
    el('p', { text: item.body }),
  );
}

export async function render() {
  const wrap = el('div', { class: 'container page' });
  wrap.appendChild(
    pageHead({
      eyebrow: 'Panduan warga',
      title: 'Bantuan & pertanyaan umum',
      sub: 'Semua yang perlu diketahui untuk meminjam, meminjamkan, dan menjaga antrean komunitas tetap adil.',
    }),
  );

  wrap.appendChild(
    el(
      'div',
      { class: 'pp-help' },
      el(
        'div',
        {},
        el('section', { class: 'pp-card', style: { marginBottom: 'var(--pp-space-5)' } },
          el('div', { class: 'pp-card__body' },
            el('h2', { style: { marginBottom: '16px' }, text: 'Empat langkah singkat' }),
            el('div', { class: 'pp-steps' }, STEPS.map((item, index) => step(index, item))),
          ),
        ),
        el('h2', { style: { marginBottom: '14px' }, text: 'Pertanyaan yang sering ditanyakan' }),
        FAQS.map((item, index) => faq(item, index)),
      ),
      el(
        'aside',
        { class: 'pp-help-nav' },
        el('a', { href: '#/pasang-barang' }, icon('plus', { size: 15 }), el('span', { text: 'Pasang barang baru' })),
        el('a', { href: '#/antrean' }, icon('clock', { size: 15 }), el('span', { text: 'Cek antrean' })),
        el('a', { href: '#/riwayat' }, icon('history', { size: 15 }), el('span', { text: 'Lihat riwayat' })),
        el('a', { href: '#/struktur' }, icon('list', { size: 15 }), el('span', { text: 'Cara kerja teknis' })),
        el('div', { class: 'pp-alert pp-alert--info' }, icon('shield', { size: 17 }), el('div', {}, el('strong', { text: 'Butuh bantuan admin?' }), el('span', { text: 'Hubungi pengurus RT/RW. Laporan dari halaman barang langsung masuk ke panel admin.' }))),
      ),
    ),
  );

  return wrap;
}
