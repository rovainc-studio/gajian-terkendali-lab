import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'https://layout4-daily.test';
const directory = resolve('dist-layout4-daily');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

try {
  for (const [width, colorScheme] of [[320, 'light'], [390, 'dark'], [768, 'light'], [1440, 'dark']]) {
    const context = await browser.newContext({ viewport: { width, height: 780 }, colorScheme, reducedMotion: 'reduce' });
    const outbound = [], errors = [];
    await context.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
        Object.defineProperty(window, name, { get() { throw Error('Storage accessed: ' + name); } });
      }
    });
    await context.route('**/*', route => {
      const request = new URL(route.request().url());
      if (request.origin !== origin) {
        outbound.push(request.href);
        return route.abort();
      }
      const path = request.pathname === '/' ? 'index.html' : request.pathname.slice(1);
      if (path !== 'index.html' && !/^assets\/index-[A-Za-z0-9_-]+\.(css|js)$/.test(path)) {
        return route.fulfill({ status: 404, body: 'Fixture unavailable' });
      }
      return route.fulfill({ path: resolve(directory, path) });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    const accessible = async () => {
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(result.violations.map(row => row.id), []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    };
    const report = page.getByRole('region', { name: 'Laporan terverifikasi' });
    const cash = async amount => report.locator('dd', { hasText: amount }).waitFor();
    const version = async number => report.getByText('Sampai 1 Desember 2026 · versi ' + number, { exact: true }).waitFor();
    const choose = (label, value) => page.getByLabel(label, { exact: true }).selectOption(value);
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value);
    const activate = name => page.getByRole('button', { name, exact: true }).click();

    await accessible();
    await activate('Mulai sesi latihan');
    await version(0);
    await cash('Rp980.000');
    const post = async (kind, amount, fee, next) => {
      await choose('Jenis transaksi', kind);
      await choose('Rekening asal', 'ops');
      if (kind === 'transfer') await choose('Rekening tujuan', 'save');
      await fill('Nominal (Rp)', amount);
      if (fee !== undefined) await fill('Biaya (Rp)', fee);
      await activate('Simpan transaksi');
      await version(next);
      assert.equal(await page.getByLabel('Nominal (Rp)', { exact: true }).inputValue(), '');
    };
    await post('income', '1000', undefined, 1);
    await cash('Rp981.000');
    await post('expense', '400', '20', 2);
    await cash('Rp980.580');
    await post('transfer', '250', '10', 3);
    await cash('Rp980.570');
    await cash('Rp80.250');

    if (width === 390) {
      const original = page.locator('details').filter({ has: page.getByText('Pengeluaran · 2026-12-01 · Rp400', { exact: true }) });
      await original.locator('summary').click();
      await original.getByRole('button', { name: 'Tinjau untuk koreksi' }).click();
      await page.getByRole('heading', { name: 'Koreksi transaksi' }).waitFor();
      await fill('Nominal (Rp)', '300');
      await fill('Alasan koreksi', 'Nominal latihan keliru');
      await activate('Simpan koreksi');
      await version(4);
      await cash('Rp980.670');

      const transfer = page.locator('details').filter({ has: page.getByText('Transfer · 2026-12-01 · Rp250', { exact: true }) });
      await transfer.locator('summary').click();
      await transfer.getByLabel('Alasan pembatalan').fill('Batalkan contoh');
      await transfer.getByRole('button', { name: 'Batalkan transaksi' }).click();
      await version(5);
      await cash('Rp980.680');
      await report.getByText('Rp80.000', { exact: true }).waitFor();
      await report.getByText('Rp0', { exact: true }).waitFor();

      await fill('Nama rekening baru', 'Kas latihan');
      await activate('Buka rekening');
      await version(6);
      const account = page.locator('details').filter({ has: page.getByText('Kas latihan · Aktif', { exact: true }) });
      await account.locator('summary').click();
      await account.getByLabel('Nama rekening', { exact: true }).fill('Kas proyek');
      await account.getByRole('button', { name: 'Ubah nama' }).click();
      await version(7);
      await activate('Sembunyikan');
      await version(8);
      await page.getByText('Kas proyek · Disembunyikan', { exact: true }).waitFor();

      await fill('Nama kategori baru', 'Bahan latihan');
      await activate('Buat kategori');
      await version(9);
      const category = page.locator('details').filter({ has: page.getByText('Bahan latihan · Pengeluaran', { exact: true }) });
      await category.locator('summary').click();
      await category.getByLabel('Nama kategori', { exact: true }).fill('Alat latihan');
      await category.getByRole('button', { name: 'Ubah nama kategori' }).click();
      await version(10);
      await activate('Arsipkan kategori');
      await version(11);
      await activate('Pulihkan kategori');
      await version(12);

      await fill('Hari gajian', '28');
      await fill('Perkiraan gaji (Rp)', '1500000');
      await activate('Simpan jadwal gajian');
      await version(13);
      await page.getByText('Hari ke-28 mulai 2026-11-01', { exact: true }).waitFor();
      await cash('Rp980.680');
    }
    await accessible();
    await page.reload();
    await page.getByRole('button', { name: 'Mulai sesi latihan' }).waitFor();
    assert.deepEqual(outbound, []);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Layout 4 daily-use Chromium ${width}px ${colorScheme} lulus`);
  }
} finally {
  await browser.close();
}
