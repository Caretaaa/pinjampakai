/**
 * Format & label helpers. Semua teks antarmuka berbahasa Indonesia.
 */

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];
const MONTHS_LONG = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAYS_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [y, m, d] = text.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toISODate(date) {
  const value = parseDate(date);
  if (!value) return '';
  return value.toISOString().slice(0, 10);
}

export function todayISO() {
  return toISODate(new Date());
}

export function addDays(iso, days) {
  const date = parseDate(iso);
  if (!date) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return toISODate(date);
}

export function dateShort(value) {
  const date = parseDate(value);
  if (!date) return '—';
  return `${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function dateLong(value) {
  const date = parseDate(value);
  if (!date) return '—';
  return `${date.getUTCDate()} ${MONTHS_LONG[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function dateRange(start, end) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return '—';
  if (toISODate(a) === toISODate(b)) return dateShort(start);
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const sameMonth = sameYear && a.getUTCMonth() === b.getUTCMonth();
  if (sameMonth) return `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS_SHORT[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
  return `${dateShort(start)} – ${dateShort(end)}`;
}

export function monthLabel(month) {
  if (!month) return '';
  const [y, m] = String(month).split('-').map(Number);
  return `${MONTHS_SHORT[(m || 1) - 1]} ${y}`;
}

export function dayNumber(value) {
  const date = parseDate(value);
  return date ? String(date.getUTCDate()).padStart(2, '0') : '—';
}

export function monthShortNumber(value) {
  const date = parseDate(value);
  return date ? MONTHS_SHORT[date.getUTCMonth()] : '—';
}

export function timeAgo(value) {
  const date = parseDate(value);
  if (!date) return '—';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'baru saja';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'kemarin';
  if (days < 30) return `${days} hari lalu`;
  if (days < 365) return `${Math.round(days / 30)} bulan lalu`;
  return `${Math.round(days / 365)} tahun lalu`;
}

export function daysFromToday(value) {
  const date = parseDate(value);
  if (!date) return 0;
  const today = parseDate(todayISO());
  return Math.round((date - today) / 86400000);
}

export function money(value) {
  const number = Number(value || 0);
  if (!number) return 'Gratis';
  return `Rp ${number.toLocaleString('id-ID')}`;
}

export function moneyValue(value) {
  return `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
}

export function distanceLabel(meters) {
  if (meters == null) return null;
  if (meters === 0) return 'Blok kamu';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters % 1000 === 0 ? 0 : 2)} km`;
}

export function initials(name) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function itemPhoto(item) {
  const photos = item?.photos;
  if (Array.isArray(photos) && photos[0]) return photos[0];
  if (typeof photos === 'string' && photos) {
    try {
      const parsed = JSON.parse(photos);
      if (Array.isArray(parsed) && parsed[0]) return parsed[0];
    } catch {
      return photos;
    }
  }
  return '/assets/item-fallback.svg';
}

export function plural(count, word, pluralWord = null) {
  return `${count} ${count === 1 ? word : pluralWord || word}`;
}

const STATUS_LABELS = {
  available: 'Tersedia',
  borrowed: 'Sedang dipinjam',
  inactive: 'Dijeda',
  pending: 'Menunggu jawaban',
  queued: 'Dalam antrean',
  waiting: 'Menunggu giliran',
  next: 'Giliran berikutnya',
  ready: 'Siap diambil',
  approved: 'Disetujui',
  active: 'Berjalan',
  returned: 'Selesai',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
  rejected: 'Ditolak',
  late: 'Terlambat',
  deleted: 'Dihapus',
  suspended: 'Ditangguhkan',
  open: 'Terbuka',
  resolved: 'Selesai',
  dismissed: 'Diabaikan',
  accepted: 'Disetujui',
  declined: 'Ditolak',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status || '—';
}

const STATUS_TONES = {
  available: 'available',
  borrowed: 'borrowed',
  inactive: 'neutral',
  pending: 'pending',
  queued: 'waiting',
  waiting: 'waiting',
  next: 'next',
  ready: 'ready',
  approved: 'available',
  active: 'available',
  returned: 'done',
  completed: 'done',
  cancelled: 'neutral',
  rejected: 'rejected',
  late: 'late',
  deleted: 'neutral',
  suspended: 'rejected',
  open: 'pending',
  resolved: 'done',
  dismissed: 'neutral',
  accepted: 'available',
  declined: 'rejected',
};

export function statusTone(status) {
  return STATUS_TONES[status] || 'neutral';
}

export function conditionTone(condition) {
  return condition === 'Perlu Perhatian' ? 'pending' : 'available';
}

export function durationLabel(days) {
  const number = Number(days || 0);
  return number === 1 ? '1 hari' : `${number} hari`;
}

export function monthGrid(year, monthIndex) {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const startOffset = (first.getUTCDay() + 6) % 7; // Senin = 0
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(toISODate(new Date(Date.UTC(year, monthIndex, day))));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { weeks, first, daysInMonth };
}

export function monthTitle(year, monthIndex) {
  return `${MONTHS_LONG[monthIndex]} ${year}`;
}

export const DOW_LABELS = DAYS_SHORT;
export const MONTH_NAMES = MONTHS_LONG;
