import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium, webkit } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'http://127.0.0.1:5179';
const entry = origin + '/v050.html';
const engine = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const browser = engine === 'webkit' ? await webkit.launch() :
  await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const output = process.env.GT_SCREENSHOTS;
if (output) await mkdir(output, { recursive: true });

const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const themes = ['light', 'dark'];
const sizes = [[320, 640], [390, 844], [820, 1180], [1440, 1000]];
async function open(page, id, title) {
  await page.goto(entry + '#' + id);
  await heading(page, title).waitFor();
}
async function overflow(page) {
  const result = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
    overflowingFields: Array.from(document.querySelectorAll('input[type="date"]')).filter(input => {
      if (!input.getClientRects().length) return false;
      const field = input.closest('.field').getBoundingClientRect();
      const bounds = input.getBoundingClientRect();
      return bounds.left < field.left - 1 || bounds.right > field.right + 1;
    }).map(input => input.id),
  }));
  assert.equal(result.page, result.viewport, 'horizontal overflow');
  assert.deepEqual(result.overflowingFields, [], 'date input exceeds its field');
}
async function accessible(page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  assert.deepEqual(result.violations.map(row => ({
    id: row.id, elements: row.nodes.map(node => node.target),
  })), []);
}
async function capture(page, width, theme, screen) {
  if (!output || ![390, 1440].includes(width)) return;
  const device = width === 390 ? 'ponsel' : 'desktop';
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const viewport = page.viewportSize();
  if (width === 390) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
  }
  await page.screenshot({ path: resolve(output, [device, screen, theme === 'light' ? 'terang' : 'gelap'].join('-') + '.png'),
    fullPage: true, animations: 'disabled' });
  if (width === 390) await page.setViewportSize(viewport);
}

try {
  for (const [width, height] of sizes) {
    for (const theme of themes) {
      const context = await browser.newContext({
        viewport: { width, height }, locale: 'id-ID', reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      const external = [];
      await context.route('**/*', route => {
        const { origin: target, protocol } = new URL(route.request().url());
        if ((target === origin && route.request().method() === 'GET') || protocol === 'blob:') return route.continue();
        external.push(target);
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await open(page, 'ringkasan', 'Ringkasan');
      if (theme === 'dark') await button(page, 'Tema gelap').click();
      assert.equal(await page.getByTestId('v050-cash').textContent(), 'Rp6.297.500');
      await page.getByText('Rp1.380.000', { exact: true }).waitFor();
      await page.getByText(/23 hari lagi/).waitFor();
      await page.getByText('Anggaran sebagian.').waitFor();
      await overflow(page);
      await accessible(page);
      await capture(page, width, theme, 'ringkasan');

      if (width <= 750) await page.getByRole('navigation', { name: 'Navigasi seluler' }).getByRole('link', { name: 'Laporan' }).click();
      else await button(page, 'Lihat laporan arus kas').click();
      await heading(page, 'Laporan').waitFor();
      await page.waitForFunction(() => document.activeElement?.textContent === 'Laporan');
      await page.getByText('Rp2.002.500', { exact: true }).waitFor();
      await page.getByText(/16 Desember 2025 – 24 Desember 2025 · 9 hari/).waitFor();
      await page.locator('.v-report-pattern').getByText('5 hari').waitFor();
      await page.locator('.v-report-pattern').getByText('Rp222.500').waitFor();
      await overflow(page);
      await accessible(page);
      await capture(page, width, theme, 'laporan');
      const periods = page.getByLabel('Jenis periode');
      await periods.selectOption('custom');
      await page.getByLabel('Awal periode').fill('2025-12-27');
      await page.getByLabel('Akhir periode').fill('2026-01-01');
      await overflow(page);
      await accessible(page);
      await page.getByLabel('Akhir periode').fill('2025-12-25');
      await page.getByText('Periksa tanggal awal dan akhir periode.').waitFor();
      await page.getByLabel('Akhir periode').fill('2026-01-01');
      await button(page, 'Makan').click();
      await heading(page, 'Riwayat').waitFor();
      await page.getByText('Belanja mingguan', { exact: true }).waitFor();
      assert.equal(await page.getByText('Belanja dapur', { exact: true }).count(), 0);
      await page.getByText('Dari Laporan · Makan').waitFor();
      await page.getByText('Jumlah pada baris yang ditampilkan Rp325.000').waitFor();
      await page.getByText('Di kategori ini Rp325.000').waitFor();
      await button(page, 'Filter (3)').click();
      await page.getByRole('dialog').waitFor();
      await overflow(page);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await button(page, 'Kembali ke laporan').click();
      await heading(page, 'Laporan').waitFor();
      assert.equal(await page.getByLabel('Awal periode').inputValue(), '2025-12-27');
      assert.equal(await page.getByLabel('Akhir periode').inputValue(), '2026-01-01');

      const nav = page.getByRole('navigation', { name: width <= 750 ? 'Navigasi seluler' : 'Navigasi utama' });
      await nav.getByRole('link', { name: 'Rencana' }).click();
      await heading(page, 'Rencana').waitFor();
      await page.getByTestId('forecast-before-payday').filter({ hasText: 'Rp2.247.500' }).waitFor();
      await page.getByLabel('Harga termasuk seluruh biaya (Rp)').fill('2300000');
      await page.getByTestId('purchase-after').filter({ hasText: '−Rp52.500' }).waitFor();
      await page.getByText('Defisit setelah pembelian Rp52.500.').waitFor();
      await overflow(page);
      await accessible(page);
      await capture(page, width, theme, 'rencana');
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`Lulus ${engine} ${width}×${height} ${theme}: Ringkasan, laporan, drill, proyeksi, beli, tanggal, Escape dan axe`);
    }
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await open(page, 'laporan', 'Laporan');
  const periods = page.getByLabel('Jenis periode');
  await page.getByLabel('Siklus laporan').selectOption('2025-11-25');
  await page.getByText('Tidak ada pengeluaran ekonomi tercatat.').waitFor();
  await periods.selectOption('month');
  await page.getByLabel('Tahun').selectOption('2025');
  await page.getByLabel('Bulan').selectOption('12');
  await page.getByText('Rp1.725.000', { exact: true }).waitFor();
  await periods.selectOption('year');
  await page.getByLabel('Tahun').selectOption('2025');
  await page.getByText(/25 Oktober 2025 – 31 Desember 2025/).waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Unduh CSV contoh').click()]);
  assert.equal(download.suggestedFilename(), 'gt2-contoh-2025-01-01_2025-12-31.csv');
  assert.match(await readFile(await download.path(), 'utf8'),
    /2025-01-01,2025-12-31,2025-10-25,2025-12-31,partial,confirmed,6650000,1725000,/);

  await periods.selectOption('cycle');
  await page.getByLabel('Siklus laporan').selectOption('');
  await button(page, 'Biaya Admin').click();
  await heading(page, 'Riwayat').waitFor();
  await page.getByText('Setor tabungan', { exact: true }).waitFor();
  await page.getByText('Jumlah pada baris yang ditampilkan Rp2.500').waitFor();
  await page.getByText('Di kategori ini Rp2.500').waitFor();

  await open(page, 'pengaturan', 'Pengaturan');
  const originalVersion = await page.getByTestId('v050-version').textContent();
  await open(page, 'rencana', 'Rencana');
  const forecast = page.getByTestId('forecast-before-payday');
  const projectedPurchase = page.getByTestId('purchase-after');
  const purchasePrice = page.getByLabel('Harga termasuk seluruh biaya (Rp)');
  const daily = page.getByLabel('Asumsi belanja lain per hari');
  await forecast.filter({ hasText: 'Rp2.247.500' }).waitFor();
  await purchasePrice.fill('2247500');
  assert.equal(await purchasePrice.inputValue(), '2.247.500');
  await projectedPurchase.filter({ hasText: /^Rp0$/ }).waitFor();
  await page.getByText('Dana tersisa tepat Rp0 dalam skenario ini.').waitFor();
  await purchasePrice.fill('2247501');
  await page.getByText('Defisit setelah pembelian Rp1.').waitFor();
  await purchasePrice.fill('0');
  await page.getByText('Gunakan nominal contoh dalam rupiah bulat positif.').waitFor();
  assert.equal(await projectedPurchase.count(), 0);
  await purchasePrice.fill('800000');
  await daily.selectOption('300000');
  await forecast.filter({ hasText: '−Rp3.502.500' }).waitFor();
  await page.getByLabel('Sisihkan sisa target tabungan').check();
  await forecast.filter({ hasText: '−Rp3.632.500' }).waitFor();
  await projectedPurchase.filter({ hasText: '−Rp4.432.500' }).waitFor();
  await daily.selectOption('');
  await page.getByText(/Hasil ditahan/).waitFor();
  assert.equal(await projectedPurchase.count(), 0);
  await accessible(page);
  await open(page, 'ringkasan', 'Ringkasan');
  assert.equal(await page.getByTestId('v050-cash').textContent(), 'Rp6.297.500');
  await open(page, 'pengaturan', 'Pengaturan');
  assert.equal(await page.getByTestId('v050-version').textContent(), originalVersion);
  await button(page, 'Mulai dengan data contoh').click();
  await page.getByRole('dialog', { name: 'Mulai dengan data contoh' }).waitFor();
  await button(page, 'Coba Catat').click();
  await page.getByRole('dialog', { name: 'Catat transaksi' }).waitFor();
  await page.keyboard.press('Escape');
  await open(page, 'ringkasan', 'Ringkasan');
  await button(page, 'Catat · Makan').click();
  assert.equal(await page.getByRole('dialog').getByLabel('Kategori transaksi', { exact: true }).inputValue(), 'expense-food');
  assert.equal(await page.locator('input[name="amount"]').inputValue(), '');
  await page.keyboard.press('Escape');
  await open(page, 'riwayat', 'Riwayat');
  await button(page, 'Kelola kategori').click();
  await page.getByLabel('Cari kategori').fill('transport');
  await page.getByText('Transportasi', { exact: true }).waitFor();
  assert.equal(await page.getByText('Kebutuhan Anak', { exact: true }).count(), 0);
  await open(page, 'utang', 'Utang & cicilan');
  await button(page, 'Tampilkan tersembunyi').click();
  await page.getByRole('button', { name: /Sepeda harian/ }).click();
  await button(page, 'Catat pembayaran').click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Pembagian belum diketahui').check();
  await button(editor, 'Simpan catatan').click();
  await editor.waitFor({ state: 'hidden' });
  await open(page, 'rencana', 'Rencana');
  await page.getByText(/Sisa kewajiban sebelum gajian belum dapat dipastikan/).waitFor();
  assert.equal(await forecast.count(), 0);
  console.log('Lulus CSV, drill biaya transfer, batas beli Rp0/Rp1, defisit, kewajiban belum pasti, versi ledger, panduan dan Catat');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await page.locator('.v-sidebar').evaluate(node => getComputedStyle(node).transitionDuration), '0.14s, 0.14s, 0.14s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.v-sidebar').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
  console.log('Lulus transisi tema dengan dan tanpa reduced motion');
} finally {
  await browser.close();
}
