import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

// Use the hosted QC build, which stores this synthetic journal in memory.
const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium, devices, webkit } = tools('playwright-core');
const origin = 'https://gt2-category-fixture.test';
const before = process.env.GT2_CATEGORY_BEFORE;
const evidence = process.env.GT2_CATEGORY_SCREENSHOTS;
const useChromium = Boolean(process.env.CHROMIUM_PATH);
const browser = useChromium ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await webkit.launch();
const click = (root, name) => root.getByRole('button', { name, exact: true }).tap();
const select = (root, name) => root.getByRole('radio', { name, exact: true }).locator('..').tap();

async function run(directory, colorScheme, candidate) {
  const context = await browser.newContext({ ...devices['iPhone 13'], colorScheme, reducedMotion: 'reduce', locale: 'id-ID' });
  const headers = Object.fromEntries((await readFile(join(directory, '_headers'), 'utf8')).trimEnd()
    .split(/\r?\n/).slice(1).map(line => line.trim().split(/: (.*)/).slice(0, 2)));
  const external = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === '/') return route.fulfill({ path: join(directory, 'index.html'), headers });
    if (/^\/assets\/index-[\w-]+\.(?:css|js)$/.test(url.pathname)) {
      return route.fulfill({ path: join(directory, url.pathname.slice(1)), headers });
    }
    return route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(origin);
    await click(page, 'Mulai sesi latihan');
    const nav = page.getByRole('navigation', { name: 'Bagian jurnal harian' });
    const entry = nav.getByRole('button', { name: 'Catat', exact: true });
    await entry.tap();
    assert.equal(await entry.getAttribute('aria-current'), 'page');
    const form = page.getByRole('region', { name: 'Catat transaksi', exact: true });
    await form.getByLabel('Nominal (Rp)', { exact: true }).fill('25000');
    await form.getByLabel('Nominal (Rp)', { exact: true }).blur();
    if (candidate) await select(form, 'Belanja');
    else await form.getByLabel('Kategori transaksi').selectOption('expense-shopping');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (evidence) {
      const categories = candidate ? form.getByRole('group', { name: 'Kategori pengeluaran' }) :
        form.getByLabel('Kategori transaksi');
      await categories.evaluate(node => window.scrollBy(0, node.getBoundingClientRect().top - 170));
      await page.screenshot({ path: join(evidence, (candidate ? 'after-' : 'before-') + colorScheme + '.png'), scale: 'css' });
    }

    if (candidate) {
      const summary = nav.getByRole('button', { name: 'Ringkasan', exact: true });
      const background = button => button.evaluate(node => getComputedStyle(node).backgroundColor);
      assert.notEqual(await background(entry), await background(summary));
      assert.notEqual(await background(entry), await entry.evaluate(node => getComputedStyle(node).color));
      await select(form, 'Kebutuhan');
      await click(form, 'Simpan transaksi');
      await page.getByText('Perubahan terverifikasi.', { exact: true }).waitFor();
      await form.getByLabel('Nominal (Rp)', { exact: true }).fill('15000');
      await select(form, 'Belanja');
      await select(form, 'Tanpa pemetaan');
      await click(form, 'Simpan transaksi');
      await select(form, 'Makan');
      await form.getByText('Anggaran · Kebutuhan', { exact: true }).waitFor();
      await select(form, 'Masuk');
      await form.getByRole('group', { name: 'Kategori pemasukan' }).waitFor();
      assert.equal(await form.getByRole('radio', { name: 'Belanja', exact: true }).count(), 0);
      assert(await form.getByRole('radio', { name: 'Gaji', exact: true }).isVisible());

      await click(page, 'Pengaturan');
      await click(page.getByRole('region', { name: 'Pengelolaan dan laporan' }), 'Kelola');
      const settings = page.getByRole('region', { name: 'Kategori', exact: true });
      const groceries = settings.locator('.product-category-list > li').filter({ hasText: 'Belanja' });
      await groceries.getByRole('button').tap();
      await select(groceries, 'Keinginan');
      assert(await groceries.getByRole('radio', { name: 'Keinginan', exact: true }).isChecked());
      await click(groceries, 'Simpan kategori');
      await groceries.getByRole('button', { name: 'Belanja Keinginan' }).waitFor();
      await groceries.getByRole('status').getByText(/Pemetaan bawaan Belanja tersimpan/).waitFor();
      await click(settings, 'Buat kategori baru');
      await settings.getByLabel('Nama kategori baru').fill('Belanja');
      await click(settings, 'Simpan kategori baru');
      await settings.getByRole('alert').getByText('Nama kategori sudah dipakai untuk jenis transaksi ini.').waitFor();
      await settings.getByLabel('Nama kategori baru').fill('Belanja proyek');
      await settings.getByRole('radio', { name: 'Kebutuhan', exact: true }).tap();
      await click(settings, 'Simpan kategori baru');
      await settings.getByRole('status').getByText('Kategori Belanja proyek tersimpan.').waitFor();
      await settings.getByRole('button', { name: 'Belanja proyek Kebutuhan' }).waitFor();
      await select(settings, 'Pemasukan');
      assert.equal(await settings.getByText('Belanja proyek', { exact: true }).count(), 0);
      await entry.tap();
      await select(form, 'Keluar');
      await select(form, 'Belanja');
      await form.getByText('Anggaran · Keinginan', { exact: true }).waitFor();
      await click(form, 'Kategori lain');
      await select(form, 'Belanja proyek');
      assert(await form.getByRole('radio', { name: 'Belanja proyek', exact: true }).isChecked());
      await form.getByText('Anggaran · Kebutuhan', { exact: true }).waitFor();
      await select(form, 'Pindah');
      await form.getByText('Untuk alokasi Tabungan, pilih rekening tabungan sebagai tujuan.').waitFor();
    }
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

try {
  if (evidence) await mkdir(evidence, { recursive: true });
  for (const color of ['light', 'dark']) {
    if (before) await run(resolve(before), color, false);
    await run(resolve('dist-layout4-hosted-product-qc'), color, true);
    console.log(`PASS iPhone 13 ${color} · ${useChromium ? 'Chromium' : 'WebKit'}`);
  }
} finally {
  await browser.close();
}
