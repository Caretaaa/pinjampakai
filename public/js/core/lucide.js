/**
 * Ikon Lucide (24×24, stroke 2, ujung bulat) untuk navigasi & aksi baru.
 * Data path diambil dari set Lucide; dibangun lewat createElementNS sehingga
 * tidak perlu innerHTML.
 */
const PATHS = {
  search: [
    'circle|11|11|8',
    'path|m21 21-4.3-4.3',
  ],
  plus: ['path|M5 12h14', 'path|M12 5v14'],
  compass: [
    'circle|12|12|10',
    'polygon|16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76',
  ],
  grid: [
    'rect|3|3|7|7|1', 'rect|14|3|7|7|1', 'rect|14|14|7|7|1', 'rect|3|14|7|7|1',
  ],
  'map-pin': [
    'path|M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0',
    'circle|12|10|3',
  ],
  clock: ['circle|12|12|10', 'polyline|12 6 12 12 16 14'],
  history: [
    'path|M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8',
    'path|M3 3v5h5', 'path|M12 7v5l4 2',
  ],
  dashboard: [
    'rect|3|3|7|9|1', 'rect|14|3|7|5|1', 'rect|14|12|7|9|1', 'rect|3|16|7|5|1',
  ],
  package: [
    'path|m7.5 4.27 9 5.15',
    'path|M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
    'path|m3.3 7 8.7 5 8.7-5', 'path|M12 22V12',
  ],
  help: [
    'circle|12|12|10', 'path|M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'path|M12 17h.01',
  ],
  heart: [
    'path|M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
  ],
  sun: [
    'circle|12|12|4', 'path|M12 2v2', 'path|M12 20v2',
    'path|m4.93 4.93 1.41 1.41', 'path|m17.66 17.66 1.41 1.41',
    'path|M2 12h2', 'path|M20 12h2',
    'path|m6.34 17.66-1.41 1.41', 'path|m19.07 4.93-1.41 1.41',
  ],
  moon: ['path|M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  menu: ['path|M4 7h16', 'path|M4 12h16', 'path|M4 17h16'],
  x: ['path|M18 6 6 18', 'path|M6 6l12 12'],
  'chevron-down': ['path|m6 9 6 6 6-6'],
  'chevron-right': ['path|m9 18 6-6-6-6'],
  'chevron-left': ['path|m15 18-6-6 6-6'],
  bell: [
    'path|M10.268 21a2 2 0 0 0 3.464 0',
    'path|M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326',
  ],
  user: ['path|M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'circle|12|7|4'],
  'log-out': [
    'path|M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4',
    'polyline|16 17 21 12 16 7', 'line|21|12|9|12',
  ],
  shield: [
    'path|M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  ],
  tag: [
    'path|M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z',
    'circle|7.5|7.5|0.6',
  ],
  list: ['path|M3 12h.01', 'path|M3 18h.01', 'path|M3 6h.01', 'path|M8 12h13', 'path|M8 18h13', 'path|M8 6h13'],
  store: [
    'path|m2 7 1.4-3h17.2L22 7', 'path|M4 7v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7',
    'path|M2 7h20', 'path|M9 21v-6h6v6',
  ],
  sparkles: [
    'path|m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
    'path|M19 17l.7 1.8L21.5 19.5l-1.8.7L19 22l-.7-1.8-1.8-.7 1.8-.7z',
  ],
  leaf: ['path|M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z', 'path|M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12'],
  inbox: ['path|M22 12h-6l-2 3h-4l-2-3H2', 'path|M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'],
  eye: ['path|M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0', 'circle|12|12|3'],
  'eye-off': [
    'path|m15 15-2.09 2.09A2 2 0 0 1 10.5 14.5',
    'path|M9.88 9.88a3 3 0 0 0 4.24 4.24',
    'path|m2 2 20 20',
    'path|M6.61 6.61A10.9 10.9 0 0 0 2.06 11.65a1 1 0 0 0 0 .7 10.75 10.75 0 0 0 3.5 4.6',
    'path|M10.6 2.2a10.9 10.9 0 0 1 1.4-.1c5 0 9.27 3.11 11 7.5a1 1 0 0 1 0 .7 10.9 10.9 0 0 1-1.7 3',
  ],
  lock: ['rect|4|10|16|11|2', 'path|M8 10V7a4 4 0 0 1 8 0v3'],
  mail: ['rect|3|5|18|14|2', 'path|m3.5 6.5 8.5 6 8.5-6'],
  key: ['circle|7.5|15.5|5.5', 'path|m21 2-9.6 9.6', 'path|m15.5 7.5 3 3L22 7l-3-3'],
  'arrow-right': ['path|M5 12h14', 'path|m13 6 6 6-6 6'],
  check: ['path|M20 6 9 17l-5-5'],
  sliders: ['path|M4 6h6M14 6h6M4 12h10M18 12h2M4 18h3M11 18h9', 'circle|12|6|2', 'circle|16|12|2', 'circle|9|18|2'],
  bookmark: ['path|m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z'],
  map: ['path|m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Z', 'path|M9 4v14M15 6v14'],
  'badge-check': ['path|m9 12 2 2 4-4', 'path|M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.78 4.78 4 4 0 0 1-6.74 0 4 4 0 0 1-4.78-4.78 4 4 0 0 1 0-6.75Z'],
};

const ATTRS = {
  path: ['d'],
  circle: ['cx', 'cy', 'r'],
  rect: ['x', 'y', 'width', 'height', 'rx'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
};

function nodeFor(part) {
  const [type, ...values] = part.split('|');
  const node = document.createElementNS('http://www.w3.org/2000/svg', type);
  (ATTRS[type] || []).forEach((attr, index) => {
    if (values[index] != null) node.setAttribute(attr, values[index]);
  });
  return node;
}

export function lucideIcon(name, { size = 18, className = '', stroke = 2, filled = false } = {}) {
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
  svg.setAttribute('class', `lucide lucide-${name}${className ? ` ${className}` : ''}`);
  for (const part of PATHS[name] || PATHS.tag) svg.appendChild(nodeFor(part));
  return svg;
}
