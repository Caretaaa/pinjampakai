import { AppError } from './errors.js';

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export function text(value, field, { min = 1, max = 500, required = true } = {}) {
  if (value == null || value === '') {
    if (required) throw AppError.validation(`${field} wajib diisi.`, { field });
    return '';
  }
  if (typeof value !== 'string') {
    throw AppError.validation(`${field} harus berupa teks.`, { field });
  }
  const cleaned = value.replace(CONTROL_CHARS, '').trim();
  if (cleaned.length < min) {
    throw AppError.validation(`${field} minimal ${min} karakter.`, { field });
  }
  if (cleaned.length > max) {
    throw AppError.validation(`${field} maksimal ${max} karakter.`, { field });
  }
  return cleaned;
}

export function email(value) {
  const cleaned = text(value, 'Email', { min: 5, max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) {
    throw AppError.validation('Format email tidak valid.', { field: 'email' });
  }
  return cleaned;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw AppError.validation('Kata sandi minimal 8 karakter.', { field: 'password' });
  }
  if (value.length > 128) {
    throw AppError.validation('Kata sandi terlalu panjang.', { field: 'password' });
  }
  return value;
}

export function integer(value, field, { min = 0, max = 1_000_000_000, required = true, fallback = 0 } = {}) {
  if (value == null || value === '') {
    if (required) throw AppError.validation(`${field} wajib diisi.`, { field });
    return fallback;
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw AppError.validation(`${field} harus bilangan bulat ${min}–${max}.`, { field });
  }
  return number;
}

export function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw AppError.validation(`${field} tidak valid.`, { field, allowed });
  }
  return value;
}

export function isoDate(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw AppError.validation(`${field} harus berformat YYYY-MM-DD.`, { field });
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw AppError.validation(`${field} bukan tanggal yang valid.`, { field });
  }
  return value;
}

/** Hanya URL http(s) absolut atau path upload lokal yang diizinkan. */
export function photoUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw AppError.validation('URL foto tidak valid.', { field: 'photos' });
  }
  const cleaned = value.trim();
  if (
    cleaned.startsWith('/uploads/') ||
    cleaned.startsWith('/assets/') ||
    cleaned.startsWith('/api/uploads/storage/')
  ) {
    return cleaned.slice(0, 500);
  }
  try {
    const url = new URL(cleaned);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocol');
    return cleaned.slice(0, 500);
  } catch {
    throw AppError.validation('Foto harus berupa URL http(s) atau hasil unggahan.', {
      field: 'photos',
    });
  }
}
