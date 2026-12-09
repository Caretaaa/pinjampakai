import { el, frag, clear, $ } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { initials, statusLabel, statusTone, money } from '../core/format.js';

/* ------------------------------------------------------------------ toast */

function toastRoot() {
  let root = document.getElementById('pp-toast-root');
  if (!root) {
    root = el('div', { class: 'pp-toast-stack', id: 'pp-toast-root', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(root);
  }
  return root;
}

const TOAST_TONES = {
  success: { icon: 'checkCircle', className: '' },
  error: { icon: 'alert', className: 'pp-toast--error' },
  warn: { icon: 'alert', className: 'pp-toast--warn' },
  info: { icon: 'info', className: 'pp-toast--info' },
};

export function toast({ title, body = '', tone = 'success', timeout = 4200 } = {}) {
  const config = TOAST_TONES[tone] || TOAST_TONES.success;
  const node = el(
    'div',
    { class: `pp-toast ${config.className}`, role: 'status' },
    el('span', { class: 'pp-toast__icon' }, icon(config.icon, { size: 14 })),
    el(
      'div',
      { class: 'pp-grow' },
      el('div', { class: 'pp-toast__title', text: title || '' }),
      body ? el('div', { class: 'pp-toast__body', text: body }) : null,
    ),
    el(
      'button',
      {
        class: 'pp-toast__close',
        type: 'button',
        'aria-label': 'Tutup notifikasi',
        onclick: () => dismiss(),
      },
      '×',
    ),
  );

  let timer = null;
  function dismiss() {
    clearTimeout(timer);
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 190);
  }
  toastRoot().appendChild(node);
  if (timeout) timer = setTimeout(dismiss, timeout);
  return dismiss;
}

export function toastError(error, fallback = 'Terjadi kesalahan.') {
  const message = error?.message || fallback;
  return toast({ title: 'Gagal', body: message, tone: 'error' });
}

/* ------------------------------------------------------------------ modal */

let activeModal = null;

export function openModal({
  title,
  subtitle = '',
  body,
  footer = null,
  wide = false,
  onClose = null,
  closeLabel = 'Tutup',
} = {}) {
  closeModal();

  const panel = el(
    'div',
    { class: `pp-modal__panel${wide ? ' pp-modal__panel--wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
    el(
      'div',
      { class: 'pp-modal__head' },
      el(
        'div',
        {},
        el('h2', { text: title || '' }),
        subtitle ? el('p', { text: subtitle }) : null,
      ),
      el(
        'button',
        { class: 'pp-modal__close', type: 'button', 'aria-label': closeLabel, onclick: () => closeModal() },
        icon('x', { size: 17 }),
      ),
    ),
    el('div', { class: 'pp-modal__body' }, body),
    footer ? el('div', { class: 'pp-modal__foot' }, footer) : null,
  );

  const modal = el(
    'div',
    { class: 'pp-modal', role: 'presentation' },
    el('div', { class: 'pp-modal__scrim', onclick: () => closeModal() }),
    panel,
  );

  document.body.appendChild(modal);
  document.body.classList.add('pp-no-scroll');
  requestAnimationFrame(() => modal.classList.add('is-open'));

  const onKey = (event) => {
    if (event.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', onKey);

  activeModal = {
    node: modal,
    panel,
    close() {
      document.removeEventListener('keydown', onKey);
      modal.classList.remove('is-open');
      document.body.classList.remove('pp-no-scroll');
      setTimeout(() => modal.remove(), 200);
      activeModal = null;
      onClose?.();
    },
  };

  const focusable = panel.querySelector(
    'input:not([type="hidden"]), select, textarea, button.pp-btn, a.pp-btn',
  );
  setTimeout(() => focusable?.focus(), 80);
  return activeModal;
}

export function closeModal() {
  activeModal?.close();
}

/* ---------------------------------------------------------------- confirm */

export function confirmDialog({
  title = 'Yakin?',
  body = '',
  confirmLabel = 'Lanjutkan',
  cancelLabel = 'Batal',
  tone = 'primary',
  requireText = null,
} = {}) {
  return new Promise((resolve) => {
    let input = null;
    const confirmBtn = el('button', {
      class: `pp-btn ${tone === 'danger' ? 'pp-btn--danger' : 'pp-btn--primary'}`,
      type: 'button',
      text: confirmLabel,
      disabled: Boolean(requireText),
      onclick: () => {
        if (requireText && input?.value.trim() !== requireText) return;
        resolve(true);
        modal.close();
      },
    });

    const content = el(
      'div',
      { class: 'pp-stack' },
      typeof body === 'string' ? el('p', { class: 'pp-small pp-muted', text: body }) : body,
      requireText
        ? el(
            'label',
            { class: 'pp-field' },
            el('span', { class: 'pp-label', text: `Ketik "${requireText}" untuk konfirmasi` }),
            (input = el('input', {
              class: 'pp-input',
              type: 'text',
              autocomplete: 'off',
              oninput: () => {
                confirmBtn.disabled = input.value.trim() !== requireText;
              },
            })),
          )
        : null,
    );

    const modal = openModal({
      title,
      body: content,
      footer: [
        el('button', {
          class: 'pp-btn pp-btn--ghost',
          type: 'button',
          text: cancelLabel,
          onclick: () => {
            modal.close();
            resolve(false);
          },
        }),
        confirmBtn,
      ],
      onClose: () => resolve(false),
    });
  });
}

/* -------------------------------------------------------------- primitives */

export function avatar(user, size = '') {
  const className = `pp-avatar${size ? ` pp-avatar--${size}` : ''}`;
  const node = el('span', { class: className, 'aria-hidden': 'true' });
  if (user?.avatar_url) {
    node.appendChild(el('img', { src: user.avatar_url, alt: '' }));
  } else {
    node.textContent = initials(user?.name);
  }
  return node;
}

export function badge(label, tone = 'neutral', plain = false) {
  return el('span', {
    class: `pp-badge pp-badge--${tone}${plain ? ' pp-badge--plain' : ''}`,
    text: label,
  });
}

export function statusBadge(status) {
  return badge(statusLabel(status), statusTone(status));
}

export function stars(rating, count = 0) {
  const value = Number(rating || 5);
  const wrap = el('span', { class: 'pp-stars', title: `Rating ${value.toFixed(1)} dari 5` });
  for (let i = 0; i < 5; i += 1) {
    wrap.appendChild(icon('star', { size: 12, filled: i < Math.round(value) }));
  }
  if (count) wrap.appendChild(el('span', { text: `(${count})` }));
  return wrap;
}

export function pageHead({ title, sub = '', actions = null, eyebrow = '' }) {
  return el(
    'div',
    { class: 'pp-page-head' },
    el(
      'div',
      {},
      eyebrow ? el('div', { class: 'pp-dash-head__eyebrow', text: eyebrow }) : null,
      el('h1', { class: 'pp-page-head__title', text: title }),
      sub ? el('p', { class: 'pp-page-head__sub', text: sub }) : null,
    ),
    actions ? el('div', { class: 'pp-page-head__actions' }, actions) : null,
  );
}

export function sectionHead({ title, sub = '', href = null, linkLabel = 'Lihat semua', action = null }) {
  return el(
    'div',
    { class: 'pp-section__head' },
    el(
      'div',
      { class: 'pp-section__headings' },
      el(
        'h2',
        { class: 'pp-section__title' },
        el('span', { text: title }),
        el('span', { class: 'pp-section__rule' }),
      ),
      sub ? el('p', { class: 'pp-section__sub', text: sub }) : null,
    ),
    action ||
      (href
        ? el(
            'a',
            { class: 'pp-section__more', href: href.startsWith('#') ? href : `#${href}` },
            el('span', { text: linkLabel }),
            icon('arrowRight', { size: 15 }),
          )
        : null),
  );
}

export function emptyState({ image = '/assets/empty-box.svg', title, body = '', actions = null, compact = false }) {
  return el(
    'div',
    { class: `pp-empty${compact ? ' pp-empty--compact' : ''}` },
    el('img', { src: image, alt: '', loading: 'lazy', width: compact ? 56 : 84, height: compact ? 56 : 84 }),
    el('h3', { text: title }),
    body ? el('p', { text: body }) : null,
    actions ? el('div', { class: 'pp-empty__actions' }, actions) : null,
  );
}

export function alert({ tone = 'info', title = '', body = '', iconName = null }) {
  const iconMap = { info: 'info', warn: 'alert', danger: 'alert', success: 'checkCircle' };
  return el(
    'div',
    { class: `pp-alert pp-alert--${tone}`, role: tone === 'danger' ? 'alert' : 'status' },
    icon(iconName || iconMap[tone] || 'info', { size: 17 }),
    el(
      'div',
      {},
      title ? el('strong', { text: title }) : null,
      body ? el('span', { text: body }) : null,
    ),
  );
}

export function breadcrumbs(items) {
  const nav = el('nav', { class: 'pp-breadcrumbs', 'aria-label': 'Remah roti' });
  items.forEach((item, index) => {
    if (index) nav.appendChild(icon('chevronRight', { size: 12 }));
    if (item.href) nav.appendChild(el('a', { href: item.href, text: item.label }));
    else nav.appendChild(el('span', { text: item.label, 'aria-current': 'page' }));
  });
  return nav;
}

export function tabs({ items, active, onChange }) {
  const wrap = el('div', { class: 'pp-tabs', role: 'tablist' });
  for (const item of items) {
    const btn = el(
      'button',
      {
        class: `pp-tab${item.value === active ? ' is-active' : ''}`,
        type: 'button',
        role: 'tab',
        'aria-selected': item.value === active ? 'true' : 'false',
        onclick: () => onChange(item.value),
      },
      el('span', { text: item.label }),
      item.count != null ? el('span', { class: 'pp-tab__count', text: String(item.count) }) : null,
    );
    wrap.appendChild(btn);
  }
  return wrap;
}

export function pagination({ page, total, limit, onChange }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  const wrap = el('div', { class: 'pp-pagination' });
  wrap.appendChild(
    el(
      'button',
      { type: 'button', disabled: page <= 1, 'aria-label': 'Halaman sebelumnya', onclick: () => onChange(page - 1) },
      icon('chevronLeft', { size: 14 }),
    ),
  );
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const end = Math.min(pages, start + 4);
  for (let i = start; i <= end; i += 1) {
    wrap.appendChild(
      el('button', {
        type: 'button',
        class: i === page ? 'is-active' : '',
        text: String(i),
        'aria-current': i === page ? 'page' : null,
        onclick: () => onChange(i),
      }),
    );
  }
  wrap.appendChild(
    el(
      'button',
      { type: 'button', disabled: page >= pages, 'aria-label': 'Halaman berikutnya', onclick: () => onChange(page + 1) },
      icon('chevronRight', { size: 14 }),
    ),
  );
  return wrap;
}

export function skeletonGrid(count = 8) {
  const grid = el('div', { class: 'pp-item-grid', 'aria-hidden': 'true' });
  for (let i = 0; i < count; i += 1) {
    grid.appendChild(
      el(
        'div',
        { class: 'pp-skel-card' },
        el('div', { class: 'pp-skel pp-skel--card' }),
        el(
          'div',
          { class: 'pp-skel-card__body' },
          el('div', { class: 'pp-skel pp-skel--title' }),
          el('div', { class: 'pp-skel pp-skel--text', style: { width: '55%' } }),
          el('div', { class: 'pp-skel pp-skel--text', style: { width: '80%' } }),
        ),
      ),
    );
  }
  return grid;
}

export function loadingBlock(label = 'Memuat…') {
  return el(
    'div',
    { class: 'pp-empty pp-empty--compact', role: 'status' },
    el('div', { class: 'pp-skel pp-skel--avatar', style: { width: '34px', height: '34px' } }),
    el('p', { class: 'pp-small pp-muted', text: label }),
  );
}

export function setButtonBusy(button, busy) {
  if (!button) return;
  button.classList.toggle('is-loading', Boolean(busy));
  button.disabled = Boolean(busy);
}

export function priceTag(deposit, fee = 0) {
  if (deposit) {
    return el(
      'span',
      { class: 'pp-item-card__price' },
      money(deposit),
      el('small', { text: 'deposit' }),
    );
  }
  if (fee) {
    return el(
      'span',
      { class: 'pp-item-card__price' },
      money(fee),
      el('small', { text: 'biaya' }),
    );
  }
  return el('span', { class: 'pp-item-card__price', text: 'Gratis' });
}

export function menuItem({ iconName, label, href = null, onClick = null, danger = false }) {
  const tag = href ? 'a' : 'button';
  return el(
    tag,
    {
      class: `pp-menu__item${danger ? ' pp-menu__item--danger' : ''}`,
      href,
      type: href ? null : 'button',
      onclick: onClick,
    },
    icon(iconName, { size: 16 }),
    el('span', { text: label }),
  );
}

export function kvRow(key, value) {
  return el(
    'div',
    { class: 'pp-kv__row' },
    el('span', { class: 'pp-kv__key', text: key }),
    el('span', { class: 'pp-kv__val' }, value),
  );
}

export function statCard({ label, value, note = '', iconName = 'box', tone = '' }) {
  return el(
    'div',
    { class: 'pp-stat' },
    el(
      'div',
      { class: 'pp-stat__top' },
      el('span', { class: 'pp-stat__label', text: label }),
      el('span', { class: `pp-stat__icon${tone ? ` pp-stat__icon--${tone}` : ''}` }, icon(iconName, { size: 15 })),
    ),
    el('div', { class: 'pp-stat__value', text: String(value) }),
    note ? el('div', { class: 'pp-stat__note' }, note) : null,
  );
}

export { clear, $, frag };
