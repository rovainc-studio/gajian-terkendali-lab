import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const deps = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium, webkit } = deps('playwright-core');
const { AxeBuilder } = deps('@axe-core/playwright');
const engine = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const browser = engine === 'webkit' ? await webkit.launch() :
  await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const origin = 'http://127.0.0.1:5179';
const output = process.env.GT_SCREENSHOTS;
if (output) await mkdir(output, { recursive: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const text = (page, name) => page.getByText(name, { exact: true });
const wait = locator => locator.waitFor({ state: 'visible' });
const format = (width, theme) => (width === 390 ? 'ponsel' : 'desktop') + '-' + theme;

async function check(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  const accessible = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  assert.deepEqual(accessible.violations.map(row => ({ id: row.id, nodes: row.nodes.map(node => node.target) })), []);
}

async function capture(page, width, theme, view) {
  if (!output || ![390, 1440].includes(width)) return;
  const viewport = page.viewportSize();
  if (width === 390) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(output, format(width, theme) + '-' + view + '.png'),
    fullPage: true, animations: 'disabled' });
  if (width === 390) await page.setViewportSize(viewport);
}

try {
  for (const [width, height] of [[320, 640], [390, 844], [820, 1180], [1440, 1000]]) {
    for (const theme of ['terang', 'gelap']) {
      const context = await browser.newContext({ viewport: { width, height }, locale: 'id-ID',
        reducedMotion: 'reduce', serviceWorkers: 'block' });
      const external = [];
      await context.route('**/*', route => {
        const request = route.request();
        if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
        external.push(request.url());
        return route.abort();
      });
      const page = await context.newPage();
      const exceptions = [];
      page.on('pageerror', error => exceptions.push(error.message));
      const entry = origin + '/v050.html';
      const response = await page.goto(entry + '#rencana');
      assert.match(response.headers()['content-security-policy'], /connect-src 'none'/);
      await wait(heading(page, 'Rencana'));
      if (theme === 'gelap') await button(page, 'Tema gelap').click();
      await link(page, 'Kalender & target').click();
      await wait(heading(page, 'Kalender finansial'));
      await wait(heading(page, 'Januari 2026'));
      await wait(text(page, 'Gajian terjadwal'));
      await wait(text(page, 'Rp560.000'));
      assert.equal(await text(page, 'Sepeda harian').count(), 0);
      await wait(text(page, 'Rp800.000'));
      await wait(text(page, 'Rp930.000'));
      await wait(text(page, 'Rp130.000'));
      await wait(page.getByRole('progressbar', { name: 'Realisasi target tabungan siklus' }));
      await check(page);
      await capture(page, width, theme, 'kalender');
      await button(page, 'Bulan sebelumnya').click();
      await wait(heading(page, 'Desember 2025'));
      await wait(button(page, '25 Desember 2025, 2 agenda'));
      await button(page, '25 Desember 2025, 2 agenda').click();
      await wait(text(page, 'Gaji tercatat'));
      await wait(text(page, 'Rp6.200.000'));
      assert.equal(await text(page, 'Laptop kerja').count(), 0);
      await button(page, 'Lihat sebulan').click();
      await wait(text(page, 'Terpenuhi'));

      await link(page, 'Utang & cicilan').click();
      await link(page, 'Prototipe utang').click();
      await wait(heading(page, 'Prototipe utang'));
      await page.getByLabel('Tanggal pengganti').selectOption('2025-12-24');
      await button(page, 'Pratinjau pembayaran').click();
      await wait(text(page, '+Rp255.000'));
      await wait(text(page, 'Rp3.300.000 → Rp3.500.000'));
      await wait(text(page, 'Rp0 → Rp240.000'));
      await wait(text(page, 'Rp0 → Rp325.000'));
      await check(page);
      await capture(page, width, theme, 'koreksi');
      await button(page, 'Terapkan pembayaran di simulasi').click();
      await wait(text(page, 'Pembayaran diganti'));
      await page.getByLabel('Tindakan', { exact: true }).selectOption('cancel');
      await page.getByLabel('Alasan contoh').selectOption('Debit tercatat ganda');
      await button(page, 'Pratinjau pembayaran').click();
      await wait(text(page, '+Rp325.000'));
      await check(page);
      await capture(page, width, theme, 'pembatalan');
      await button(page, 'Terapkan pembayaran di simulasi').click();
      await wait(text(page, 'Pembayaran dibatalkan'));

      await button(page, 'Pencairan bertahap').click();
      await button(page, 'Pratinjau pencairan').click();
      await wait(text(page, '+Rp975.000'));
      await button(page, 'Terapkan pencairan di simulasi').click();
      await wait(text(page, 'Termin A dicatat'));
      await page.getByLabel('Tanggal pencairan').selectOption('2026-01-02');
      await button(page, 'Pratinjau pencairan').click();
      await wait(text(page, '+Rp780.000'));
      await wait(text(page, 'Rp1.800.000'));
      await wait(text(page, 'Rp600.000'));
      await check(page);
      await capture(page, width, theme, 'pencairan');
      await button(page, 'Terapkan pencairan di simulasi').click();
      await wait(text(page, 'Termin B dicatat'));

      await page.goto(entry + '#ringkasan');
      await wait(page.getByTestId('v050-cash').filter({ hasText: /^Rp6[.]297[.]500$/ }));
      await page.goto(entry + '#uji-utang');
      await wait(text(page, 'Belum ada tindakan diterapkan.').first());
      assert.equal(await text(page, 'Pembayaran dibatalkan').count(), 0);
      assert.deepEqual(await context.cookies(), []);
      assert.deepEqual(external, []);
      assert.deepEqual(exceptions, []);
      await context.close();
      console.log(`Lulus ${engine} ${width}×${height} ${theme}: kalender, target, koreksi, pembatalan, dua termin, isolasi dan axe`);
    }
  }
} finally {
  await browser.close();
}
