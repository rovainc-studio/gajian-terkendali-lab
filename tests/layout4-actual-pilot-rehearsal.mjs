import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { preview } from 'vite';

const { chromium } = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'))('playwright-core');
const origin = 'http://localhost:5173';
const product = process.argv.includes('--product');
const server = await preview({ configFile: resolve('vite.layout4-connected.config.ts'),
  mode: product ? 'connected-product-rehearsal' : 'connected-pilot-rehearsal' });
let browser;
const requests = [];
const outside = [];
const pageErrors = [];
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const fill = (page, label, value) => page.getByLabel(label, { exact: true }).fill(value);
const status = (page, predicate) => page.getByRole('status').filter({ hasText: predicate }).waitFor();
const report = page => page.getByRole('region', { name: 'Laporan terverifikasi' });
const expectedCash = [980000, 981000, 980845, 980825, 980855, 980980, 980960, 980960, 981350, 981250, 981250, 981250, 981250];
const rupiah = value => 'Rp' + value.toLocaleString('id-ID');
const show = async (page, view) => {
  if (!product) return;
  const nav = page.getByRole('navigation', { name: 'Bagian jurnal harian' });
  const item = nav.getByRole('button', { name: view, exact: true });
  if (['Kelola', 'Laporan'].includes(view) && !await item.isVisible()) {
    await click(page, 'Pengaturan');
    await page.getByRole('region', { name: 'Pengelolaan dan laporan' }).getByRole('button', { name: view, exact: true }).click();
  } else if (view === 'Pengaturan' && !await item.isVisible()) await click(page, view);
  else await item.click();
};
async function sessionTools(page) {
  await show(page, 'Pengaturan');
  const disclosure = page.locator('summary').filter({ hasText: 'Periksa atau pulihkan sesi' });
  if (product && !await disclosure.evaluate(node => node.parentElement.open)) await disclosure.click();
}
async function version(page, head) {
  await show(page, 'Ringkasan');
  await report(page).getByText('Sampai 1 Desember 2026 · versi ' + head, { exact: true }).waitFor();
  await totals(page, rupiah(expectedCash[head]), rupiah(head < 3 ? 80000 : 80240));
}
const writes = () => requests.filter(entry => entry.channel === 'writes').length;
const count = () => Object.fromEntries(['drive', 'reads', 'writes'].map(channel => [channel, requests.filter(entry => entry.channel === channel).length]));

async function newPage(viewport) {
  const context = await browser.newContext({ viewport });
  await context.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) {
      outside.push(request.url());
      return route.abort();
    }
    if (request.url().endsWith('/fixture')) requests.push({ channel: request.postDataJSON().channel });
    return route.continue();
  });
  const page = await context.newPage();
  if (product) page.setDefaultTimeout(8000);
  page.on('pageerror', error => pageErrors.push(error.message));
  const response = await page.goto(origin);
  assert.match(response.headers()['content-security-policy'], /connect-src 'self';/);
  return page;
}

async function prepare(page, code) {
  await page.getByLabel('Saya menggunakan data fiktif dalam lingkup uji').check();
  await page.getByLabel('Simpan checkpoint dan pending dummy di browser ini').check();
  if (code) await fill(page, 'Kode perangkat pilot', code);
  await click(page, 'Siapkan koneksi');
  await status(page, /Sesi siap/);
}

async function select(page, target, witness, action) {
  await fill(page, 'Identitas workbook dummy', target);
  await fill(page, 'Bukti head tepercaya dari sumber terpisah', witness);
  await page.getByLabel('Saya memeriksa sumber dan versi bukti').check();
  await click(page, action);
}

async function download(page, label) {
  if (product && label !== 'Unduh identitas workbook') await sessionTools(page);
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, label)]);
  return await readFile(await file.path(), 'utf8');
}

async function post(page, type, amount, fee = '0', received) {
  await show(page, 'Catat');
  await page.getByLabel('Jenis transaksi', { exact: true }).selectOption(type);
  await page.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
  if (type === 'income') await page.getByLabel('Kategori transaksi', { exact: true }).selectOption('income-salary');
  if (type === 'transfer') {
    await page.getByLabel('Rekening tujuan', { exact: true }).selectOption('save');
    await fill(page, 'Nominal diterima (Rp)', received);
  }
  await fill(page, 'Nominal (Rp)', amount);
  if (type !== 'income') await fill(page, 'Biaya (Rp)', fee);
  await click(page, 'Simpan transaksi');
}

async function totals(page, cash, savings) {
  for (const [label, value] of [['Saldo tercatat', cash], ['Dana simpanan', savings], ['Selisih', 'Rp0']]) {
    await report(page).getByText(label, { exact: true }).locator('..').getByText(value, { exact: true }).waitFor();
  }
}

try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
  const a = await newPage({ width: 1280, height: 900 });
  await prepare(a, 'rehearsal-only-device-A-000000000');
  if (product) {
    await a.getByText('Tanggal dan saldo awal workbook baru', { exact: true }).click();
    const opening = a.getByLabel('Saldo awal operasional (Rp)', { exact: true });
    assert.equal(await opening.inputValue(), '900.000');
    assert.equal(await opening.getAttribute('inputmode'), 'numeric');
    const beforeSetup = count();
    await opening.fill('');
    assert(await a.getByRole('button', { name: 'Buat satu workbook dummy', exact: true }).isDisabled());
    assert.deepEqual(count(), beforeSetup);
    await opening.fill('900.000');
  }
  await click(a, 'Buat satu workbook dummy');
  await version(a, 0);
  const target = await download(a, 'Unduh identitas workbook');
  await post(a, 'income', product ? '1.000' : '1000');
  await version(a, 1);
  await post(a, 'expense', '150', '5');
  await version(a, 2);
  await post(a, 'transfer', '250', '10', '240');
  await version(a, 3);

  async function transaction(amount) {
    if (product) {
      await show(a, 'Riwayat');
      await a.getByRole('button', { name: new RegExp('Rp' + amount + '\\b') }).click();
      return a.getByRole('dialog');
    }
    const row = a.locator('details').filter({ has: a.getByText('Pengeluaran · 2026-12-01 · Rp' + amount, { exact: true }) });
    await row.locator('summary').click();
    return row;
  }
  const original = await transaction(150);
  if (product) assert.equal(await original.getByText('Ubah kategori transaksi lama', { exact: true }).count(), 0);
  await original.getByRole('button', { name: /Tinjau untuk koreksi|Koreksi transaksi/ }).click();
  if (product) {
    await a.getByRole('heading', { name: 'Koreksi transaksi', exact: true }).waitFor();
    assert.equal(await a.getByLabel('Nominal (Rp)', { exact: true }).inputValue(), '150');
  }
  await fill(a, 'Nominal (Rp)', '120');
  await fill(a, 'Alasan koreksi', 'Perbaiki nominal kuitansi latihan');
  await click(a, 'Simpan koreksi');
  await version(a, 4);
  const revised = await transaction(120);
  if (product) await revised.locator('summary').filter({ hasText: 'Batalkan transaksi' }).click();
  await revised.getByLabel('Alasan pembatalan').fill('Batalkan catatan latihan');
  await revised.getByRole('button', { name: 'Batalkan transaksi', exact: true }).click();
  await version(a, 5);

  await show(a, 'Kelola');
  await a.getByText('Penyesuaian saldo', { exact: true }).click();
  const adjustment = a.locator('form').filter({ has: a.getByRole('button', { name: 'Catat penyesuaian', exact: true }) });
  await adjustment.getByLabel('Rekening kas').selectOption('ops');
  await fill(a, 'Perubahan saldo (Rp)', '-20');
  await fill(a, 'Alasan penyesuaian', 'Selisih kas latihan');
  await click(a, 'Catat penyesuaian');
  await version(a, 6);
  await show(a, 'Utang');
  if (product) await a.getByText('Daftarkan utang baru', { exact: true }).click();
  await fill(a, 'Nama utang', 'Cicilan dummy');
  if (product) {
    assert.equal(await a.getByText('Utang dari sebelum saldo awal', { exact: true }).count(), 0);
    assert.equal(await a.getByText('Revisi saldo awal', { exact: true }).count(), 0);
    assert.equal(await a.getByText('Catat transaksi sebelum saldo awal', { exact: true }).count(), 0);
    assert.equal(await a.getByRole('button', { name: 'Arsipkan rekening', exact: true, includeHidden: true }).count(), 0);
  }
  await fill(a, 'Pokok terdaftar (Rp)', '400');
  await click(a, 'Daftarkan utang');
  await version(a, 7);
  await show(a, 'Utang');
  await a.getByText(/Cicilan dummy · Sisa pokok/).click();
  if (product) await a.getByText('Catat pencairan dana', { exact: true }).click();
  const disbursement = a.locator('form').filter({ has: a.getByRole('button', { name: 'Catat pencairan', exact: true }) });
  await disbursement.getByLabel('Rekening kas').selectOption('ops');
  await fill(a, 'Dana diterima (Rp)', '390');
  await fill(a, 'Biaya dipotong (Rp)', '10');
  await click(a, 'Catat pencairan');
  await version(a, 8);
  const prior = await download(a, 'Unduh bukti terpisah');

  if (product) await sessionTools(a);
  else await a.getByText('Latihan memulihkan simpan', { exact: true }).click();
  await click(a, 'Siapkan simulasi simpan tertunda');
  await show(a, 'Utang');
  if (product) {
    const debt = a.locator('summary').filter({ hasText: /Cicilan dummy · Sisa pokok/ });
    if (!await debt.evaluate(node => node.parentElement.open)) await debt.click();
    await debt.locator('..').locator('summary').filter({ hasText: /^Bayar cicilan$/ }).click();
  }
  const payment = a.locator('form').filter({ has: a.getByRole('button', { name: 'Catat pembayaran', exact: true }) });
  await payment.getByLabel('Rekening kas').selectOption('ops');
  await fill(a, 'Debit cicilan aktual (Rp)', '100');
  await click(a, 'Catat pembayaran');
  await status(a, /Simpan tertunda/);
  const afterAcknowledgment = writes();
  await a.reload();
  await prepare(a);
  await select(a, target, prior, 'Buka checkpoint tersimpan');
  await click(a, 'Periksa ulang simpan');
  await version(a, 9);
  assert.equal(writes(), afterAcknowledgment);

  await show(a, 'Utang');
  await a.getByText(/Cicilan dummy · Sisa pokok/).click();
  await fill(a, 'Pokok (Rp)', '80');
  await fill(a, 'Bunga (Rp)', '15');
  await fill(a, 'Admin (Rp)', '5');
  await fill(a, 'Rujukan pembagian', 'Struk latihan');
  await click(a, 'Konfirmasi pokok dan biaya');
  await version(a, 10);
  await show(a, 'Rencana');
  await fill(a, 'Hari gajian', '1');
  await fill(a, 'Perkiraan gaji (Rp)', '800');
  await click(a, 'Simpan jadwal gajian');
  await version(a, 11);
  await show(a, 'Rencana');
  if (!product || await a.getByRole('button', { name: 'Verifikasi seluruh histori untuk laporan', exact: true }).isVisible()) {
    await click(a, 'Verifikasi seluruh histori untuk laporan');
  }
  await click(a, 'Simpan rencana anggaran');
  await version(a, 12);
  const witness = await download(a, 'Unduh bukti terpisah');
  const archive = await download(a, 'Unduh arsip');
  assert.equal(JSON.parse(archive).records.length, 12);
  assert.equal(writes(), 13);
  const writer = count();
  assert.deepEqual(writer, product ? { drive: 53, reads: 38, writes: 13 } : { drive: 56, reads: 39, writes: 13 });

  const b = await newPage({ width: 390, height: 844 });
  const beforeKit = count();
  await b.getByText('Periksa kit recovery secara offline', { exact: true }).click();
  const attach = (label, file) => b.getByLabel(label, { exact: true }).setInputFiles({
    name: 'dummy.json', mimeType: 'application/json', buffer: Buffer.from(file),
  });
  await attach('Berkas identitas kit', target);
  await attach('Berkas arsip privat', archive);
  await attach('Berkas bukti terpisah', prior);
  await click(b, 'Verifikasi kit lokal');
  await status(b, /Kit recovery ditolak/);
  await attach('Berkas bukti terpisah', witness);
  await click(b, 'Verifikasi kit lokal');
  await status(b, /Kit cocok sampai versi 12.*selisih Rp0/);
  assert.deepEqual(count(), beforeKit);
  await prepare(b, 'rehearsal-only-device-B-000000000');
  assert(await b.getByRole('button', { name: 'Buat satu workbook dummy' }).isDisabled());
  await select(b, target, witness, 'Pasangkan dengan bukti');
  await version(b, 12);
  if (product) {
    const navigation = b.getByRole('navigation', { name: 'Bagian jurnal harian' });
    assert.deepEqual(await navigation.getByRole('button').allTextContents(), ['Ringkasan', 'Riwayat', 'Rencana']);
  }
  assert.equal(await b.getByRole('button', { name: 'Simpan transaksi' }).count(), 0);
  assert.equal(await b.getByRole('button', { name: 'Simpan rencana anggaran' }).count(), 0);
  assert.equal(writes(), 13);
  const combined = count();
  assert.deepEqual(combined, product ? { drive: 59, reads: 40, writes: 13 } : { drive: 62, reads: 41, writes: 13 });
  // Extra fault control after the planned sequence. Fail the integrity
  // check during an ordinary read, before any new pending state exists.
  await a.route('**/_layout4_connected/fixture', async route => {
    const request = route.request();
    if (request.postDataJSON().channel !== 'reads') return route.fallback();
    assert.equal(new URL(request.url()).origin, origin);
    const response = await fetch(request.url(), { method: 'POST', body: request.postData(),
      headers: { 'Content-Type': 'application/json', origin, 'Sec-Fetch-Site': 'same-origin',
        'X-GT2-Pilot-Ticket': await request.headerValue('x-gt2-pilot-ticket') } });
    assert.equal(response.status, 200);
    const json = await response.json();
    await route.fulfill({ status: 200, json: { ...json, developerMetadata: [] } });
  }, { times: 1 });
  if (product) await sessionTools(a);
  await click(a, 'Perbarui checkpoint');
  await status(a, /Run dihentikan tanpa kirim ulang/);
  await show(a, 'Catat');
  assert(await a.getByRole('button', { name: 'Simpan transaksi', exact: true }).isDisabled());
  await click(b, 'Lihat pemakaian run');
  await b.getByRole('alert').filter({ hasText: /ditolak oleh loopback/ }).waitFor();
  assert.equal(writes(), 13);
  assert.deepEqual(outside, []);
  assert.deepEqual(pageErrors, []);
  console.log(JSON.stringify({ mode: product ? 'product-rehearsal-fixture' : 'rehearsal-fixture', writer, combined, head: 12, cash: 981250, savings: 80240,
    delta: 0, retryWrites: 0, readerWrites: 0, invalidHistoryHalted: true, outsideRequests: outside.length }));
} finally {
  await browser?.close();
  await new Promise((done, fail) => server.httpServer.close(error => error ? fail(error) : done()));
}
