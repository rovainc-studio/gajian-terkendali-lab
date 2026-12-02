import assert from 'node:assert/strict';
import { get } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const origin = 'http://127.0.0.1:5179';
const entry = origin + '/v050.html';
const output = process.env.GT_SCREENSHOTS;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const visible = locator => locator.waitFor({ state: 'visible' });
const hide = page => dialog(page).waitFor({ state: 'hidden' });

async function state(viewport, reducedMotion = 'reduce') {
  const context = await browser.newContext({ viewport, locale: 'id-ID', reducedMotion, serviceWorkers: 'block' });
  const page = await context.newPage();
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
  page.on('websocket', socket => failures.push(socket.url()));
  page.on('pageerror', error => failures.push(error.message));
  page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
  const response = await page.goto(entry);
  assert.match(response.headers()['content-security-policy'], /connect-src 'none'/);
  await visible(heading(page, 'Ringkasan'));
  await page.evaluate(() => document.fonts.ready);
  return { page, async checked() {
    assert.deepEqual(failures, []);
    assert.deepEqual(await page.evaluate(() => window.storageCalls), []);
    assert.deepEqual(await context.cookies(), []);
    await context.close();
  } };
}

async function route(page, id, label) {
  if (await heading(page, label).isVisible()) return;
  const mobile = page.viewportSize().width <= 750;
  const nav = page.getByRole('navigation', { name: mobile ? 'Navigasi seluler' : 'Navigasi utama' });
  if (mobile && id === 'utang') {
    await nav.getByRole('link', { name: 'Lainnya' }).click();
    await button(page, 'Utang & cicilan').click();
  } else {
    await nav.locator('a[href="#' + id + '"]').click();
  }
  await visible(heading(page, label));
}
async function geometry(page) {
  assert.deepEqual(await page.evaluate(() => {
    const { clientWidth, scrollWidth } = document.documentElement;
    const bounds = [...document.querySelectorAll('main .v-panel, input[type="date"], .v-bottom a')].flatMap(node => {
      if (!node.getClientRects().length) return [];
      const { left, right } = node.getBoundingClientRect();
      return left >= 0 && right <= clientWidth + 1 ? [] : [node.className || node.outerHTML];
    });
    return { overflow: scrollWidth - clientWidth, bounds };
  }), { overflow: 0, bounds: [] });
}
async function axe(page, name) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(result.violations.map(row => ({ id: row.id, targets: row.nodes.map(node => node.target) })), [], name);
}
async function shot(page, name) {
  if (output) await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled' });
}
async function waitText(page, selector, value) {
  await page.waitForFunction(({ selector, value }) => document.querySelector(selector)?.textContent === value, { selector, value });
}
const cash = (page, value) => waitText(page, '[data-testid=v050-cash]', value);

try {
  const rejectedHost = await new Promise((resolveStatus, reject) => {
    get(entry, { headers: { Host: '192.0.2.1' } }, response => {
      response.resume();
      resolveStatus(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(rejectedHost, 404);
  assert.equal((await fetch(origin + '/connected-alpha.html', { headers: { Accept: 'text/html' } })).status, 404);
  const probe = await browser.newPage();
  await probe.goto(entry);
  assert.equal(await probe.evaluate(async () => {
    const blocked = new Promise(resolve => document.addEventListener('securitypolicyviolation',
      event => resolve(event.effectiveDirective), { once: true }));
    return await fetch('/licenses/OFL.txt').then(() => 'allowed', () => blocked);
  }), 'connect-src');
  await probe.close();
  console.log('Lulus gate loopback, CSP connect-src dan pemisahan route Connected');

  for (const [form, width, height] of [['mobile', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 1000]]) {
    const test = await state({ width, height });
    const { page } = test;
    await cash(page, 'Rp6.297.500');
    for (const theme of ['terang', 'gelap']) {
      await route(page, 'ringkasan', 'Ringkasan');
      if (theme === 'gelap') await button(page, 'Tema gelap').click();
      assert.equal(await button(page, 'Tema gelap').getAttribute('aria-pressed'), String(theme === 'gelap'));
      await geometry(page);
      await shot(page, form + '-ringkasan-' + theme);
      await axe(page, form + ' ringkasan ' + theme);
      await button(page, 'Catat transaksi').click();
      await visible(dialog(page));
      await button(dialog(page), 'Rp75.000').click();
      await geometry(page);
      await shot(page, form + '-catat-' + theme);
      if (form === 'mobile') await axe(page, form + ' catat ' + theme);
      await page.keyboard.press('Escape');
      await hide(page);
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Catat transaksi');
      await route(page, 'riwayat', 'Riwayat');
      await geometry(page);
      await shot(page, form + '-riwayat-' + theme);
      await button(page, 'Filter').click();
      await geometry(page);
      const firstDate = await dialog(page).getByLabel('Dari tanggal').boundingBox();
      const lastDate = await dialog(page).getByLabel('Sampai tanggal').boundingBox();
      if (firstDate.y === lastDate.y) assert(firstDate.x + firstDate.width <= lastDate.x, 'date inputs overlap');
      await shot(page, form + '-filter-' + theme);
      await page.keyboard.press('Escape');
      await hide(page);
      await route(page, 'rencana', 'Rencana');
      await geometry(page);
      await shot(page, form + '-rencana-' + theme);
      await axe(page, form + ' rencana ' + theme);
      await button(page, 'Ubah rencana').click();
      await dialog(page).getByLabel('Pembagian').selectOption('manual');
      await dialog(page).getByLabel('Pilihan Keinginan').selectOption('3600000');
      await dialog(page).getByLabel('Pilihan Tabungan').selectOption('3600000');
      await visible(dialog(page).getByText('Defisit rencana', { exact: true }));
      assert.equal(await button(dialog(page), 'Konfirmasi rencana').isDisabled(), true);
      await dialog(page).getByLabel('Saya memahami defisit rencana ini').focus();
      await shot(page, form + '-defisit-' + theme);
      if (form === 'mobile') await axe(page, form + ' defisit ' + theme);
      await page.keyboard.press('Escape');
      await hide(page);
      await route(page, 'utang', 'Utang & cicilan');
      await geometry(page);
      await shot(page, form + '-utang-' + theme);
      await axe(page, form + ' utang ' + theme);
      await button(page, 'Catat pembayaran').click();
      await geometry(page);
      await shot(page, form + '-cicilan-' + theme);
      await page.keyboard.press('Escape');
      await hide(page);
      await route(page, 'pengaturan', 'Pengaturan');
      await shot(page, form + '-pengaturan-' + theme);
    }
    await test.checked();
    console.log('Lulus ' + form + ': ' + width + '×' + height + ', dua tema, screenshot dan aksesibilitas utama');
  }

  const test = await state({ width: 390, height: 844 }, 'no-preference');
  const { page } = test;
  await button(page, 'Catat transaksi').click();
  await dialog(page).getByRole('radio', { name: 'Pemasukan' }).check();
  await button(dialog(page), 'Rp12.345.678.901').click();
  assert.equal(await dialog(page).getByLabel('Nominal (Rp)', { exact: true }).inputValue(), '12.345.678.901');
  await button(dialog(page), 'Simpan transaksi').click();
  await hide(page);
  await cash(page, 'Rp12.351.976.401');
  await route(page, 'riwayat', 'Riwayat');
  await page.getByRole('searchbox').fill('12.345.678.901');
  await button(page, 'Koreksi').click();
  await button(dialog(page), 'Rp250.000').click();
  await button(dialog(page), 'Simpan koreksi').click();
  await hide(page);
  await visible(page.getByText('Diganti', { exact: true }));
  await page.getByRole('searchbox').fill('Catatan transaksi sintetis');
  await button(page, 'Batalkan').click();
  await button(dialog(page), 'Konfirmasi pembatalan').click();
  await hide(page);
  await visible(page.getByText('Dibatalkan', { exact: true }));
  await page.getByRole('searchbox').clear();
  await button(page, 'Filter').click();
  await dialog(page).getByLabel('Jenis').selectOption('transfer');
  await dialog(page).getByLabel('Dari tanggal').fill('2026-01-01');
  await dialog(page).getByLabel('Sampai tanggal').fill('2026-01-02');
  await button(dialog(page), 'Terapkan filter').click();
  await visible(page.getByText('1 transaksi', { exact: false }));
  await button(page, 'Hapus filter').click();
  await button(page, 'Kelola kategori').click();
  await visible(page.getByRole('heading', { name: 'Kategori', exact: true }));
  const food = page.locator('.v-simple-list > li').filter({ has: page.getByText('Makan', { exact: true }) });
  await button(food, 'Petakan').click();
  await dialog(page).getByLabel('Masuk ke kelompok').selectOption('wants');
  await button(dialog(page), 'Simpan pemetaan').click();
  await hide(page);
  await visible(food.getByText('Keinginan', { exact: true }));
  await route(page, 'ringkasan', 'Ringkasan');
  await cash(page, 'Rp6.297.500');
  await button(page, 'Catat transaksi').click();
  await dialog(page).getByRole('radio', { name: 'Transfer' }).check();
  await button(dialog(page), 'Rp100.000').click();
  await dialog(page).getByLabel('Rekening tujuan').selectOption({ label: 'Tabungan' });
  await button(dialog(page), 'Rp2.500').click();
  await button(dialog(page), 'Simpan transaksi').click();
  await hide(page);
  await cash(page, 'Rp6.295.000');
  console.log('Lulus mutasi Native: miliar, koreksi, batal, filter, pemetaan, transfer + biaya');

  await route(page, 'rencana', 'Rencana');
  await button(page, 'Atur siklus').click();
  await dialog(page).getByLabel('Hari gajian').selectOption('31');
  await button(dialog(page), 'Simpan pengaturan').click();
  await hide(page);
  await visible(page.getByText('Hari 31 berlaku mulai 25 Januari 2026'));
  await button(page, 'Ubah rencana').click();
  await dialog(page).getByLabel('Sertakan pemasukan tambahan').check();
  await dialog(page).getByLabel('Pembagian').selectOption('70/20/10');
  await button(dialog(page), 'Konfirmasi rencana').click();
  await hide(page);
  await visible(page.getByText(/Gaji tercatat · Rp6.650.000 · 70\/20\/10/));
  await button(page, 'Ubah rencana').click();
  await dialog(page).getByLabel('Pembagian').selectOption('manual');
  await dialog(page).getByLabel('Pilihan Tabungan').selectOption('3600000');
  assert.equal(await button(dialog(page), 'Konfirmasi rencana').isDisabled(), true);
  await dialog(page).getByLabel('Saya memahami defisit rencana ini').check();
  await dialog(page).getByLabel('Sertakan pemasukan tambahan').uncheck();
  assert.equal(await button(dialog(page), 'Konfirmasi rencana').isDisabled(), true);
  await dialog(page).getByLabel('Saya memahami defisit rencana ini').check();
  await button(dialog(page), 'Konfirmasi rencana').click();
  await hide(page);
  await visible(page.getByText('Defisit rencana', { exact: true }));
  await page.getByLabel('Periode').selectOption('2025-11-25');
  await visible(page.getByText('Belum ada rencana tersimpan untuk siklus ini.'));
  console.log('Lulus K06: hari 31, siklus lama, basis tambahan dan alokasi tanpa mutasi kas');

  await route(page, 'utang', 'Utang & cicilan');
  await button(page, 'Daftarkan utang').click();
  await button(dialog(page), 'Simpan catatan').click();
  await hide(page);
  await visible(page.getByRole('heading', { name: 'Kamera contoh' }));
  await route(page, 'ringkasan', 'Ringkasan');
  await cash(page, 'Rp6.295.000');
  await route(page, 'utang', 'Utang & cicilan');
  await page.getByRole('button', { name: /Kamera contoh/ }).click();
  await button(page, 'Catat pencairan').click();
  await button(dialog(page), 'Simpan catatan').click();
  await hide(page);
  await button(page, 'Catat pembayaran').click();
  await dialog(page).getByLabel('Pembagian belum diketahui').check();
  await button(dialog(page), 'Simpan catatan').click();
  await hide(page);
  await visible(page.getByText('Belum terkonfirmasi', { exact: true }));
  const schedule = page.locator('.v-panel').filter({ has: page.getByRole('heading', { name: 'Jadwal cicilan' }) });
  await visible(schedule.getByText('Menunggu pembagian', { exact: true }));
  await schedule.scrollIntoViewIfNeeded();
  await shot(page, 'mobile-cicilan-belum-terkonfirmasi');
  await button(page, 'Tinjau pembagian').click();
  await button(dialog(page), 'Konfirmasi pembagian').click();
  await hide(page);
  await visible(page.getByText('Terpenuhi', { exact: true }));
  await button(page, 'Koreksi pembagian').click();
  await dialog(page).getByLabel('Bukti pembagian contoh').selectOption('3');
  await button(dialog(page), 'Konfirmasi pembagian').click();
  await hide(page);
  await visible(page.getByText('Jejak pembagian'));
  await visible(schedule.getByText('Sebagian', { exact: true }));
  await button(page, 'Atur tautan jadwal').click();
  await dialog(page).getByLabel('Jadwal terkait').selectOption('');
  await button(dialog(page), 'Simpan catatan').click();
  await hide(page);
  assert.equal(await schedule.getByText('Sebagian', { exact: true }).count(), 0);
  await route(page, 'ringkasan', 'Ringkasan');
  await cash(page, 'Rp7.750.000');
  await route(page, 'pengaturan', 'Pengaturan');
  await visible(page.getByText('Rp0', { exact: true }));
  await button(page, 'Uji buka ulang').click();
  await visible(page.getByText('Buka ulang mock berhasil. Versi dan rekonsiliasi terverifikasi.'));
  await button(page, 'Reset data contoh').click();
  await button(dialog(page), 'Reset').click();
  await hide(page);
  await route(page, 'ringkasan', 'Ringkasan');
  await cash(page, 'Rp6.297.500');
  await test.checked();
  console.log('Lulus K07 & pemulihan: registrasi, pencairan, debit, alokasi, koreksi, Rp0, replay, reset; tanpa storage/jaringan eksternal');
  // Use a separate profile for the storage proof. The default app never touches IndexedDB.
  const proofContext = await browser.newContext();
  const proofPage = await proofContext.newPage();
  await proofPage.goto(entry);
  async function checkpointRun(retry = false) {
    return proofPage.evaluate(async retry => {
      const { indexedProofStore } = await import('/src/native-preview/alpha/connected/idb.ts');
      const { seed } = await import('/src/native-preview/alpha/connected/fixture.ts');
      const { newReviewWorkbook, ReviewIncremental } = await import('/src/v050/incremental-mock.ts');
      const binding = { fileId: 'review-browser-cas', datasetId: 'review-cas' };
      // Recreate the unchanged remote mock after an injected timeout before commit.
      const { target, witness } = await newReviewWorkbook(binding, seed);
      const client = new ReviewIncremental(target, indexedProofStore(binding));
      const intent = { id: 'cas-cycle', actorId: 'aktor-sintetis', recordedAt: '2026-01-02T02:00:00.000Z',
        reason: 'Uji checkpoint', action: { kind: 'cycle', day: 31, estimate: null } };
      if (retry) {
        if ((await client.open()).status !== 'unresolved-before-commit') throw Error('Pending tidak bertahan setelah reload');
        if ((await client.commit(intent, witness)).status !== 'verified') throw Error('Retry persis gagal');
        if ((await indexedProofStore(binding).read()).pending) throw Error('Pending tidak dibersihkan oleh readback');
      } else {
        await client.pair(witness);
        const writes = await Promise.allSettled([
          client.commit(intent, witness, 'before'),
          new ReviewIncremental(target, indexedProofStore(binding)).commit(intent, witness, 'before'),
        ]);
        if (writes.filter(result => result.reason?.message.includes('Checkpoint berubah')).length !== 1) {
          throw Error('CAS IndexedDB tidak memilih satu penulis');
        }
      }
    }, retry);
  }
  await checkpointRun();
  await proofPage.reload();
  await checkpointRun(true);
  await proofContext.close();
  console.log('Lulus checkpoint mock: CAS IndexedDB, pending setelah reload profil uji, retry persis, readback');
} finally {
  await browser.close();
}
