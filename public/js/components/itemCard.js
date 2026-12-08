import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { lucideIcon } from '../core/lucide.js';
import * as wishlist from '../core/wishlist.js';
import {
  itemPhoto,
  distanceLabel,
  conditionTone,
  money,
} from '../core/format.js';
import { badge, avatar, statusBadge, toast } from './ui.js';

/**
 * Kartu barang untuk grid marketplace. Foto besar, status di atas media,
 * informasi pemilik di kaki kartu.
 */
export function itemCard(item, { showDistance = true } = {}) {
  const href = `#/barang/${item.id}`;
  const distance = showDistance ? distanceLabel(item.distance_m) : null;

  const media = el(
    'a',
    { class: 'pp-item-card__media', href, 'aria-label': item.name, tabindex: '-1' },
    el('img', {
      src: itemPhoto(item),
      alt: item.name,
      loading: 'lazy',
      onerror: (event) => {
        event.currentTarget.src = '/assets/item-fallback.svg';
      },
    }),
  );

  if (item.availability && item.availability !== 'available') {
    media.appendChild(
      el('span', { class: 'pp-item-card__status' }, statusBadge(item.availability)),
    );
  } else if (item.queue_count > 0) {
    media.appendChild(
      el('span', { class: 'pp-item-card__status' }, badge('Antrean ' + item.queue_count, 'waiting')),
    );
  }

  if (distance) {
    media.appendChild(
      el(
        'span',
        { class: 'pp-item-card__distance' },
        icon('pin', { size: 11 }),
        el('span', { text: distance }),
      ),
    );
  }

  // Wishlist: tombol di luar anchor agar HTML tetap valid.
  const wish = el('button', {
    class: `pp-wish${wishlist.has(item.id) ? ' is-active' : ''}`,
    type: 'button',
    'aria-label': wishlist.has(item.id) ? 'Hapus dari tersimpan' : 'Simpan barang',
    'aria-pressed': wishlist.has(item.id) ? 'true' : 'false',
    onclick: (event) => {
      event.preventDefault();
      event.stopPropagation();
      const { added } = wishlist.toggle(item);
      wish.classList.toggle('is-active', added);
      wish.setAttribute('aria-pressed', added ? 'true' : 'false');
      wish.setAttribute('aria-label', added ? 'Hapus dari tersimpan' : 'Simpan barang');
      wish.replaceChildren(lucideIcon('heart', { size: 16, filled: added }));
      toast({
        title: added ? 'Disimpan' : 'Dihapus dari tersimpan',
        body: item.name,
        tone: added ? 'success' : 'info',
        timeout: 2200,
      });
    },
  }, lucideIcon('heart', { size: 16, filled: wishlist.has(item.id) }));

  const mediaWrap = el('div', { class: 'pp-item-card__media-wrap' }, media, wish);

  const priceText = item.deposit
    ? money(item.deposit)
    : item.fee
      ? money(item.fee)
      : 'Gratis';

  const meta = el(
    'div',
    { class: 'pp-item-card__meta' },
    badge(item.condition, conditionTone(item.condition), true),
    el('span', { class: 'pp-dot' }),
    el('span', { class: 'pp-truncate', text: item.category?.name || 'Tanpa kategori' }),
  );

  const location = el(
    'div',
    { class: 'pp-item-card__location' },
    lucideIcon('map-pin', { size: 11 }),
    el('span', { class: 'pp-truncate', text: item.block?.name || item.owner?.block_name || 'Komunitas' }),
    distance ? el('span', { text: `· ${distance}` }) : null,
  );

  const foot = el(
    'div',
    { class: 'pp-item-card__foot' },
    el(
      'span',
      { class: 'pp-owner' },
      avatar(item.owner, 'sm'),
      el(
        'span',
        { class: 'pp-owner__name pp-truncate', text: item.owner?.name || 'Warga' },
      ),
    ),
    el(
      'a',
      { class: 'pp-item-card__action', href },
      el('span', { text: 'Lihat' }),
      icon('arrowRight', { size: 13 }),
    ),
  );

  return el(
    'article',
    { class: 'pp-item-card' },
    mediaWrap,
    el(
      'div',
      { class: 'pp-item-card__body' },
      el(
        'div',
        { class: 'pp-item-card__top' },
        el('h3', { class: 'pp-item-card__title' }, el('a', { href, text: item.name })),
        el(
          'span',
          { class: 'pp-item-card__price' },
          priceText,
          el('small', { text: item.deposit ? 'deposit' : item.fee ? 'biaya' : 'tanpa biaya' }),
        ),
      ),
      meta,
      location,
      foot,
    ),
  );
}

export function itemGrid(items, options) {
  const grid = el('div', { class: 'pp-item-grid' });
  for (const item of items) grid.appendChild(itemCard(item, options));
  return grid;
}

export function itemMini(item) {
  return el(
    'a',
    { class: 'pp-request-row__thumb-link', href: `#/barang/${item.id}`, 'aria-label': item.name },
    el('img', {
      class: 'pp-request-row__thumb',
      src: itemPhoto(item),
      alt: item.name,
      loading: 'lazy',
      onerror: (event) => {
        event.currentTarget.src = '/assets/item-fallback.svg';
      },
    }),
  );
}
