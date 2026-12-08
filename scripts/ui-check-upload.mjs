import 'dotenv/config';
import puppeteer from 'puppeteer-core';
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = 'http://localhost:3100/';
// PNG 1x1 transparan.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AF+g6P9AAAAAElFTkSuQmCC',
  'base64',
);
const file = '/tmp/pp-test-photo.png';
await fs.writeFile(file, png);

const errors = [];
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 960 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`${BASE}#/masuk`, { waitUntil: 'networkidle2' });
await page.waitForSelector('input[name=email]', { timeout: 10000 });
await page.type('input[name=email]', 'agus@warga.id');
await page.type('input[name=password]', 'demo1234');
await page.click('form button[type=submit]');
await page.waitForFunction(() => location.hash.startsWith('#/dashboard'), { timeout: 10000 });
await page.evaluate(() => { location.hash = '#/pasang-barang'; });
await page.waitForSelector('input[name=name]', { timeout: 8000 });

await page.type('input[name=name]', 'Test UI Bor Listrik');
await page.type('textarea[name=description]', 'Bor listrik uji antarmuka, lengkap dengan dua mata bor dan kabel.');
const categoryValue = await page.evaluate(() => {
  const select = document.querySelector('select[name=category_id]');
  const option = [...select.querySelectorAll('option')].find((o) => o.value && !o.disabled);
  return option?.value;
});
await page.select('select[name=category_id]', categoryValue);
await page.select('select[name=condition]', 'Baik');
const blockValue = await page.evaluate(() => {
  const select = document.querySelector('select[name=block_id]');
  return [...select.options].find((o) => o.value)?.value;
});
await page.select('select[name=block_id]', blockValue);

const input = await page.$('input[name=photos]');
await input.uploadFile(file);
await page.waitForFunction(() => document.querySelectorAll('.pp-thumb img').length === 1, { timeout: 10000 });
const thumbnailSrc = await page.$eval('.pp-thumb img', (img) => img.getAttribute('src'));
console.log('uploaded thumbnails:', await page.$$eval('.pp-thumb img', (n) => n.length));

await page.click('form.pp-stack button[type=submit]');
await page.waitForFunction(() => location.hash.startsWith('#/barang/'), { timeout: 10000 });
await new Promise((r) => setTimeout(r, 800));
const result = await page.evaluate(() => ({
  title: document.querySelector('.pp-detail__title')?.textContent,
  toasts: [...document.querySelectorAll('.pp-toast__title')].map((n) => n.textContent),
}));
console.log('created item:', result);

// Bersihkan barang uji lewat API sebagai pemilik.
await page.evaluate(async () => {
  const id = location.hash.split('/').pop();
  const res = await fetch(`/api/items/${id}`, { method: 'DELETE' });
  console.log('cleanup', res.status);
});
await new Promise((r) => setTimeout(r, 500));
console.log('ERRORS:', errors.length, errors.slice(0, 5));
await browser.close();

// Hapus foto uji agar data demo tetap bersih (lokal atau S3).
if (thumbnailSrc?.startsWith('/uploads/')) {
  const uploaded = path.resolve('public/uploads', path.basename(thumbnailSrc));
  await fs.rm(uploaded, { force: true });
} else if (thumbnailSrc?.startsWith('/api/uploads/storage/')) {
  const key = decodeURIComponent(thumbnailSrc.slice('/api/uploads/storage/'.length));
  const { S3Client, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    region: process.env.AWS_REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  });
  await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
}
