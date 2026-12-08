import { el, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import {
  monthGrid,
  monthTitle,
  DOW_LABELS,
  todayISO,
  toISODate,
  addDays,
} from '../core/format.js';

/**
 * Kalender ketersediaan: menandai tanggal yang sedang dipinjam dan memilih
 * rentang tanggal peminjaman. Tanggal lampau dan tanggal terpakai nonaktif.
 */
export function availabilityCalendar({ loan = null, onSelect = () => {} } = {}) {
  const today = toISODate(new Date());
  const base = new Date(`${today}T00:00:00Z`);
  const state = {
    year: base.getUTCFullYear(),
    monthIndex: base.getUTCMonth(),
    start: null,
    end: null,
  };

  const root = el('div', { class: 'pp-cal' });
  const head = el('div', { class: 'pp-cal__head' });
  const monthLabel = el('span', { class: 'pp-cal__month' });
  const prev = el(
    'button',
    { class: 'pp-cal__nav', type: 'button', 'aria-label': 'Bulan sebelumnya', onclick: () => shift(-1) },
    icon('chevronLeft', { size: 12 }),
  );
  const next = el(
    'button',
    { class: 'pp-cal__nav', type: 'button', 'aria-label': 'Bulan berikutnya', onclick: () => shift(1) },
    icon('chevronRight', { size: 12 }),
  );
  head.append(monthLabel, el('div', { class: 'pp-cal__nav' }, prev, next));

  const grid = el('div', { class: 'pp-cal__grid' });
  root.append(head, grid);

  function shift(delta) {
    let month = state.monthIndex + delta;
    let year = state.year;
    if (month < 0) { month = 11; year -= 1; }
    if (month > 11) { month = 0; year += 1; }
    if (year < base.getUTCFullYear() || (year === base.getUTCFullYear() && month < base.getUTCMonth())) return;
    state.monthIndex = month;
    state.year = year;
    draw();
  }

  function isBlocked(iso) {
    if (!loan) return false;
    return iso >= loan.start_date && iso <= loan.end_date;
  }

  function draw() {
    monthLabel.textContent = monthTitle(state.year, state.monthIndex);
    prev.disabled =
      state.year === base.getUTCFullYear() && state.monthIndex === base.getUTCMonth();
    clear(grid);
    for (const label of DOW_LABELS) {
      grid.appendChild(el('span', { class: 'pp-cal__dow', text: label }));
    }
    const { weeks } = monthGrid(state.year, state.monthIndex);
    for (const week of weeks) {
      for (const iso of week) {
        if (!iso) {
          grid.appendChild(el('span', {}));
          continue;
        }
        const blocked = iso < today || isBlocked(iso);
        const selected = iso === state.start || iso === state.end;
        const inRange =
          state.start && state.end && iso > state.start && iso < state.end;
        const day = el('button', {
          class: [
            'pp-cal__day',
            blocked ? 'is-blocked' : '',
            selected ? 'is-selected' : '',
            inRange ? 'is-in-range' : '',
            iso === state.start && state.end ? 'is-range-start' : '',
            iso === state.end && state.start ? 'is-range-end' : '',
          ].filter(Boolean).join(' '),
          type: 'button',
          disabled: blocked,
          title: blocked ? (isBlocked(iso) ? 'Sedang dipinjam' : 'Tanggal lampau') : iso,
          onclick: () => {
            if (!state.start || state.end || iso < state.start) {
              state.start = iso;
              state.end = null;
            } else {
              state.end = iso;
            }
            draw();
            onSelect(state.start, state.end);
          },
        }, String(Number(iso.slice(-2))));
        grid.appendChild(day);
      }
    }
  }

  draw();

  return {
    node: root,
    setSelection(start, end) {
      state.start = start || null;
      state.end = end || null;
      draw();
    },
    getSelection: () => ({ start: state.start, end: state.end }),
  };
}
