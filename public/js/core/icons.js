/**
 * Ikon SVG inline (stroke 2, 24×24) — dibangun via createElementNS agar tidak
 * memerlukan innerHTML. Nama ikon dipakai di seluruh UI.
 */
const PATHS = {
  search: ['circle|11|11|7.5', 'path|M20.5 20.5 16.6 16.6'],
  pin: ['path|M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z', 'circle|12|10|2.6'],
  bell: ['path|M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'path|M13.7 21a2 2 0 0 1-3.4 0'],
  chevronDown: ['path|m6 9 6 6 6-6'],
  chevronRight: ['path|m9 18 6-6-6-6'],
  chevronLeft: ['path|m15 18-6-6 6-6'],
  plus: ['path|M12 5v14', 'path|M5 12h14'],
  minus: ['path|M5 12h14'],
  home: ['path|m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z'],
  grid: ['rect|3|3|7|8|2', 'rect|14|3|7|5|2', 'rect|14|12|7|9|2', 'rect|3|15|7|6|2'],
  compass: ['circle|12|12|9', 'path|m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3Z'],
  inbox: ['path|M22 12h-5.5l-1.8 2.6h-5.4L7.5 12H2', 'path|M5.4 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.4-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.8 1.1Z'],
  box: ['path|M21 8v8a2 2 0 0 1-1 1.7l-7 4a2 2 0 0 1-2 0l-7-4A2 2 0 0 1 3 16V8a2 2 0 0 1 1-1.7l7-4a2 2 0 0 1 2 0l7 4A2 2 0 0 1 21 8Z', 'path|m3.3 7 8.7 5 8.7-5', 'path|M12 22V12'],
  dashboard: ['rect|3|3|7|9|2', 'rect|14|3|7|5|2', 'rect|14|12|7|9|2', 'rect|3|16|7|5|2'],
  history: ['circle|12|12|9', 'path|M12 7v5l3.2 2'],
  help: ['circle|12|12|9.5', 'path|M9.2 9a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.2', 'path|M12 17.4h.01'],
  user: ['circle|12|8|4', 'path|M4 21a8 8 0 0 1 16 0'],
  users: ['circle|9|8|3.6', 'path|M2.5 21a6.5 6.5 0 0 1 13 0', 'path|M16 5.2a3.6 3.6 0 0 1 0 5.6', 'path|M18 14.4a6.5 6.5 0 0 1 3.5 6.6'],
  logout: ['path|M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'path|m16 17 5-5-5-5', 'path|M21 12H9'],
  menu: ['path|M4 7h16M4 12h16M4 17h16'],
  x: ['path|M18 6 6 18M6 6l12 12'],
  check: ['path|M20 6 9 17l-5-5'],
  checkCircle: ['circle|12|12|9.5', 'path|m8.4 12.2 2.6 2.6 4.6-5.2'],
  alert: ['path|M10.3 3.9 2.4 17.4A2 2 0 0 0 4.1 20h15.8a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0Z', 'path|M12 9v4', 'path|M12 17h.01'],
  info: ['circle|12|12|9.5', 'path|M12 11v5', 'path|M12 7.6h.01'],
  calendar: ['rect|3|5|18|16|3', 'path|M8 3v4M16 3v4M3 10h18'],
  clock: ['circle|12|12|9', 'path|M12 7v5l3.2 2'],
  star: ['path|M12 3.2l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.9-5.4 2.9 1-6L3.3 9.6l6-.9Z'],
  shield: ['path|M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10Z', 'path|m8.8 11.8 2.2 2.2 4.2-4.4'],
  wrench: ['path|M14.5 6.5a4 4 0 0 0 5 5L11 20a3 3 0 0 1-4.2-4.2Z', 'path|m14.5 6.5 3-3a4 4 0 0 1 0 5.6l-1 1'],
  hammer: ['path|m14 6 4 4', 'path|M3 21l7.5-7.5', 'path|m11 4.5 3.5-1.5 5.5 5.5-1.5 3.5-3 1-4.5-4.5Z'],
  leaf: ['path|M4 20C3 12 8 4 20 4c0 12-8 17-16 16Z', 'path|M8 16c2-4 5-6 9-7.5'],
  tent: ['path|M3 20 12 4l9 16Z', 'path|M12 4v16', 'path|m8 20 4-7 4 7'],
  camera: ['path|M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z', 'circle|12|13|3.4'],
  plug: ['path|M9 3v5M15 3v5', 'path|M6 8h12v3a6 6 0 0 1-12 0Z', 'path|M12 17v4'],
  bike: ['circle|5.5|17.5|3.5', 'circle|18.5|17.5|3.5', 'path|m6 17 4.5-7H16l-2-4h-2', 'path|m12 10 3 7.5'],
  sparkles: ['path|m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6Z', 'path|m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z'],
  trash: ['path|M4 7h16', 'path|M10 3h4l1 4H9Z', 'path|M6 7l1 14h10l1-14', 'path|M10 11v6M14 11v6'],
  edit: ['path|M12 20h9', 'path|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  arrowRight: ['path|M5 12h14', 'path|m13 6 6 6-6 6'],
  arrowUpRight: ['path|M7 17 17 7', 'path|M8 7h9v9'],
  upload: ['path|M12 16V4', 'path|m7 9 5-5 5 5', 'path|M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3'],
  filter: ['path|M3 5h18l-7 8v6l-4 2v-8Z'],
  sliders: ['path|M4 6h6M14 6h6M4 12h10M18 12h2M4 18h3M11 18h9', 'circle|12|6|2', 'circle|16|12|2', 'circle|9|18|2'],
  refresh: ['path|M20 11a8 8 0 1 0-2.3 6', 'path|M20 4v7h-7'],
  undo: ['path|M3 8v6h6', 'path|M3.5 14a8.5 8.5 0 1 0 2.2-8.6L3 8'],
  flag: ['path|M4 21V4', 'path|M4 4h12l-1.5 4L16 12H4'],
  settings: ['circle|12|12|3', 'path|M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.5-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z'],
  list: ['path|M8 6h13M8 12h13M8 18h13', 'path|M3.5 6h.01M3.5 12h.01M3.5 18h.01'],
  send: ['path|M21 3 10.5 13.5', 'path|M21 3 14 21l-3.5-7.5L3 10Z'],
  phone: ['path|M6.5 3h3l1.5 5-2 1.5a12 12 0 0 0 5.5 5.5L16 13l5 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.2 2 2 0 0 1 6.5 3Z'],
  whatsapp: ['path|M20.5 11.7a8.5 8.5 0 0 1-12.6 7.4L3 20l.9-4.7a8.5 8.5 0 1 1 16.6-3.6Z', 'path|M8.1 7.9c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.7 1.7c.1.2.1.4-.1.6l-.5.6c-.2.2-.2.4 0 .6.4.7 1 1.3 1.7 1.7.2.1.4.1.6-.1l.6-.7c.2-.2.4-.2.6-.1l1.7.8c.3.1.4.3.4.5 0 .3-.1.8-.5 1.1-.4.4-1 .6-1.6.5-1-.2-2.4-.9-3.7-2.1-1.1-1.1-1.9-2.5-2-3.5-.1-.7.1-1.2.4-1.5Z'],
  lock: ['rect|4|10|16|11|2', 'path|M8 10V7a4 4 0 0 1 8 0v3'],
  mail: ['rect|3|5|18|14|2', 'path|m3.5 6.5 8.5 6 8.5-6'],
  eye: ['path|M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z', 'circle|12|12|2.8'],
  heart: ['path|M20.4 5.6a5 5 0 0 0-7.1 0L12 6.9l-1.3-1.3a5 5 0 0 0-7.1 7.1L12 21l8.4-8.3a5 5 0 0 0 0-7.1Z'],
  trend: ['path|M3 17 9 11l4 4 8-8', 'path|M15 7h6v6'],
  award: ['circle|12|9|5.5', 'path|m8.5 13.5-1.5 8 5-3 5 3-1.5-8'],
  map: ['path|m9 4 6 2 6-2v14l-6 2-6-2-6 2V6Z', 'path|M9 4v14M15 6v14'],
  package: ['path|M12 3 3 7.5v9L12 21l9-4.5v-9Z', 'path|M3 7.5 12 12l9-4.5', 'path|M12 12v9'],
  tool: ['path|M14.5 6.5a4 4 0 0 0 5 5L11 20a3 3 0 0 1-4.2-4.2Z'],
  more: ['circle|5|12|1.4', 'circle|12|12|1.4', 'circle|19|12|1.4'],
  external: ['path|M14 4h6v6', 'path|M20 4 10 14', 'path|M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  sad: ['circle|12|12|9.5', 'path|M8.5 15.5a4.5 4.5 0 0 1 7 0', 'path|M9 9.5h.01M15 9.5h.01'],
};

function build(part) {
  const [type, ...values] = part.split('|');
  const node = document.createElementNS('http://www.w3.org/2000/svg', type);
  const map = {
    path: ['d'],
    circle: ['cx', 'cy', 'r'],
    rect: ['x', 'y', 'width', 'height', 'rx'],
    line: ['x1', 'y1', 'x2', 'y2'],
    polygon: ['points'],
  };
  (map[type] || []).forEach((attr, index) => {
    if (values[index] != null) node.setAttribute(attr, values[index]);
  });
  return node;
}

export function icon(name, { size = 18, className = '', stroke = 2, filled = false } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', filled ? 'none' : 'currentColor');
  svg.setAttribute('stroke-width', String(stroke));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  for (const part of PATHS[name] || PATHS.box) svg.appendChild(build(part));
  return svg;
}

/** Ikon untuk kategori (fallback ke kotak). */
export function categoryIcon(name) {
  const aliases = {
    tool: 'wrench', hammer: 'hammer', drill: 'tool', wrench: 'wrench', ladder: 'trend',
    leaf: 'leaf', mower: 'leaf', hose: 'refresh', plug: 'plug', projector: 'box',
    camera: 'camera', speaker: 'plug', tent: 'tent', stove: 'plug', chair: 'box',
    home: 'home', vacuum: 'box', broom: 'tool', ball: 'compass', bike: 'bike',
    dumbbell: 'package', party: 'sparkles', box: 'box', utensils: 'plug',
    baby: 'user', book: 'list',
  };
  return icon(aliases[name] || 'box');
}
