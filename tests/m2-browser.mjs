import assert from 'node:assert/strict';
import { mkdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'https://gt-lab.test';
const output = resolve(process.env.GT_SCREENSHOTS ?? 'docs/m2-evidence');
const dist = resolve('dist');
const viewportCases = [
  [320, 640], [360, 780], [390, 844], [430, 932], [768, 1024],
  [1024, 768], [1280, 800], [1440, 1000], [1920, 1080],
];
const shots = { 390: 'mobile', 768: 'tablet', 1440: 'desktop' };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
await mkdir(output, { recursive: true });

async function testPage(viewport, options = {}) {
  const context = await browser.newContext({ viewport, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort('blockedbyclient');
    const filename = resolve(dist, url.pathname === '/' ? 'index.html' : '.' + url.pathname);
    if (!filename.startsWith(dist + '/') || !(await stat(filename).catch(() => null))?.isFile()) {
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ path: filename });
  });
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Ringkasan', exact: true }).waitFor();
  return { context, page, errors };
}

async function geometry(page, scope = 'main') {
  const geometry = await page.locator(scope).evaluate(element => {
    const root = document.documentElement;
    const clipping = [...element.querySelectorAll('.metric-value, .numeric, .bars, .button, input, select')]
      .filter(item => item.getClientRects().length && item.clientWidth)
      .filter(item => !item.closest('.table-scroll') && !item.matches('input')
        && item.scrollWidth > item.clientWidth + 1)
      .map(item => item.textContent?.trim() || item.className);
    return { overflow: root.scrollWidth - root.clientWidth, clipping };
  });
  assert.equal(geometry.overflow, 0);
  assert.deepEqual(geometry.clipping, []);
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true, level: 1 });
const entry = page => page.getByRole('button', { name: 'Catat', exact: true });
const dialog = page => page.getByRole('dialog');
const submit = page => dialog(page).getByRole('button', { name: 'Simpan demo', exact: true });
const amount = page => dialog(page).getByLabel('Nominal (Rp)');
const saved = page => page.getByText('Transaksi demo tersimpan di tab ini.', { exact: true });
const nav = (page, width) => page.getByRole('navigation', {
  name: width >= 992 ? 'Navigasi utama' : 'Navigasi seluler',
});
async function navigate(page, width, name) {
  if (width < 992 && !['Ringkasan', 'Transaksi', 'Rencana'].includes(name)) {
    await nav(page, width).getByRole('button', { name: 'Lainnya' }).click();
    await dialog(page).getByRole('link', { name, exact: true }).click();
  } else {
    await nav(page, width).getByRole('link', { name, exact: true }).click();
  }
  await heading(page, name).waitFor();
}

async function axe(page, label) {
  const { violations } = await new AxeBuilder({ page }).withTags([
    'wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa',
  ]).analyze();
  assert.deepEqual(violations.map(v => [v.id, v.nodes.map(node => node.target)]), [], label);
}

try {
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of viewportCases) {
      const { context, page, errors } = await testPage({ width, height }, { colorScheme: theme, reducedMotion: 'reduce' });
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      assert.equal(await page.locator('.metric-value').allTextContents().then(values => values.join('|').replace(/\s/g, '')),
        'Rp0|Rp1.500.000|Rp5.000.000|Rp3.500.000');
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Google Sans Flex') && font.status === 'loaded')), true);
      await geometry(page);
      for (const box of await nav(page, width).locator('a, button').all()) {
        const rect = await box.boundingBox();
        assert.ok(rect && rect.height >= 44 && rect.width >= 44);
      }
      if (shots[width]) await page.screenshot({ path: resolve(output, shots[width] + '-' + theme + '.png') });
      if ([320, 1440].includes(width)) await axe(page, 'Dashboard ' + width + ' ' + theme);
      await page.getByRole('button', { name: /^8–14 Nov/ }).click();
      assert.equal(await page.getByRole('button', { name: /^8–14 Nov/ }).getAttribute('aria-pressed'), 'true');
      await page.getByRole('button', { name: 'Sembunyikan nominal' }).click();
      assert.ok((await page.locator('.metric-value').allTextContents()).every(text => text === '••••'));
      await page.getByRole('button', { name: 'Tampilkan nominal' }).click();

      for (const name of ['Transaksi', 'Rekening', 'Rencana', 'Panduan pengguna', 'Pengaturan']) {
        await navigate(page, width, name);
        await geometry(page);
      }
      await page.getByText('Lisensi & Atribusi', { exact: true }).click();
      assert.equal(await page.evaluate(async () => (await fetch('/licenses/THIRD_PARTY_NOTICES.txt')).status), 200);
      await navigate(page, width, 'Ringkasan');
      await entry(page).click();
      await geometry(page, 'dialog');
      assert.equal(await dialog(page).evaluate(el => getComputedStyle(el).animationName), 'none');
      await submit(page).click();
      await dialog(page).getByRole('alert').waitFor();
      assert.equal(await amount(page).evaluate(el => document.activeElement === el), true);
      await amount(page).fill('12500');
      await dialog(page).getByLabel('Catatan (opsional)').fill('Draf aman saat layar berubah');
      await page.keyboard.press('Tab');
      assert.ok(await dialog(page).evaluate(el => el.contains(document.activeElement)));
      if ([320, 768, 1024, 1440].includes(width)) {
        await page.setViewportSize({ width: height, height: Math.min(width, 900) });
        await geometry(page, 'dialog');
        assert.equal(await amount(page).inputValue(), '12500');
        assert.equal(await dialog(page).getByLabel('Catatan (opsional)').inputValue(), 'Draf aman saat layar berubah');
        await page.setViewportSize({ width, height });
        await page.setViewportSize({ width, height: 340 });
        const note = dialog(page).getByLabel('Catatan (opsional)');
        await note.focus();
        await note.scrollIntoViewIfNeeded();
        const bounds = await note.boundingBox();
        assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 341);
        await geometry(page, 'dialog');
        await page.setViewportSize({ width, height });
      }
      if ([320, 1440].includes(width)) await axe(page, 'Form ' + width + ' ' + theme);
      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'hidden' });
      assert.equal(await entry(page).evaluate(el => document.activeElement === el), true);
      await entry(page).click();
      assert.equal(await amount(page).inputValue(), '12500');
      await dialog(page).getByRole('button', { name: 'Tutup', exact: true }).click();
      assert.deepEqual(errors, []);
      console.log(theme + ' ' + width + 'x' + height + ' layout, nav, chart, entry, keyboard OK');
      await context.close();
    }
  }

  for (const [width, theme] of [[390, 'light'], [768, 'dark'], [1440, 'dark']]) {
    const { context, page, errors } = await testPage({ width, height: 820 }, { colorScheme: theme });
    for (const [kind, value] of [['Pemasukan', '100000'], ['Pengeluaran', '125000'], ['Transfer', '70000']]) {
      await entry(page).click();
      await dialog(page).getByRole('radio', { name: kind }).check();
      await amount(page).fill(value);
      await dialog(page).getByLabel('Catatan (opsional)').fill('Uji ' + kind);
      if (kind === 'Transfer') {
        await dialog(page).getByLabel('Rekening tujuan').selectOption('Dompet uji');
        await submit(page).click();
        await dialog(page).getByText('Pilih rekening tujuan yang berbeda.').waitFor();
        await dialog(page).getByLabel('Rekening tujuan').selectOption('Tabungan uji');
        await dialog(page).getByLabel('Biaya aktual (opsional)').fill('2500');
      }
      await submit(page).click();
      await dialog(page).getByText('Memeriksa penyimpanan demo…').waitFor();
      assert.equal(await saved(page).count(), 0);
      await saved(page).waitFor();
      await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    }
    assert.equal((await page.locator('.metric-value').allTextContents())[1].replace(/\s/g, ''), 'Rp1.472.500');
    for (const scenario of ['pending', 'error', 'conflict']) {
      await entry(page).click();
      await amount(page).fill('900');
      await dialog(page).getByText('Skenario uji demo').click();
      await dialog(page).getByLabel('Hasil percobaan pertama').selectOption(scenario);
      await submit(page).click();
      const text = { pending: 'Simulasi tertunda.', error: 'Simulasi gagal.', conflict: 'Simulasi konflik ID.' }[scenario];
      await dialog(page).getByText(new RegExp('^' + text)).waitFor();
      assert.equal(await saved(page).count(), 0);
      await dialog(page).getByRole('button', { name: 'Tutup dan simpan draf' }).click();
      await entry(page).click();
      assert.equal(await amount(page).inputValue(), '900');
      if (scenario === 'conflict') {
        await dialog(page).getByRole('button', { name: 'Tinjau draf' }).click();
        await dialog(page).getByText('Draf siap diperiksa.', { exact: false }).waitFor();
        await submit(page).click();
      } else await dialog(page).getByRole('button', { name: 'Coba simpan lokal' }).click();
      await saved(page).waitFor();
      await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    }

    await entry(page).click();
    await dialog(page).getByRole('radio', { name: 'Pengeluaran' }).check();
    await amount(page).fill('9999999999999');
    await dialog(page).getByLabel('Catatan (opsional)').fill('TransaksiDenganNamaPanjang'.repeat(4));
    await submit(page).click();
    await saved(page).waitFor();
    await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    await page.setViewportSize({ width: 320, height: 680 });
    await geometry(page);
    await page.getByText('Kas demo belum mencukupi seluruh alokasi.', { exact: false }).waitFor();
    await page.setViewportSize({ width, height: 820 });

    await navigate(page, width, 'Pengaturan');
    const preference = theme === 'dark' ? 'light' : 'dark';
    await page.getByLabel('Tema').selectOption(preference);
    await page.reload();
    await heading(page, 'Pengaturan').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), preference);
    await page.getByLabel('Tema').selectOption('system');
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    await navigate(page, width, 'Transaksi');
    assert.equal(await page.getByText('Uji Transfer', { exact: true }).filter({ visible: true }).count(), 1);
    await page.getByLabel('Saring transaksi').fill('tak ada transaksi ini');
    await page.getByText('Transaksi tidak ditemukan').waitFor();
    await page.getByRole('button', { name: 'Cari transaksi' }).click();
    await dialog(page).getByLabel('Cari nama, jenis, atau rekening').fill('Uji Transfer');
    await dialog(page).getByText('Uji Transfer', { exact: true }).filter({ visible: true }).waitFor();
    await dialog(page).getByRole('link', { name: 'Buka daftar transaksi' }).click();
    await navigate(page, width, 'Panduan pengguna');
    await page.getByLabel('Cari panduan').fill('tidak ada');
    await page.getByText('Panduan tidak ditemukan').waitFor();
    await page.getByRole('button', { name: 'Buka tur singkat' }).click();
    await dialog(page).getByRole('button', { name: 'Lanjut' }).click();
    await dialog(page).getByRole('button', { name: 'Lewati' }).click();
    if (width < 992) {
      await nav(page, width).getByRole('button', { name: 'Lainnya' }).click();
      await dialog(page).getByRole('link', { name: 'Diagnostik M1' }).click();
    } else await page.getByRole('link', { name: 'Diagnostik M1', exact: true }).click();
    await heading(page, 'Diagnostik Google Sheets').waitFor();
    await geometry(page);
    await page.getByRole('link', { name: 'Panduan uji' }).click();
    assert.equal(await page.locator('#panduan').getAttribute('open') !== null, true);
    assert.equal(await page.getByRole('button', { name: 'Hubungkan Google' }).isDisabled(), true);
    await page.getByRole('link', { name: 'Ruang demo' }).click();
    await heading(page, 'Ringkasan').waitFor();
    assert.deepEqual(errors, []);
    console.log(theme + ' ' + width + ' saves, validation, recovery, large negative balance, theme, search, guide and M1 entry OK');
    await context.close();
  }
} finally {
  await browser.close();
}
