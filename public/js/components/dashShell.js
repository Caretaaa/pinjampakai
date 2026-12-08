import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar } from './ui.js';
import { getState, isAdmin } from '../core/store.js';

/**
 * Kerangka dashboard: sidebar desktop + slide-over pada layar kecil.
 * `groups` berisi tautan navigasi; `content` adalah konten halaman.
 */
export function dashShell({ active = '/dashboard', groups = [], content, head = null }) {
  const state = getState();
  const sidebar = el('aside', { class: 'pp-sidebar', id: 'pp-dash-sidebar', 'aria-label': 'Navigasi dashboard' });
  const scrim = el('div', { class: 'pp-sidebar-scrim' });

  sidebar.appendChild(
    el(
      'div',
      { class: 'pp-sidebar__brand' },
      el('a', { class: 'pp-brand', href: '#/' }, el('img', { class: 'pp-brand__mark', src: '/assets/logo-mark.svg', alt: '', width: 34, height: 34 }), el('span', { class: 'pp-brand__name' }, 'Pinjam', el('span', { text: 'Pakai' }))),
      el('button', {
        class: 'pp-btn pp-btn--icon',
        type: 'button',
        'aria-label': 'Tutup menu',
        onclick: () => toggle(false),
      }, icon('x', { size: 18 })),
    ),
  );

  for (const group of groups) {
    const nav = el('div', { class: 'pp-navgroup' });
    nav.appendChild(el('div', { class: 'pp-navgroup__label', text: group.label }));
    for (const item of group.items) {
      if (item.adminOnly && !isAdmin()) continue;
      const link = el(
        'a',
        {
          class: `pp-navitem${item.href === active ? ' is-active' : ''}`,
          href: `#${item.href}`,
        },
        icon(item.icon || 'box', { size: 19 }),
        el('span', { text: item.label }),
        item.count ? el('span', { class: 'pp-navitem__count', text: String(item.count) }) : null,
      );
      nav.appendChild(link);
    }
    sidebar.appendChild(nav);
  }

  sidebar.appendChild(
    el(
      'div',
      { class: 'pp-sidebar__foot' },
      el(
        'div',
        { class: 'pp-sidebar__user' },
        avatar(state.user, 'sm'),
        el(
          'div',
          { class: 'pp-grow' },
          el('div', { class: 'pp-sidebar__user-name pp-truncate', text: state.user?.name || '' }),
          el('div', { class: 'pp-sidebar__user-meta', text: state.user?.role === 'admin' ? 'Admin RT' : state.user?.block_name || 'Warga' }),
        ),
      ),
      el('a', { class: 'pp-btn pp-btn--secondary pp-btn--sm pp-btn--block', href: '#/pasang-barang' }, icon('plus', { size: 14 }), el('span', { text: 'Pasang barang' })),
    ),
  );

  function toggle(open) {
    const isOpen = open ?? !sidebar.classList.contains('is-open');
    sidebar.classList.toggle('is-open', isOpen);
    scrim.classList.toggle('is-open', isOpen);
    document.body.classList.toggle('pp-no-scroll', isOpen);
  }

  scrim.addEventListener('click', () => toggle(false));

  const body = el(
    'div',
    { class: 'pp-dash__body' },
    el(
      'main',
      { class: 'pp-dash__main' },
      head ||
        el(
          'div',
          { class: 'pp-row pp-row--between pp-row--wrap', style: { marginBottom: '18px' } },
          el('button', {
            class: 'pp-btn pp-btn--secondary pp-btn--sm',
            type: 'button',
            style: { display: 'none' },
            onclick: () => toggle(true),
          }),
        ),
      content,
    ),
  );

  // Tombol menu hanya muncul pada layar kecil.
  const menuButton = body.querySelector('button');
  if (menuButton) {
    menuButton.style.display = '';
    menuButton.classList.add('pp-show-mobile');
    menuButton.replaceChildren(icon('menu', { size: 16 }), el('span', { text: 'Menu' }));
  }

  return el('div', { class: 'pp-dash' }, scrim, sidebar, body);
}
