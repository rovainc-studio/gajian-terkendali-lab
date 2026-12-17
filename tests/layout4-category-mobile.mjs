import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

// Use the hosted QC build, which stores this synthetic journal in memory.
const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium, devices, webkit } = tools('playwright-core');
const origin = 'https://gt2-category-fixture.test';
const customerHelpOnly = process.argv.includes('--customer-help');
const syncFeedbackOnly = process.argv.includes('--sync-feedback');
const before = customerHelpOnly || syncFeedbackOnly ? undefined : process.env.GT2_CATEGORY_BEFORE;
const evidence = customerHelpOnly ? process.env.GT2_HELP_SCREENSHOTS : process.env.GT2_CATEGORY_SCREENSHOTS;
const useChromium = Boolean(process.env.CHROMIUM_PATH);
const browser = useChromium ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await webkit.launch();
const click = (root, name) => root.getByRole('button', { name, exact: true }).tap();
const select = (root, name) => root.getByRole('radio', { name, exact: true }).locator('..').tap();
const mobileTabs = ['Ringkasan', 'Riwayat', 'Catat', 'Rencana', 'Utang'];
const originalNav = new Map();

async function navGeometry(nav) {
  return nav.locator('button:visible:not([data-view="entry"])').evaluateAll(nodes => nodes.map(node => {
    const { x, width, height, bottom } = node.getBoundingClientRect();
    return [x, width, height, window.innerHeight - bottom];
  }));
}

async function floatingCatat(page, nav) {
  const button = nav.getByRole('button', { name: 'Catat', exact: true });
  const circle = button.locator('.product-nav-icon');
  const shape = await circle.evaluate(node => {
    const rail = node.closest('.product-rail');
    const edge = rail.querySelector('.product-nav-cradle-edge');
    const svg = edge.ownerSVGElement.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const length = edge.getTotalLength();
    const clearance = Math.min(...Array.from({ length: 101 }, (_, i) => {
      const point = edge.getPointAtLength(length * i / 100);
      return Math.hypot(svg.left + point.x - x, svg.top + point.y - y) - box.width / 2;
    }));
    return {
      width: box.width, height: box.height, radius: getComputedStyle(node).borderRadius,
      glyph: node.querySelector('svg').getBoundingClientRect().width,
      centerError: Math.abs(x - svg.left - svg.width / 2),
      protrusion: rail.getBoundingClientRect().top - box.top, clearance,
      labelGap: node.nextElementSibling.getBoundingClientRect().top - box.bottom,
      exposedHit: document.elementFromPoint(x, box.top + 6)?.closest('button') === node.parentElement,
    };
  });
  assert.deepEqual([shape.width, shape.height, shape.radius, shape.glyph], [62, 62, '50%', 28]);
  assert(shape.centerError < 0.5 && shape.protrusion > 0 && shape.protrusion <= 20);
  assert(shape.clearance >= 5 && shape.clearance <= 6, `Notch clearance ${shape.clearance}px`);
  assert(shape.labelGap >= 4 && shape.exposedHit);
  await circle.tap({ position: { x: 31, y: 6 } });
  assert.equal(await button.getAttribute('aria-current'), 'page');
}

async function navigation(page, names) {
  const nav = page.getByRole('navigation', { name: 'Bagian jurnal harian' });
  const buttons = nav.locator('button:visible');
  assert.deepEqual(await buttons.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), names);
  const centers = await buttons.evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }));
  for (const name of names) {
    const button = nav.getByRole('button', { name, exact: true });
    await button.tap();
    assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
    assert.equal(await button.getAttribute('aria-current'), 'page');
    assert.deepEqual(await buttons.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];
    })), centers);
  }
  const history = nav.getByRole('button', { name: 'Riwayat', exact: true });
  assert.equal(await history.locator('svg > circle').count(), 1);
  await history.tap();
  assert.equal(await history.locator('use').getAttribute('href'), '#clock-circle-bold-duotone');
  const catat = nav.getByRole('button', { name: 'Catat', exact: true });
  const face = names.length === mobileTabs.length ? catat.locator('.product-nav-icon') : catat;
  const ratio = await face.evaluate(node => {
    const context = document.createElement('canvas').getContext('2d');
    const style = getComputedStyle(node);
    const linearize = rgb => rgb <= .04045 ? rgb / 12.92 : ((rgb + .055) / 1.055) ** 2.4;
    const luminance = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, opacity] = context.getImageData(0, 0, 1, 1).data;
      if (opacity !== 255) throw new Error('Primary navigation button has no filled surface');
      return .2126 * linearize(r / 255) + .7152 * linearize(g / 255) + .0722 * linearize(b / 255);
    };
    const values = [luminance(style.backgroundColor), luminance(style.color)].sort((a, b) => b - a);
    return (values[0] + .05) / (values[1] + .05);
  });
  assert(ratio >= 4.5, 'Catat primary contrast ' + ratio);
}

async function customerHelp(page, nav, colorScheme) {
  const welcome = page.getByRole('region', { name: 'Selamat datang di Gajian Terkendali' });
  await welcome.waitFor();
  const geometry = await navGeometry(nav);
  const screenshot = async name => {
    if (evidence) await page.screenshot({ path: join(evidence, name + '-' + colorScheme + '.png'), scale: 'css' });
  };
  await screenshot('sambutan');
  await click(welcome, 'Ikuti tur singkat');
  const tour = page.getByRole('dialog', { name: 'Tur singkat GT2' });
  await tour.getByText('Langkah 1 dari 3', { exact: true }).waitFor();
  await click(tour, 'Lanjut');
  await tour.getByText('Langkah 2 dari 3', { exact: true }).waitFor();
  await screenshot('tur');
  await click(tour, 'Kembali');
  await tour.getByText('Langkah 1 dari 3', { exact: true }).waitFor();
  await click(tour, 'Tutup');
  await tour.waitFor({ state: 'hidden' });
  await click(welcome, 'Lewati sambutan');
  await welcome.waitFor({ state: 'hidden' });
  await click(nav, 'Riwayat');
  const history = page.getByRole('region', { name: 'Riwayat transaksi aktif' });
  assert.equal(await history.locator('.product-ledger-row').count(), 0);
  await click(page, 'Pengaturan');
  const help = page.getByRole('region', { name: 'Bantuan menggunakan GT2' });
  await help.getByText('Pertanyaan umum', { exact: true }).tap();
  await help.getByText('Simpan masih tertunda?', { exact: true }).waitFor();
  await help.getByText('Tambahkan GT2 ke Layar Utama', { exact: true }).tap();
  await help.getByText('iPhone, Safari.', { exact: true }).waitFor();
  await help.getByText('Android, Chrome.', { exact: true }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await click(help, 'Ikuti tur singkat');
  await click(tour, 'Lanjut');
  await click(tour, 'Lanjut');
  await click(tour, 'Buka Catat');
  await tour.waitFor({ state: 'hidden' });
  const form = page.getByRole('region', { name: 'Catat transaksi', exact: true });
  const guide = form.getByRole('complementary', { name: 'Transaksi pertama' });
  await guide.waitFor();
  const nominal = form.getByLabel('Nominal (Rp)', { exact: true });
  assert.equal(await nominal.inputValue(), '');
  await screenshot('transaksi-pertama');
  await nominal.fill('25000');
  await click(form, 'Simpan transaksi');
  await page.getByText('Perubahan terverifikasi.', { exact: true }).waitFor();
  await guide.waitFor({ state: 'hidden' });
  await click(nav, 'Riwayat');
  const saved = history.getByRole('button', { name: /25\.000/ });
  await saved.waitFor();
  assert.equal(await saved.count(), 1);
  assert.equal(await history.locator('.product-ledger-row').count(), 1);

  assert.deepEqual(await nav.locator('button:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), mobileTabs);
  assert.deepEqual(await navGeometry(nav), geometry);
  await floatingCatat(page, nav);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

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
    if (syncFeedbackOnly) {
      await click(page, 'Pengaturan');
      await page.getByText('Periksa atau pulihkan sesi', { exact: true }).tap();
      await click(page, 'Siapkan simulasi simpan tertunda');
      await click(nav, 'Catat');
      const form = page.getByRole('region', { name: 'Catat transaksi', exact: true });
      await form.getByLabel('Nominal (Rp)', { exact: true }).fill('25000');
      await click(form, 'Simpan transaksi');
      await page.getByText('Simpan tertunda. Periksa ulang sebelum melanjutkan.', { exact: true }).waitFor();
      await page.getByText('Tunggu hasil pemeriksaan sebelum mencatat transaksi yang sama.', { exact: true }).waitFor();
      assert(await form.getByRole('button', { name: 'Simpan transaksi', exact: true }).isDisabled());
      await click(page, 'Periksa ulang simpan');
      await page.getByText('Perubahan terverifikasi.', { exact: true }).waitFor();
      await click(nav, 'Riwayat');
      const region = page.getByRole('region', { name: 'Riwayat transaksi aktif' });
      await region.getByRole('button', { name: /25\.000/ }).waitFor();
      assert.equal(await region.locator('.product-ledger-row').count(), 1);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      return;
    }
    if (customerHelpOnly) {
      await customerHelp(page, nav, colorScheme);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      return;
    }
    if (!candidate) originalNav.set(colorScheme, await navGeometry(nav));
    else if (originalNav.has(colorScheme)) assert.deepEqual(await navGeometry(nav), originalNav.get(colorScheme));
    const entry = nav.getByRole('button', { name: 'Catat', exact: true });
    await entry.tap();
    assert.equal(await entry.getAttribute('aria-current'), 'page');
    const form = page.getByRole('region', { name: 'Catat transaksi', exact: true });
    await form.getByLabel('Nominal (Rp)', { exact: true }).fill('25000');
    await form.getByLabel('Nominal (Rp)', { exact: true }).blur();
    const hasChoiceButtons = await form.getByRole('radio', { name: 'Belanja', exact: true }).count();
    if (hasChoiceButtons) await select(form, 'Belanja');
    else await form.getByLabel('Kategori transaksi').selectOption('expense-shopping');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (evidence) {
      const categories = hasChoiceButtons ? form.getByRole('group', { name: 'Kategori pengeluaran' }) :
        form.getByLabel('Kategori transaksi');
      await categories.evaluate(node => window.scrollBy(0, node.getBoundingClientRect().top - 170));
      await page.screenshot({ path: join(evidence, (candidate ? 'after-' : 'before-') + colorScheme + '.png'), scale: 'css' });
    }

    if (candidate) {
      const summary = nav.getByRole('button', { name: 'Ringkasan', exact: true });
      const background = button => button.evaluate(node => getComputedStyle(node).backgroundColor);
      assert.notEqual(await background(entry.locator('.product-nav-icon')), await background(summary));
      await floatingCatat(page, nav);
      const expenseChoices = form.getByRole('group', { name: 'Kategori pengeluaran' });
      const chip = name => expenseChoices.getByRole('radio', { name, exact: true }).locator('..').locator('span');
      const chipStyle = option => option.evaluate(node => {
        const style = getComputedStyle(node);
        return { height: node.getBoundingClientRect().height, radius: style.borderRadius, fill: style.backgroundColor };
      });
      const selected = await chipStyle(chip('Belanja')), idle = await chipStyle(chip('Makan'));
      assert(selected.height >= 44);
      assert.equal(selected.height, idle.height);
      assert.equal(selected.radius, idle.radius);
      assert.notEqual(selected.fill, idle.fill);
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
      await navigation(page, mobileTabs);
      if (evidence) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: join(evidence, 'after-riwayat-' + colorScheme + '.png'), scale: 'css' });
      }
      await page.setViewportSize({ width: 320, height: 667 });
      await navigation(page, mobileTabs);
      await floatingCatat(page, nav);
      const rail = nav.locator('..');
      await rail.evaluate(node => node.style.setProperty('--rail-left', '24px'));
      await floatingCatat(page, nav);
      await rail.evaluate(node => node.style.removeProperty('--rail-left'));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.setViewportSize({ width: 1280, height: 900 });
      await navigation(page, [...mobileTabs, 'Kelola', 'Laporan', 'Pengaturan']);
      assert.equal(await nav.locator('..').locator('.product-nav-cradle').isVisible(), false);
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
