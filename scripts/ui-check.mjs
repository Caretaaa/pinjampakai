import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';

await fs.mkdir('/tmp/pp-shots', { recursive: true });

const BASE = 'http://localhost:3100/';
const routes = [
  ['/', 'home', '.pp-hero__title'],
  ['/kategori', 'categories', '.pp-card'],
  ['/terdekat', 'nearby', '.pp-map'],
  ['/barang', 'detail', '.pp-detail'],
  ['/pasang-barang', 'add', '.pp-form-section'],
  ['/dashboard', 'dashboard', '.pp-stat-grid'],
  ['/barang-saya', 'my-items', '.pp-mod-row'],
  ['/permintaan-saya', 'requests', '.pp-card'],
  ['/antrean', 'queue', '.pp-queue-card'],
  ['/riwayat', 'history', '.pp-history-row'],
  ['/bantuan', 'help', '.pp-faq'],
  ['/struktur', 'structures', '.pp-ds-card'],
  ['/admin', 'admin', '.pp-dash'],
  ['/masuk', 'login', '.pp-auth'],
  ['/daftar', 'register', '.pp-auth'],
  ['/tidak-ada', '404', '.pp-error-page'],
];

const errors = [];
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 960 });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

async function go(hash, selector = null, wait = 350) {
  await page.evaluate((value) => { location.hash = value; }, hash);
  if (selector) await page.waitForSelector(selector, { timeout: 20000 }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, wait));
}

await page.goto(`${BASE}#/masuk`, { waitUntil: 'networkidle2' });
await page.waitForSelector('input[name=email]', { timeout: 8000 });
await page.type('input[name=email]', 'ratna@warga.id');
await page.type('input[name=password]', 'demo1234');
await page.click('form button[type=submit]');
await page.waitForFunction(() => location.hash.startsWith('#/dashboard'), { timeout: 10000 });
await new Promise((resolve) => setTimeout(resolve, 1200));

const itemId = await page.evaluate(async () => {
  const res = await fetch('/api/items?limit=1');
  const data = await res.json();
  return data.items?.[0]?.id;
});

for (const [path, name, selector] of routes) {
  const target = path === '/barang' ? `/barang/${itemId}` : path;
  await go(`#${target}`, selector);
  const info = await page.evaluate((sel) => ({
    found: document.querySelectorAll(sel).length,
    errorPage: document.querySelectorAll('.pp-error-page').length,
    danger: document.querySelectorAll('.pp-alert--danger').length,
    text: (document.querySelector('#app-main')?.innerText || '').slice(0, 90).replace(/\n/g, ' | '),
  }), selector);
  console.log(`${name.padEnd(12)} found=${String(info.found).padStart(3)} errorPage=${info.errorPage} danger=${info.danger} :: ${info.text}`);
}

await go('#/dashboard', '.pp-stat-grid');
await page.screenshot({ path: '/tmp/pp-shots/dashboard.png' });
await go(`#/barang/${itemId}`, '.pp-detail');
await page.screenshot({ path: '/tmp/pp-shots/detail.png' });
await go('#/admin', '.pp-dash');
await page.screenshot({ path: '/tmp/pp-shots/admin.png' });
await page.setViewport({ width: 390, height: 844 });
await go('#/', '.pp-hero__title', 900);
await page.screenshot({ path: '/tmp/pp-shots/mobile.png' });

console.log('\nERRORS:', errors.length);
for (const error of errors.slice(0, 30)) console.log(' -', error);
await browser.close();
