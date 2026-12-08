import puppeteer from 'puppeteer-core';

const BASE = 'http://localhost:3100/';
const errors = [];
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});

async function newPage() {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 960 });
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return page;
}

async function login(page, email) {
  await page.goto(`${BASE}#/masuk`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('input[name=email]');
  await page.type('input[name=email]', email);
  await page.type('input[name=password]', 'demo1234');
  await page.click('form button[type=submit]');
  await page.waitForFunction(() => location.hash.startsWith('#/dashboard'), { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 900));
}

async function go(page, hash, selector = null, wait = 900) {
  await page.evaluate((value) => { location.hash = value; }, hash);
  if (selector) await page.waitForSelector(selector, { timeout: 20000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, wait));
}

// --- admin ---
const admin = await newPage();
await login(admin, 'admin@pinjampakai.id');
const panels = ['ringkasan', 'pengguna', 'moderasi', 'kategori', 'blok', 'laporan', 'log', 'telat', 'pengaturan'];
for (const panel of panels) {
  await go(admin, `#/admin?panel=${panel}`, '.pp-dash-head__title');
  const info = await admin.evaluate(() => ({
    panels: document.querySelectorAll('.pp-panel').length,
    error: document.querySelectorAll('.pp-error-page').length,
    danger: document.querySelectorAll('.pp-alert--danger').length,
    head: (document.querySelector('.pp-dash-head__title')?.textContent || ''),
  }));
  console.log(`admin/${panel.padEnd(10)} panels=${info.panels} error=${info.error} danger=${info.danger} head=${info.head}`);
}
await go(admin, '#/admin?panel=ringkasan');
await admin.screenshot({ path: '/tmp/pp-shots/admin.png' });

// --- guest auth pages ---
const guest = await newPage();
await guest.goto(`${BASE}#/masuk`, { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 600));
console.log('guest/login demo accounts:', await guest.$$eval('.pp-auth-demo__row', (n) => n.length));
await go(guest, '#/daftar');
console.log('guest/register blocks:', await guest.$$eval('select[name=block_id] option', (n) => n.length));
await guest.screenshot({ path: '/tmp/pp-shots/login.png' });

// --- borrower request flow ---
const borrower = await newPage();
await login(borrower, 'agus@warga.id');
const target = await borrower.evaluate(async () => {
  const items = await (await fetch('/api/items?status=available&limit=30')).json();
  const mine = await (await fetch('/api/requests/mine')).json();
  const busy = new Set((mine.requests || []).map((r) => r.item.id));
  return items.items.find((i) => !busy.has(i.id) && i.is_verified && i.id !== 'itm_1')?.id;
});
if (target) {
  await go(borrower, `#/barang/${target}`, '.pp-detail', 600);
  await borrower.waitForSelector('form.pp-stack button[type=submit]', { timeout: 12000 });
  const before = await borrower.$$eval('.pp-toast', (n) => n.length);
  await borrower.click('form.pp-stack button[type=submit]');
  await new Promise((r) => setTimeout(r, 1200));
  const after = await borrower.evaluate(() => ({
    toasts: [...document.querySelectorAll('.pp-toast')].map((n) => n.innerText.replace(/\n/g, ' | ').slice(0, 130)),
    text: document.querySelector('form.pp-stack button[type=submit]')?.textContent || '',
  }));
  console.log('request flow target:', target, 'toasts(before/after):', before, after.toasts, 'submit:', after.text.trim());
  // Bersihkan permintaan uji agar data demo kembali bersih.
  await borrower.evaluate(async () => {
    const data = await (await fetch('/api/requests/mine')).json();
    const latest = data.requests?.[0];
    if (latest && ['pending', 'queued', 'ready'].includes(latest.status)) {
      await fetch(`/api/requests/${latest.id}/cancel`, { method: 'POST' });
    }
  });
} else {
  console.log('request flow: no suitable item');
}

// --- notifikasi & menu ---
await go(borrower, '#/dashboard');
await borrower.click('.pp-notif');
await new Promise((r) => setTimeout(r, 700));
console.log('notification items:', await borrower.$$eval('.pp-notif-list .pp-notif', (n) => n.length));
await borrower.click('.pp-usermenu');
await new Promise((r) => setTimeout(r, 250));
console.log('user menu items:', await borrower.$$eval('.pp-menu__item', (n) => n.length));

console.log('\nERRORS:', errors.length);
for (const error of errors.slice(0, 30)) console.log(' -', error);
await browser.close();
