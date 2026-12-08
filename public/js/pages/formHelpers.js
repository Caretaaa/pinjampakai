import { el } from '../core/dom.js';

export function field(label, control, name = '', { required = false, hint = '' } = {}) {
  return el(
    'label',
    { class: 'pp-field' },
    el(
      'span',
      { class: 'pp-label' },
      el('span', { text: label }),
      required ? el('span', { class: 'pp-req', text: ' *' }) : null,
      hint ? el('span', { class: 'pp-label__hint', text: hint }) : null,
    ),
    control,
    name ? el('span', { class: 'pp-error-text', 'data-error-for': name }) : null,
  );
}

export function textInput(name, {
  type = 'text', placeholder = '', value = '', required = false, autocomplete = 'on', min = null, max = null,
} = {}) {
  return el('input', {
    class: 'pp-input',
    type,
    name,
    placeholder,
    value,
    required,
    autocomplete,
    min,
    max,
  });
}

export function selectInput(name, options = [], value = '') {
  return el(
    'select',
    { class: 'pp-select', name },
    options.map((option) =>
      el('option', {
        value: option.value,
        text: option.label,
        selected: option.value === value ? true : null,
        disabled: option.disabled || null,
      }),
    ),
  );
}

export function link(href, label, className = '') {
  return el('a', { class: className, href: `#${href}` }, el('span', { text: label }));
}
