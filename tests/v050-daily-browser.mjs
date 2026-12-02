import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'http://127.0.0.1:5179';
const entry = origin + '/v050.html?harian=1';
const at = '2028-02-28T16:59:00.000Z';
const nextDay = '2028-02-28T17:00:00.000Z';
const output = process.env.GT_SCREENSHOTS;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const heading = (page, name) => page.getByRole('heading', { name, exact: true, level: 1 });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const visible = locator => locator.waitFor({ state: 'visible' });
const hidden = locator => locator.waitFor({ state: 'hidden' });

async function shot(page, name, fullPage = false) {
  if (output) await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled', fullPage });
}
async function checkSurface(page, name) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, name);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(axe.violations.map(row => ({ id: row.id, targets: row.nodes.map(node => node.target) })), [], name);
}
async function route(page, name, title = name) {
  const nav = page.getByRole('navigation', { name: page.viewportSize().width <= 750 ? 'Navigasi seluler' : 'Navigasi utama' });
  await nav.getByRole('link', { name, exact: true }).click();
  await visible(heading(page, title));
}

async function open(viewport) {
  const context = await browser.newContext({ viewport, locale: 'id-ID', timezoneId: 'America/Los_Angeles',
    reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true });
  const failures = [];
  await context.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
    failures.push(request.url());
    return route.abort();
  });
  await context.addInitScript(() => {
    window.storageCalls = [];
    for (const key of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
      Object.defineProperty(window, key, { get() { window.storageCalls.push(key); throw Error('Storage accessed: ' + key); } });
    }
  });
  const page = await context.newPage();
  page.on('websocket', socket => failures.push(socket.url()));
  page.on('pageerror', error => failures.push(error.message));
  await page.clock.setFixedTime(new Date(at));
  const response = await page.goto(entry);
  assert.match(response.headers()['content-security-policy'], /connect-src 'none'/);
  await visible(heading(page, 'Siapkan pencatatan harian'));
  await page.evaluate(() => document.fonts.ready);
  return { page, async checked() {
    assert.deepEqual(failures, []);
    assert.deepEqual(await page.evaluate(() => window.storageCalls), []);
    assert.deepEqual(await context.cookies(), []);
    await context.close();
  } };
}

async function fillSetup(page) {
  await page.getByLabel('Nama rekening').fill('Dana libur 89');
  await button(page, 'Tambah rekening').click();
  await page.getByLabel('Tanggal saldo awal').fill('2028-02-27');
  await page.getByLabel('Operasional · saldo awal (Rp)').fill('645987');
  await page.getByLabel('Dana libur 89 · saldo awal (Rp)').fill('27500');
  await page.getByLabel('Hari gajian').selectOption('31');
}

try {
  const desktop = await open({ width: 1440, height: 1000 });
  const { page } = desktop;
  assert.equal(await page.getByLabel('Tanggal saldo awal').inputValue(), '2028-02-28');
  await checkSurface(page, 'onboarding desktop');
  await fillSetup(page);
  await shot(page, 'desktop-setup-light', true);
  await button(page, 'Konfirmasi saldo awal').click();
  await visible(heading(page, 'Ringkasan'));
  await visible(page.getByText('Rp673.487', { exact: true }));
  await route(page, 'Riwayat');
  await button(page, 'Kelola kategori').click();
  await button(page, 'Tambah kategori').click();
  await dialog(page).getByLabel('Nama kategori').fill('Transport kru 89');
  await dialog(page).getByLabel('Kelompok anggaran').selectOption('needs');
  await button(dialog(page), 'Simpan kategori').click();
  await hidden(dialog(page));

  await button(page, 'Catat').click();
  const form = dialog(page);
  assert.equal(await form.getByLabel('Tanggal transaksi').inputValue(), '2028-02-28');
  await form.getByLabel('Nominal (Rp)', { exact: true }).fill('12937');
  await form.getByLabel('Tanggal transaksi').fill('2028-02-27');
  await form.getByLabel('Kategori transaksi').selectOption({ label: 'Transport kru 89' });
  await form.getByLabel('Catatan transaksi (opsional)').fill('Kereta sintetis 89');
  await button(form, 'Simpan transaksi').click();
  await hidden(form);
  await visible(page.getByText('Kereta sintetis 89', { exact: true }));
  await button(page, 'Koreksi').click();
  await form.getByLabel('Alasan koreksi').fill('Cocokkan struk 89');
  await form.getByLabel('Nominal (Rp)', { exact: true }).fill('13001');
  await page.clock.setFixedTime(new Date(nextDay));
  await button(form, 'Simpan koreksi').click();
  await visible(form.getByText(/Waktu konfirmasi berubah/));
  await page.keyboard.press('Escape');
  await hidden(form);
  await button(page, 'Koreksi').click();
  await form.getByLabel('Alasan koreksi').fill('Cocokkan struk 89');
  await form.getByLabel('Nominal (Rp)', { exact: true }).fill('13001');
  await button(form, 'Simpan koreksi').click();
  await hidden(form);
  await visible(page.getByText('Diganti', { exact: true }));

  const category = page.locator('.v-simple-list li').filter({ hasText: 'Transport kru 89' });
  await button(category, 'Kelola').click();
  await button(form, 'Arsipkan kategori').click();
  await hidden(form);
  await visible(category.getByText('Diarsipkan', { exact: true }));
  await visible(page.getByText('Pengganti', { exact: true }));

  await route(page, 'Rekening');
  await button(page, 'Tambah rekening').click();
  await form.getByLabel('Nama rekening').fill('Kas proyek 109');
  await button(form, 'Buka rekening').click();
  await hidden(form);
  await visible(page.getByText('Kas proyek 109', { exact: true }));

  await button(page, 'Catat').click();
  await form.getByRole('radio', { name: 'Transfer' }).check();
  await form.getByLabel('Tanggal transaksi').fill('2028-02-28');
  assert.equal(await form.getByLabel('Rekening asal').locator('option').filter({ hasText: 'Kas proyek 109' }).count(), 0);
  await form.getByLabel('Tanggal transaksi').fill('2028-02-29');
  await form.getByLabel('Rekening asal').selectOption({ label: 'Operasional' });
  await form.getByLabel('Rekening tujuan').selectOption({ label: 'Dana libur 89' });
  await form.getByLabel('Nominal (Rp)', { exact: true }).fill('4923');
  await form.getByLabel('Biaya aktual (opsional)').fill('297');
  await form.getByLabel('Catatan transaksi (opsional)').fill('Setoran sintetis 89');
  await button(form, 'Simpan transaksi').click();
  await hidden(form);

  await route(page, 'Rencana');
  await button(page, 'Atur siklus').click();
  await form.getByLabel('Hari gajian').selectOption('30');
  await form.getByLabel('Estimasi gaji (Rp, opsional)').fill('1,25');
  assert.equal(await button(form, 'Simpan pengaturan').isDisabled(), true);
  await form.getByLabel('Estimasi gaji (Rp, opsional)').fill('7201345');
  await button(form, 'Simpan pengaturan').click();
  await hidden(form);
  await visible(page.getByText(/Hari 30 berlaku mulai/));
  await button(page, 'Susun rencana').click();
  await form.getByLabel('Pembagian').selectOption('manual');
  await form.getByLabel('Kebutuhan & cicilan (Rp)').fill('3987654');
  await form.getByLabel('Keinginan (Rp)').fill('890123');
  await form.getByLabel('Tabungan (Rp)').fill('1104567');
  await button(form, 'Konfirmasi rencana').click();
  await hidden(form);

  await route(page, 'Ringkasan');
  await visible(page.getByText('Rp660.189', { exact: true }));
  await checkSurface(page, 'ringkasan desktop');
  await shot(page, 'desktop-ringkasan-light');
  await route(page, 'Pengaturan');
  const download = page.waitForEvent('download');
  await button(page, 'Unduh cadangan').click();
  const file = await download;
  assert.match(file.suggestedFilename(), /^gt2-harian-sintetis-v\d+\.json$/);
  const raw = await readFile(await file.path(), 'utf8');
  const upload = page.getByLabel('Buka cadangan JSON untuk diperiksa');
  await upload.setInputFiles({ name: 'sintetis-rusak.json', mimeType: 'application/json',
    buffer: Buffer.from(raw.replace('Setoran sintetis 89', 'Setoran sintetis 90')) });
  await visible(page.getByText('Digest intent review berbeda.', { exact: true }));
  await upload.setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(raw) });
  await visible(page.getByText(/Cadangan cocok dengan bukti/));
  await button(page, 'Verifikasi ulang buku').click();
  await visible(page.getByText('Buku terverifikasi.', { exact: true }));
  await page.reload();
  await visible(heading(page, 'Siapkan pencatatan harian'));
  await desktop.checked();
  console.log('Lulus setup, pergantian hari Jakarta, transaksi, koreksi, kategori, rekening, siklus, anggaran, dan verifikasi cadangan');

  const mobile = await open({ width: 390, height: 844 });
  await button(mobile.page, 'Tema gelap').click();
  await checkSurface(mobile.page, 'onboarding seluler gelap');
  await fillSetup(mobile.page);
  await button(mobile.page, 'Konfirmasi saldo awal').click();
  await visible(heading(mobile.page, 'Ringkasan'));
  assert.equal(await button(mobile.page, 'Tema gelap').getAttribute('aria-pressed'), 'true');
  await button(mobile.page, 'Catat transaksi').click();
  await visible(dialog(mobile.page));
  await checkSurface(mobile.page, 'form transaksi seluler gelap');
  await shot(mobile.page, 'mobile-catat-dark');
  await mobile.page.keyboard.press('Escape');
  await hidden(dialog(mobile.page));
  assert.equal(await mobile.page.evaluate(() => document.activeElement.textContent.trim()), 'Catat transaksi');
  await route(mobile.page, 'Lainnya', 'Pengaturan');
  await checkSurface(mobile.page, 'pemulihan seluler gelap');
  await button(mobile.page, 'Verifikasi ulang buku').click();
  await visible(mobile.page.getByText('Buku terverifikasi.', { exact: true }));
  await mobile.page.getByRole('heading', { name: 'Cadangan dan pemulihan' }).evaluate(element => element.scrollIntoView({ block: 'start' }));
  await shot(mobile.page, 'mobile-pemulihan-dark');
  await mobile.checked();
  console.log('Lulus axe WCAG 2.1 A/AA, ukuran layar, keyboard, tema dan pemeriksaan isolasi');
} finally { await browser.close(); }
