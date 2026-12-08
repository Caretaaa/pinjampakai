/** Tema terang/gelap dengan persistensi localStorage (instan, tanpa reload). */
import { lucideIcon } from './lucide.js';

const KEY = 'pp_theme';
const INK = Object.freeze({
  duration: 1200,
  edgeRoughness: 42,
  turbulenceFrequency: 0.012,
  origin: 'click-point',
  droplets: 8,
  holes: 9,
  residueCorner: 'bottom-left',
  seedInterval: 90,
});
const SVG_NS = 'http://www.w3.org/2000/svg';

export function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function initTheme() {
  let theme = 'light';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'dark' || saved === 'light') theme = saved;
    else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) theme = 'dark';
  } catch {
    theme = 'light';
  }
  document.documentElement.dataset.theme = theme;
  return theme;
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = theme === 'dark' ? '#171c19' : '#f4f5f1';
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* localStorage bisa diblokir; tetap ganti tema untuk sesi ini */
  }
  window.dispatchEvent(new CustomEvent('pp:theme', { detail: { theme } }));
}

function svgNode(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function makeInkMask(origin) {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const x = Math.max(0, Math.min(width, origin?.x ?? width - 28));
  const y = Math.max(0, Math.min(height, origin?.y ?? 28));
  document.documentElement.style.setProperty('--pp-ink-x', `${x}px`);
  document.documentElement.style.setProperty('--pp-ink-y', `${y}px`);
  const farthest = Math.max(
    Math.hypot(x, y), Math.hypot(width - x, y),
    Math.hypot(x, height - y), Math.hypot(width - x, height - y),
  );
  const maxRadius = farthest + INK.edgeRoughness * 2 + 32;

  const svg = svgNode('svg', {
    xmlns: SVG_NS,
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    'aria-hidden': 'true',
    focusable: 'false',
  });
  Object.assign(svg.style, {
    position: 'fixed', inset: '0 auto auto 0', width: `${width}px`, height: `${height}px`,
    overflow: 'visible', opacity: '0', pointerEvents: 'none', zIndex: '-1',
  });

  const defs = svgNode('defs');
  const filter = svgNode('filter', {
    id: 'pp-ink-filter', filterUnits: 'userSpaceOnUse',
    x: -INK.edgeRoughness * 3, y: -INK.edgeRoughness * 3,
    width: width + INK.edgeRoughness * 6, height: height + INK.edgeRoughness * 6,
    'color-interpolation-filters': 'sRGB',
  });
  const turbulence = svgNode('feTurbulence', {
    id: 'pp-ink-noise', type: 'fractalNoise',
    baseFrequency: `${INK.turbulenceFrequency} ${INK.turbulenceFrequency * 1.35}`,
    numOctaves: '2', seed: String(Math.floor(Math.random() * 1000)), result: 'noise',
  });
  const displacement = svgNode('feDisplacementMap', {
    in: 'SourceGraphic', in2: 'noise', scale: INK.edgeRoughness,
    xChannelSelector: 'R', yChannelSelector: 'G', result: 'rough-edge',
  });
  const blur = svgNode('feGaussianBlur', { in: 'rough-edge', stdDeviation: '1.35', result: 'soft-edge' });
  const threshold = svgNode('feComponentTransfer', { in: 'soft-edge' });
  threshold.append(svgNode('feFuncA', { type: 'discrete', tableValues: '0 0 0.55 1 1' }));
  filter.append(turbulence, displacement, blur, threshold);

  const mask = svgNode('mask', {
    id: 'pp-ink-mask', maskUnits: 'userSpaceOnUse', maskContentUnits: 'userSpaceOnUse',
    x: '0', y: '0', width, height, 'mask-type': 'luminance',
  });
  mask.append(svgNode('rect', { x: '0', y: '0', width, height, fill: '#000' }));
  const growth = svgNode('g', { filter: 'url(#pp-ink-filter)' });
  const core = svgNode('circle', { cx: x, cy: y, r: '1', fill: '#fff' });
  growth.append(core);

  const random = () => Math.random();
  const droplets = [];
  for (let i = 0; i < INK.droplets; i += 1) {
    const angle = random() * Math.PI * 2;
    const distance = maxRadius * (0.16 + random() * 0.5);
    const circle = svgNode('circle', { cx: x, cy: y, r: '0', fill: '#fff', opacity: '0.95' });
    growth.append(circle);
    droplets.push({ circle, angle, distance, size: 5 + random() * 15, delay: i * 0.035 });
  }

  const holes = [];
  for (let i = 0; i < INK.holes; i += 1) {
    const angle = random() * Math.PI * 2;
    const distance = maxRadius * (0.12 + random() * 0.42);
    const circle = svgNode('circle', { cx: x, cy: y, r: '0', fill: '#000', opacity: '0' });
    holes.push({ circle, angle, distance, size: 2 + random() * 6 });
  }

  mask.append(growth);
  holes.forEach(({ circle }) => mask.append(circle));
  defs.append(filter, mask);
  svg.append(defs);
  document.documentElement.append(svg);

  return { svg, core, turbulence, droplets, holes, x, y, width, height, maxRadius };
}

function animateInk(ink) {
  const started = performance.now();
  let lastSeed = 0;
  let frame;
  const easeOut = (value) => 1 - (1 - value) ** 3;
  const clamp = (value) => Math.max(0, Math.min(1, value));

  const tick = (now) => {
    const progress = clamp((now - started) / INK.duration);
    const growth = easeOut(clamp(progress / 0.88));
    ink.core.setAttribute('r', String(1 + ink.maxRadius * growth));

    ink.droplets.forEach(({ circle, angle, distance, size, delay }) => {
      const local = easeOut(clamp((progress - delay) / 0.64));
      const retreat = clamp((progress - 0.68) / 0.25);
      const radius = size * Math.sin(Math.PI * local) * (1 - retreat * 0.82);
      circle.setAttribute('cx', String(ink.x + Math.cos(angle) * distance * local));
      circle.setAttribute('cy', String(ink.y + Math.sin(angle) * distance * local));
      circle.setAttribute('r', String(Math.max(0, radius)));
    });

    ink.holes.forEach(({ circle, angle, distance, size }) => {
      const retreat = easeOut(clamp((progress - 0.63) / 0.27));
      const startX = ink.x + Math.cos(angle) * distance * 0.35;
      const startY = ink.y + Math.sin(angle) * distance * 0.35;
      const cornerX = INK.residueCorner.endsWith('right') ? ink.width * 0.955 : ink.width * 0.045;
      const cornerY = INK.residueCorner.startsWith('top') ? ink.height * 0.045 : ink.height * 0.955;
      circle.setAttribute('cx', String(startX + (cornerX - startX) * retreat));
      circle.setAttribute('cy', String(startY + (cornerY - startY) * retreat));
      circle.setAttribute('r', String(size * (1 - retreat)));
      circle.setAttribute('opacity', String(0.82 * (1 - retreat)));
    });

    if (now - lastSeed >= INK.seedInterval) {
      const wobble = 1 + Math.sin(now / 145) * 0.28;
      ink.turbulence.setAttribute('baseFrequency', `${INK.turbulenceFrequency * wobble} ${INK.turbulenceFrequency * 1.35 / wobble}`);
      ink.turbulence.setAttribute('seed', String(Math.floor(Math.random() * 1000)));
      lastSeed = now;
    }

    if (progress < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

function setThemeWithFade(theme) {
  const root = document.documentElement;
  root.classList.add('pp-theme-fade');
  applyTheme(theme);
  window.setTimeout(() => root.classList.remove('pp-theme-fade'), 340);
}

export function setTheme(theme, origin) {
  if (theme !== 'dark' && theme !== 'light') return;
  const root = document.documentElement;
  if (root.classList.contains('pp-ink-transition') || root.classList.contains('pp-theme-fade')) return;
  if (theme === getTheme()) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    applyTheme(theme);
    return;
  }

  if (!document.startViewTransition) {
    setThemeWithFade(theme);
    return;
  }

  root.style.setProperty('--pp-ink-color', theme === 'dark' ? '#191d21' : '#f2eee8');
  const ink = makeInkMask(origin);
  root.classList.add('pp-ink-transition');
  let transition;
  try {
    transition = document.startViewTransition(() => applyTheme(theme));
  } catch {
    root.classList.remove('pp-ink-transition');
    ink.svg.remove();
    setThemeWithFade(theme);
    return;
  }
  transition.ready.then(() => animateInk(ink), () => {});
  transition.finished.then(() => {
    root.classList.remove('pp-ink-transition');
    ink.svg.remove();
  }, () => {
    root.classList.remove('pp-ink-transition');
    ink.svg.remove();
  });
}

export function toggleTheme(event) {
  let origin;
  if (event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    if (INK.origin !== 'click-point' || event.detail === 0) {
      const rect = event.currentTarget.getBoundingClientRect();
      origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    } else {
      origin = { x: event.clientX, y: event.clientY };
    }
  }
  setTheme(getTheme() === 'dark' ? 'light' : 'dark', origin);
}

/** Tombol toggle dengan ikon Sun/Moon yang mengikuti tema aktif. */
export function themeToggleButton({ className = '' } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `pp-theme-toggle${className ? ` ${className}` : ''}`;

  function draw() {
    const dark = getTheme() === 'dark';
    button.replaceChildren(lucideIcon(dark ? 'sun' : 'moon', { size: 18 }));
    button.title = dark ? 'Aktifkan tema terang' : 'Aktifkan tema gelap';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', dark ? 'true' : 'false');
  }

  draw();
  button.addEventListener('click', toggleTheme);
  window.addEventListener('pp:theme', draw);
  return button;
}
