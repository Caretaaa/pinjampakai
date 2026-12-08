import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { lucideIcon } from '../core/lucide.js';
import { themeToggleButton } from '../core/theme.js';
import { link, field } from './formHelpers.js';

export function authFrame({ title, sub, form, bottom, note = null }) {
  return el(
    'div',
    { class: 'pp-auth' },
    aside(),
    el(
      'div',
      { class: 'pp-auth__panel' },
      el(
        'div',
        { class: 'pp-auth__card' },
        el(
          'div',
          { class: 'pp-auth__top' },
          el(
            'div',
            { class: 'pp-auth__mobile-brand' },
            el('img', { src: '/assets/logo-mark.svg', alt: '', width: 40, height: 40 }),
            el('span', { class: 'pp-footer__brand-name' }, 'Pinjam', el('span', { text: 'Pakai' })),
          ),
          themeToggleButton({ className: 'pp-theme-toggle--auth' }),
        ),
        el('h1', { class: 'pp-auth__title', text: title }),
        el('p', { class: 'pp-auth__sub', text: sub }),
        form,
        note,
        bottom,
      ),
    ),
  );
}

function aside() {
  return el(
    'aside',
    { class: 'pp-auth__aside' },
    el(
      'div',
      { class: 'pp-auth__aside-brand' },
      el('img', { src: '/assets/logo-mark.svg', alt: '', width: 44, height: 44 }),
      el('span', { class: 'pp-brand__name' }, 'Pinjam', el('span', { text: 'Pakai' })),
    ),
    el(
      'div',
      { class: 'pp-stack', style: { gap: '24px' } },
      el('h2', { class: 'pp-auth__aside-title', text: 'Barang nganggur di rumah, manfaatnya di tetangga.' }),
      el('p', {
        class: 'pp-auth__aside-copy',
        text: 'Satu akun untuk meminjam, meminjamkan, dan mengatur antrean barang komunitas RT/RW. Tanpa iklan, tanpa biaya tersembunyi.',
      }),
      el(
        'div',
        { class: 'pp-auth__points' },
        point('shield', 'Aman & teratur', 'Permintaan dicatat, persetujuan pemilik, dan pengembalian terekam.'),
        point('clock', 'Antrean adil', 'Sistem FIFO: siapa lebih dulu mengajukan, lebih dulu mendapat giliran.'),
        point('leaf', 'Ramah lingkungan', 'Mengurangi pembelian barang yang hanya dipakai sekali atau dua kali.'),
      ),
    ),
    el(
      'blockquote',
      { class: 'pp-auth__aside-quote' },
      el('span', { text: '“Kalau bor bisa dipinjam dari blok sebelah, kenapa harus beli baru?”' }),
      el('cite', { text: '— Warga Perumahan Sukamaju' }),
    ),
  );
}

function point(iconName, title, body) {
  return el(
    'div',
    { class: 'pp-auth__point' },
    el('span', { class: 'pp-auth__point-icon' }, icon(iconName, { size: 17 })),
    el('span', {}, el('strong', { text: title }), el('span', { text: body })),
  );
}

export function passwordField(label = 'Kata sandi', name = 'password', autocomplete = 'current-password') {
  const input = el('input', {
    class: 'pp-input',
    type: 'password',
    name,
    autocomplete,
    placeholder: 'Minimal 8 karakter',
    required: true,
  });
  const toggle = el(
    'button',
    {
      class: 'pp-password-toggle',
      type: 'button',
      title: 'Tampilkan kata sandi',
      'aria-label': 'Tampilkan kata sandi',
      onclick: () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        const title = show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi';
        toggle.title = title;
        toggle.setAttribute('aria-label', title);
        toggle.replaceChildren(lucideIcon(show ? 'eye-off' : 'eye', { size: 17 }));
      },
    },
    lucideIcon('eye', { size: 17 }),
  );
  const wrapper = el('div', { class: 'pp-password-wrap' }, input, toggle);
  return { wrapper: field(label, wrapper, name), input };
}

export function formError(textNode, message, input) {
  textNode.textContent = message || '';
  if (input) {
    input.closest('.pp-field')?.classList.toggle('is-invalid', Boolean(message));
    if (message) input.focus();
  }
}

export { link, field };
