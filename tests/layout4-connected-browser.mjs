import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { preview } from 'vite';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
let server;
const origin = 'http://localhost:5173';
const pilot = process.env.GT2_CONNECTED_PILOT_TEST === '1';
const requests = [];
const outside = [];
const errors = [];
let openingVersions = 0;

async function context(width, colorScheme) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme });
  await ctx.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) {
      outside.push(request.url());
      return route.abort();
    }
    if (request.url().endsWith('/fixture')) requests.push(request.postDataJSON());
    return route.continue();
  });
  return ctx;
}

const count = channel => requests.filter(row => row.channel === channel).length;
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const report = page => page.getByRole('region', { name: 'Laporan terverifikasi' });
const version = (page, number) => report(page).getByText('Sampai 1 Desember 2026 · versi ' + (number + openingVersions), { exact: true }).waitFor();
const status = (page, text) => page.getByRole('status').filter({ hasText: text }).waitFor();
const sourceConfirmation = page => page.getByLabel('Saya memeriksa sumber dan versi bukti');

async function prepare(page, durable) {
  page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto(origin);
  assert.match(response.headers()['content-security-policy'], /connect-src 'self';/);
  await page.getByLabel('Saya menggunakan data fiktif dalam lingkup uji').check();
  if (durable) await page.getByLabel('Simpan checkpoint dan pending dummy di browser ini').check();
  await click(page, 'Siapkan koneksi');
  await status(page, /Sesi siap/);
}

async function select(page, target, witness, reopen) {
  await page.getByLabel('Identitas workbook dummy', { exact: true }).fill(target);
  await page.getByLabel('Bukti head tepercaya dari sumber terpisah', { exact: true }).fill(witness);
  await sourceConfirmation(page).check();
  await click(page, reopen ? 'Buka checkpoint tersimpan' : 'Pasangkan dengan bukti');
}

async function download(page, label) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, label)]);
  return await readFile(await file.path(), 'utf8');
}

async function post(page, type, amount, fee = '0') {
  const journal = page.getByRole('region', { name: 'Catat transaksi' });
  await journal.getByLabel('Jenis transaksi', { exact: true }).selectOption(type);
  await journal.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
  if (type === 'transfer') await journal.getByLabel('Rekening tujuan', { exact: true }).selectOption('save');
  await journal.getByLabel('Nominal (Rp)', { exact: true }).fill(amount);
  if (type !== 'income') await journal.getByLabel('Biaya (Rp)', { exact: true }).fill(fee);
  await click(journal, 'Simpan transaksi');
}

async function amounts(page, cash, savings) {
  await report(page).getByText('Saldo tercatat', { exact: true }).locator('..').getByText(cash, { exact: true }).waitFor();
  await report(page).getByText('Dana simpanan', { exact: true }).locator('..').getByText(savings, { exact: true }).waitFor();
  await report(page).getByText('Selisih', { exact: true }).locator('..').getByText('Rp0', { exact: true }).waitFor();
}

async function accessible(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(violations.map(row => row.id), []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
}

try {
  server = await preview({ configFile: resolve('vite.layout4-connected.config.ts'), mode: pilot ? 'connected-pilot' : 'production' });
  const primary = await context(390, 'dark');
  const secondary = await context(1440, 'light');
  const wrong = await secondary.newPage();
  await wrong.route('**/_layout4_connected/fixture', async route => {
    const request = route.request().postDataJSON();
    if (new URL(request.url).pathname === '/drive/v3/about') {
      await route.fulfill({ json: { user: { permissionId: 'wrong', emailAddress: 'wrong@example.invalid' } } });
    } else await route.fallback();
  });
  await prepare(wrong, false);
  await click(wrong, 'Buat satu workbook dummy');
  await status(wrong, /Akun Google berbeda/);
  assert.equal(count('writes'), 0);
  await wrong.close();

  const a = await primary.newPage();
  await prepare(a, true);
  await accessible(a);
  await click(a, 'Buat satu workbook dummy');
  await version(a, 0);
  const target = await a.getByLabel(/Identitas workbook dummy untuk dipindahkan/).inputValue();
  await amounts(a, 'Rp980.000', 'Rp80.000');
  if (pilot) {
    const setup = a.getByRole('region', { name: 'Saldo awal dan histori lama' });
    await setup.getByText('Revisi saldo awal', { exact: true }).click();
    for (const [balance, expected] of [['899990', 'Rp979.990'], ['900000', 'Rp980.000']]) {
      await setup.getByLabel('Rekening saldo awal', { exact: true }).selectOption('ops');
      await setup.getByLabel('Saldo awal yang benar (Rp)', { exact: true }).fill(balance);
      await setup.getByLabel('Alasan revisi saldo awal', { exact: true }).fill('Bukti saldo fiktif ' + balance);
      await click(setup, 'Simpan revisi saldo awal');
      openingVersions++;
      await version(a, 0);
      await amounts(a, expected, 'Rp80.000');
    }
    await setup.getByText('Jejak revisi saldo awal', { exact: true }).click();
    await setup.getByText(/Rp900.000 menjadi Rp899.990/).waitFor();
    const prior = setup.locator(':scope > details').filter({ has: a.getByText('Catat transaksi prabaseline', { exact: true }) });
    await prior.locator('summary').click();
    await prior.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
    await prior.getByLabel('Nominal (Rp)', { exact: true }).fill('550');
    await prior.getByLabel('Rujukan transaksi lama', { exact: true }).fill('Uji nota sebelum baseline');
    await click(prior, 'Simpan histori saja');
    openingVersions++;
    await version(a, 0);
    await prior.getByText(/Uji nota sebelum baseline/).waitFor();
    await setup.getByText(/Saldo awal terkunci/).waitFor();
    await amounts(a, 'Rp980.000', 'Rp80.000');
    await prior.locator('summary').click();
  }
  await post(a, 'income', '1000');
  await version(a, 1);
  await post(a, 'expense', '400', '20');
  await version(a, 2);
  await post(a, 'transfer', '250', '10');
  await version(a, 3);
  await amounts(a, 'Rp980.570', 'Rp80.250');
  const head3 = await download(a, 'Unduh bukti terpisah');

  await a.getByText('Latihan memulihkan simpan', { exact: true }).click();
  await click(a, 'Siapkan simulasi simpan tertunda');
  const beforeAck = count('writes');
  await post(a, 'expense', '200');
  await status(a, /Simpan tertunda/);
  assert.equal(count('writes'), beforeAck + 1);
  await prepare(a, true);
  await select(a, target, head3, true);
  await status(a, /Simpan tertunda/);
  await click(a, 'Periksa ulang simpan');
  await version(a, 4);
  assert.equal(count('writes'), beforeAck + 1);
  const head4 = await download(a, 'Unduh bukti terpisah');

  await click(a, 'Tahan kirim perubahan berikutnya');
  const beforeSend = count('writes');
  await post(a, 'expense', '100');
  await status(a, /Batch pending siap/);
  assert.equal(count('writes'), beforeSend);
  await prepare(a, true);
  await select(a, target, head4, true);
  await status(a, /Simpan tertunda/);
  let changedPermission = false;
  const fixtureUrl = '**/_layout4_connected/fixture';
  const sharingChanged = async route => {
    const request = route.request().postDataJSON();
    if (new URL(request.url).pathname.endsWith('/permissions')) {
      changedPermission = true;
      await route.fulfill({ json: { permissions: [{ id: 'fictional-owner-permission', type: 'user', role: 'owner' },
        { id: 'guest', type: 'anyone', role: 'reader' }] } });
    } else await route.fallback();
  };
  await a.route(fixtureUrl, sharingChanged);
  await click(a, 'Periksa ulang simpan');
  await status(a, /Kepemilikan privat belum terverifikasi. Hentikan run/);
  assert(await a.getByRole('button', { name: 'Periksa ulang simpan' }).isDisabled());
  assert(changedPermission, 'Retry checked current ownership before writing');
  assert.equal(count('writes'), beforeSend);
  await a.unroute(fixtureUrl, sharingChanged);
  await prepare(a, true);
  await select(a, target, head4, true);
  await status(a, /Simpan tertunda/);
  await click(a, 'Periksa ulang simpan');
  await version(a, 5);
  assert.equal(count('writes'), beforeSend + 1);
  const head5 = await download(a, 'Unduh bukti terpisah');

  const tab = await primary.newPage();
  await prepare(tab, true);
  await select(tab, target, head5, true);
  await version(tab, 5);
  await post(a, 'income', '10');
  await version(a, 6);
  const beforeStale = count('writes');
  await post(tab, 'expense', '20');
  await status(tab, /Versi berubah pada tab lain/);
  assert.equal(count('writes'), beforeStale);
  await click(tab, 'Perbarui checkpoint');
  await version(tab, 6);
  const head6 = await download(a, 'Unduh bukti terpisah');
  await tab.close();

  const b = await secondary.newPage();
  await prepare(b, true);
  const bTarget = b.getByLabel('Identitas workbook dummy', { exact: true });
  const bProof = b.getByLabel('Bukti head tepercaya dari sumber terpisah', { exact: true });
  const pair = b.getByRole('button', { name: 'Pasangkan dengan bukti', exact: true });
  const reopen = b.getByRole('button', { name: 'Buka checkpoint tersimpan', exact: true });
  const beforeConfirmation = requests.length;
  assert(await sourceConfirmation(b).isDisabled());
  await bTarget.fill(target);
  await bProof.fill(head6);
  assert(await pair.isDisabled());
  assert(await reopen.isDisabled());
  await sourceConfirmation(b).check();
  assert(await pair.isEnabled());
  await bProof.fill(head5);
  assert(!await sourceConfirmation(b).isChecked());
  assert(await pair.isDisabled());
  await sourceConfirmation(b).check();
  await bTarget.fill(target + ' ');
  assert(!await sourceConfirmation(b).isChecked());
  assert(await reopen.isDisabled());
  assert.equal(requests.length, beforeConfirmation);
  await accessible(b);
  await select(b, target, head6, true);
  await status(b, /Checkpoint hilang/);
  await select(b, target, head5, false);
  await status(b, /berubah|head|Bukti/i);
  await select(b, target, head6, false);
  await version(b, 6);
  await accessible(b);

  await Promise.all([click(a, 'Tahan kirim perubahan berikutnya'), click(b, 'Tahan kirim perubahan berikutnya')]);
  await Promise.all([post(a, 'expense', '30'), post(b, 'expense', '40')]);
  await Promise.all([status(a, /Batch pending siap/), status(b, /Batch pending siap/)]);
  const beforeRace = count('writes');
  await Promise.all([click(a, 'Kirim batch tertahan'), click(b, 'Kirim batch tertahan')]);
  const outcome = await Promise.race([version(a, 7).then(() => [a, b]), version(b, 7).then(() => [b, a])]);
  const [winner, loser] = outcome;
  await status(loser, /Simpan tertunda/);
  assert.equal(count('writes'), beforeRace + 2);
  await click(loser, 'Periksa ulang simpan');
  await status(loser, /Simpan tertunda/);
  await loser.getByRole('button', { name: 'Periksa ulang simpan' }).waitFor();
  await loser.waitForFunction(() => !Array.from(document.querySelectorAll('button'))
    .find(button => button.textContent === 'Periksa ulang simpan')?.disabled);
  assert.equal(count('writes'), beforeRace + 2);
  await amounts(winner, winner === a ? 'Rp980.250' : 'Rp980.240', 'Rp80.250');
  const archive = JSON.parse(await download(winner, 'Unduh arsip'));
  const witness = JSON.parse(await download(winner, 'Unduh bukti terpisah'));
  assert.equal(archive.records.length, 7 + openingVersions);
  assert.deepEqual(JSON.parse(archive.proof), witness);
  if (pilot) {
    const kitIdentity = await download(winner, 'Unduh identitas workbook');
    assert.deepEqual(JSON.parse(kitIdentity), JSON.parse(target));
    const kit = await secondary.newPage();
    kit.on('pageerror', error => errors.push(error.message));
    await kit.goto(origin);
    await kit.getByText('Periksa kit recovery secara offline', { exact: true }).click();
    const kitRequests = requests.length;
    let kitEndpointCalls = 0;
    await kit.route('**/_layout4_connected/**', route => {
      kitEndpointCalls++;
      return route.abort();
    });
    const attach = (label, contents) => kit.getByLabel(label, { exact: true }).setInputFiles({
      name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(contents),
    });
    await attach('Berkas identitas kit', kitIdentity);
    await attach('Berkas arsip privat', JSON.stringify(archive));
    await attach('Berkas bukti terpisah', JSON.stringify(witness));
    await click(kit, 'Verifikasi kit lokal');
    await status(kit, new RegExp('Kit cocok sampai versi ' + (7 + openingVersions) + '.*selisih Rp0'));
    await attach('Berkas bukti terpisah', head6);
    assert.equal(await kit.getByText(/Kit cocok sampai versi/).count(), 0);
    await click(kit, 'Verifikasi kit lokal');
    await status(kit, /Kit recovery ditolak/);
    await attach('Berkas bukti terpisah', JSON.stringify(witness));
    await attach('Berkas identitas kit', JSON.stringify({ ...JSON.parse(kitIdentity), fileId: 'another-fixture-workbook' }));
    await click(kit, 'Verifikasi kit lokal');
    await status(kit, /Kit recovery ditolak/);
    await attach('Berkas identitas kit', kitIdentity);
    await attach('Berkas arsip privat', JSON.stringify({ ...archive, records: archive.records.slice(1) }));
    await click(kit, 'Verifikasi kit lokal');
    await status(kit, /Kit recovery ditolak/);
    assert.equal(requests.length, kitRequests);
    assert.equal(kitEndpointCalls, 0);
    await kit.close();

    const beforeHistory = count('reads');
    await post(winner, 'income', '1');
    await version(winner, 8);
    assert.equal(count('reads'), beforeHistory + 2);
    assert.equal(await winner.getByRole('button', { name: 'Periksa histori terbaru' }).count(), 0);
    assert.equal(await winner.getByRole('button', { name: 'Verifikasi seluruh histori untuk laporan' }).count(), 0);
    await winner.getByLabel('Nama utang', { exact: true }).fill('Cicilan UI');
    await winner.getByLabel('Pokok terdaftar (Rp)', { exact: true }).fill('400');
    await click(winner, 'Daftarkan utang');
    await version(winner, 9);
    await winner.getByText(/Cicilan UI · Sisa pokok/).click();
    const payment = winner.locator('form').filter({ has: winner.getByRole('button', { name: 'Catat pembayaran', exact: true }) });
    await payment.getByLabel('Rekening kas').selectOption('ops');
    await payment.getByLabel('Debit cicilan aktual (Rp)').fill('100');
    await payment.getByRole('button', { name: 'Catat pembayaran', exact: true }).click();
    await version(winner, 10);
    assert.equal(await payment.getByLabel('Debit cicilan aktual (Rp)').inputValue(), '');
    const allocation = winner.locator('form').filter({ has: winner.getByRole('button', { name: 'Konfirmasi pokok dan biaya', exact: true }) });
    await allocation.getByLabel('Pokok (Rp)').fill('80');
    await allocation.getByLabel('Bunga (Rp)').fill('15');
    await allocation.getByLabel('Admin (Rp)').fill('5');
    await allocation.getByLabel('Rujukan pembagian').fill('Struk latihan');
    await allocation.getByRole('button', { name: 'Konfirmasi pokok dan biaya', exact: true }).click();
    await version(winner, 11);
    await amounts(winner, winner === a ? 'Rp980.151' : 'Rp980.141', 'Rp80.250');

    const payday = winner.locator('form').filter({ has: winner.getByRole('button', { name: 'Simpan jadwal gajian', exact: true }) });
    await payday.locator('input[name="day"]').fill('1');
    await payday.getByLabel('Perkiraan gaji (Rp)').fill('800');
    await payday.getByRole('button', { name: 'Simpan jadwal gajian', exact: true }).click();
    await version(winner, 12);
    const reports = winner.getByRole('region', { name: 'Laporan dan anggaran gajian' });
    await reports.locator('dl').getByText('Pokok terbayar', { exact: true }).locator('..').getByText('Rp80', { exact: true }).waitFor();
    await winner.getByText('Riwayat pembayaran', { exact: true }).click();
    await winner.getByText(/Debit Rp100 · Pokok Rp80 · Bunga Rp15 · Admin Rp5/).waitFor();
    await click(winner, 'Simpan rencana anggaran');
    await version(winner, 13);
    await reports.getByText(/Alokasi tersimpan/).waitFor();
    await amounts(winner, winner === a ? 'Rp980.151' : 'Rp980.141', 'Rp80.250');
    const head13 = await download(winner, 'Unduh bukti terpisah');
    const peer = await winner.context().newPage();
    await prepare(peer, true);
    await select(peer, target, head13, true);
    await version(peer, 13);
    await post(peer, 'income', '2');
    await version(peer, 14);
    await version(winner, 13);
    const head13Income = await reports.locator('dl').getByText('Pemasukan', { exact: true }).locator('..').innerText();
    await click(winner, 'Perbarui checkpoint');
    await version(winner, 14);
    await reports.locator('dl').getByText('Pokok terbayar', { exact: true }).waitFor();
    assert.notEqual(await reports.locator('dl').getByText('Pemasukan', { exact: true }).locator('..').innerText(), head13Income);
    await peer.close();

    await winner.getByLabel('Jenis transaksi', { exact: true }).selectOption('transfer');
    await winner.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
    await winner.getByLabel('Rekening tujuan', { exact: true }).selectOption('save');
    await winner.getByLabel('Nominal (Rp)', { exact: true }).fill('100');
    await winner.getByLabel('Nominal diterima (Rp)', { exact: true }).fill('0');
    const submit = winner.getByRole('button', { name: 'Simpan transaksi', exact: true });
    assert(await submit.isDisabled());
    await winner.getByLabel('Debit aktual teramati (Rp)', { exact: true }).fill('77');
    assert(await submit.isDisabled());
    await winner.getByLabel('Saya sudah memeriksa debit aktual dan penerimaan Rp0').check();
    const beforeReviewedTransfer = count('reads');
    await submit.click();
    await version(winner, 15);
    await amounts(winner, winner === a ? 'Rp980.076' : 'Rp980.066', 'Rp80.250');
    await reports.locator('dl').getByText('Pengeluaran belum terklasifikasi', { exact: true }).locator('..').getByText('Rp77').waitFor();
    await reports.getByText('Bandingkan dengan 1 hari sebelumnya', { exact: true }).click();
    const comparison = reports.getByRole('row').filter({ hasText: 'Arus belum terklasifikasi' });
    assert.deepEqual(await comparison.getByRole('cell').allTextContents(), ['Rp0', 'Rp77']);
    assert.equal(count('reads'), beforeReviewedTransfer + 2);

    await winner.getByLabel('Nama kategori baru', { exact: true }).fill('Kebutuhan uji lokal');
    await winner.getByLabel('Ikon kategori', { exact: true }).selectOption('book');
    await winner.getByLabel('Warna kategori', { exact: true }).selectOption('clay');
    await click(winner, 'Buat kategori');
    await version(winner, 16);
    const addedCategory = winner.locator('details').filter({ has: winner.getByText('Kebutuhan uji lokal · Pengeluaran', { exact: true }) });
    await addedCategory.locator('summary').click();
    assert.equal(await addedCategory.getByLabel('Ikon kategori', { exact: true }).inputValue(), 'book');
    assert.equal(await addedCategory.getByLabel('Warna kategori', { exact: true }).inputValue(), 'clay');

    async function moveSavings(date, value, head) {
      await winner.getByLabel('Jenis transaksi', { exact: true }).selectOption('transfer');
      await winner.getByLabel('Rekening asal', { exact: true }).selectOption('save');
      await winner.getByLabel('Rekening tujuan', { exact: true }).selectOption('ops');
      await winner.getByLabel('Tanggal transaksi', { exact: true }).fill(date);
      await winner.getByLabel('Nominal (Rp)', { exact: true }).fill(value);
      await click(winner, 'Simpan transaksi');
      await version(winner, head);
    }
    await moveSavings('2026-11-30', '80000', 17);
    await moveSavings('2026-12-01', '250', 18);
    const savingsAccount = winner.locator('details').filter({ has: winner.locator('summary').filter({ hasText: /^Dana simpanan ·/ }) });
    await savingsAccount.locator('summary').click();
    await savingsAccount.getByRole('button', { name: 'Arsipkan rekening', exact: true }).click();
    await winner.getByText('Rekening memiliki aktivitas hari ini. Coba arsipkan pada hari berikutnya.', { exact: true }).waitFor();
    await version(winner, 18);
    await savingsAccount.getByText('Dana simpanan · Aktif').waitFor();
    await amounts(winner, winner === a ? 'Rp980.076' : 'Rp980.066', 'Rp0');

    const dailyHistory = winner.getByRole('region', { name: 'Riwayat transaksi aktif' });
    const ordinary = dailyHistory.locator(':scope > details').filter({ has: winner.locator('summary').filter({ hasText: /^Pengeluaran · .* · Rp400/ }) });
    await ordinary.locator(':scope > summary').click();
    await ordinary.getByText('Reklasifikasi historis', { exact: true }).click();
    await ordinary.getByLabel('Kategori historis').selectOption({ label: 'Kebutuhan uji lokal' });
    await ordinary.getByLabel('Pemetaan historis').selectOption('wants');
    await ordinary.getByLabel('Alasan reklasifikasi').fill('Bukti pemetaan ulang');
    await click(ordinary, 'Simpan reklasifikasi');
    await version(winner, 19);
    await dailyHistory.getByText(/Rp400 · Kebutuhan uji lokal/).waitFor();
    await dailyHistory.getByText('Jejak reklasifikasi historis', { exact: true }).click();
    await dailyHistory.getByText(/Bukti pemetaan ulang/).waitFor();
    await reports.locator('dl').getByText('Keinginan', { exact: true }).locator('..').getByText('Rp400', { exact: true }).waitFor();
    await amounts(winner, winner === a ? 'Rp980.076' : 'Rp980.066', 'Rp0');

    const loans = winner.getByRole('region', { name: 'Cicilan dasar' });
    const loan = loans.locator(':scope > details').filter({ has: winner.locator('summary').filter({ hasText: /^Cicilan UI · Sisa pokok/ }) });
    await loan.getByText('Koreksi atau batalkan cicilan', { exact: true }).click();
    const amend = loan.locator('form').filter({ has: winner.getByRole('button', { name: 'Simpan koreksi cicilan', exact: true }) });
    await amend.getByLabel('Debit pengganti (Rp)').fill('95');
    await amend.getByLabel('Bunga (Rp)').fill('10');
    await amend.getByLabel('Alasan koreksi cicilan').fill('Perbaiki nilai bunga dari bukti');
    await click(amend, 'Simpan koreksi cicilan');
    await version(winner, 20);
    await loan.getByText(/Debit Rp95 · Pokok Rp80 · Bunga Rp10 · Admin Rp5/).waitFor();
    await amounts(winner, winner === a ? 'Rp980.081' : 'Rp980.071', 'Rp0');
    await loan.getByText('Koreksi atau batalkan cicilan', { exact: true }).click();
    await loan.getByLabel('Alasan pembatalan cicilan').fill('Hapus efek catatan contoh');
    await click(loan, 'Batalkan catatan cicilan');
    await version(winner, 21);
    await loan.getByText(/Dibatalkan · Debit semula Rp95/).waitFor();
    await reports.locator('dl').getByText('Pokok terbayar', { exact: true }).locator('..').getByText('Rp0', { exact: true }).waitFor();
    await amounts(winner, winner === a ? 'Rp980.176' : 'Rp980.166', 'Rp0');

    await loans.getByLabel('Nama utang').fill('Utang historis dummy');
    await loans.getByLabel('Pokok terdaftar (Rp)').fill('500');
    await loans.getByText('Utang dari sebelum saldo awal', { exact: true }).click();
    await loans.getByLabel('Tanggal mulai utang lama').fill('2026-10-10');
    await click(loans, 'Daftarkan utang');
    await version(winner, 22);
    const historicalDebt = loans.locator(':scope > details').filter({ has: winner.locator('summary').filter({ hasText: /^Utang historis dummy/ }) });
    await historicalDebt.locator(':scope > summary').click();
    const evidence = historicalDebt.locator('details').filter({ has: winner.getByText('Masukkan bukti pembayaran lama', { exact: true }) });
    await evidence.locator('summary').click();
    await evidence.getByLabel('Rekening pada bukti lama').selectOption('ops');
    await evidence.getByLabel('Tanggal bayar prabaseline').fill('2026-10-25');
    await evidence.getByLabel('Debit menurut bukti lama (Rp)').fill('100');
    await evidence.getByLabel('Rujukan bukti pembayaran lama').fill('UTANG-FIKTIF-01');
    await evidence.getByLabel('Pokok (Rp)').fill('70');
    await evidence.getByLabel('Bunga (Rp)').fill('20');
    await evidence.getByLabel('Admin (Rp)').fill('10');
    await click(evidence, 'Simpan bukti prabaseline');
    await version(winner, 23);
    await historicalDebt.getByText('Utang historis dummy · Sisa pokok terkonfirmasi Rp430', { exact: true }).waitFor();
    await historicalDebt.getByText('Riwayat pembayaran', { exact: true }).click();
    await historicalDebt.getByText(/Prabaseline · Debit Rp100 · Pokok Rp70 · Biaya Rp30/).waitFor();
    await amounts(winner, winner === a ? 'Rp980.176' : 'Rp980.166', 'Rp0');
    await accessible(winner);
  }
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  console.log('Connected Daily fixture: source confirmation, owner, close/reopen, two pending paths, stale proof, lost checkpoint, tab refresh, two-profile race, archive, Rp0');
} finally {
  await browser.close();
  if (server) await new Promise((done, fail) => server.httpServer.close(error => error ? fail(error) : done()));
}
