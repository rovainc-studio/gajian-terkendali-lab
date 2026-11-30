import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { get } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { startSandboxServer } from './sandbox-static-server.mjs';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');

const sandboxMode = process.argv.includes('--sandbox');
const sandbox = sandboxMode ? await startSandboxServer() : undefined;
const origin = sandbox?.origin ?? process.env.GT_NATIVE_ORIGIN ?? 'http://127.0.0.1:5173';
const offOrigin = process.env.GT_DEFAULT_ORIGIN ?? 'http://127.0.0.1:5174';
const prodOrigin = process.env.GT_PROD_ORIGIN ?? 'http://127.0.0.1:5175';
const route = sandboxMode ? '/' : '/native-preview.html';
const directory = process.env.GT_SCREENSHOTS ?? (sandboxMode ? undefined : 'docs/native-preview-evidence');
const viewports = [[320, 640], [390, 844], [768, 1024], [1440, 1000]];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });
const dialog = page => page.getByRole('dialog');
const entry = page => button(page, 'Catat');
const theme = page => button(page, 'Tema gelap');
const initialHeading = 'Siapkan saldo awal';
const warning = 'Jangan masukkan data keuangan asli atau informasi pribadi.';

async function verifySandboxNotice(scope, page = false) {
  if (!sandbox) return;
  const notice = scope.locator('.sandbox-notice');
  const box = await notice.boundingBox();
  assert.ok(box && (!page || box.y >= 0), 'sandbox warning remains visible');
  assert.match(await notice.innerText(), /Sandbox online · data sintetis/);
  assert.equal(await notice.getByText(warning, { exact: true }).count(), 1);
}

async function monitor(context) {
  const requests = [];
  const sockets = [];
  const failures = [];
  const setCookies = [];
  const unexpectedRequests = [];
  const headersSeen = new Set();
  await context.route('**/*', request => {
    const url = new URL(request.request().url());
    requests.push(url.href);
    const source = request.request();
    if (sandbox && (!['GET', 'HEAD'].includes(source.method()) || source.postData() !== null ||
      url.search || !sandbox.paths.has(url.pathname))) unexpectedRequests.push(url.href);
    return url.origin === origin ? request.continue() : request.abort('blockedbyclient');
  });
  context.on('response', response => {
    if (sandbox && Object.entries(sandbox.headers).some(([key, value]) => response.headers()[key] !== value)) {
      failures.push('Header mismatch: ' + response.url());
    }
    headersSeen.add(new URL(response.url()).pathname);
    if (response.headers()['set-cookie']) setCookies.push(response.url());
    if (response.status() >= 400) failures.push(response.url() + ' ' + response.status());
  });
  context.on('page', page => {
    page.on('pageerror', error => failures.push(error.message));
    page.on('websocket', socket => sockets.push(socket.url()));
    page.on('console', message => {
      if (message.type() === 'error') failures.push(message.text());
    });
  });
  await context.addInitScript(expectedOrigin => {
    if (location.origin !== expectedOrigin) return;
    const accesses = [];
    document.addEventListener('securitypolicyviolation', event => accesses.push('CSP ' + event.violatedDirective));
    const worker = navigator.serviceWorker;
    const beacon = navigator.sendBeacon.bind(navigator);
    Object.defineProperties(navigator, {
      serviceWorker: { get() { accesses.push('serviceWorker'); return worker; } },
      sendBeacon: { value(...args) { accesses.push('sendBeacon'); return beacon(...args); } },
    });
    const local = window.localStorage;
    const session = window.sessionStorage;
    const themeKey = 'gt-lab-theme';
    const rowsKey = 'gt-lab-m2-demo-v1';
    local.setItem(themeKey, 'dark');
    session.setItem(rowsKey, 'sentinel-m2');
    const originalGet = Storage.prototype.getItem;
    for (const key of ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore']) {
      const value = window[key];
      Object.defineProperty(window, key, { get() { accesses.push(key); return value; } });
    }
    for (const key of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
      const method = Storage.prototype[key];
      Storage.prototype[key] = function (...args) {
        accesses.push('Storage.' + key);
        return method.apply(this, args);
      };
    }
    const cookies = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    Object.defineProperty(document, 'cookie', {
      get() { accesses.push('cookie read'); return cookies.get.call(document); },
      set(value) { accesses.push('cookie write'); cookies.set.call(document, value); },
    });
    Object.defineProperty(window, '__previewEvidence', { value: () => ({
      accesses,
      theme: originalGet.call(local, themeKey),
      rows: originalGet.call(session, rowsKey),
      storageCounts: [local.length, session.length],
      cookies: cookies.get.call(document),
    }) });
  }, origin);

  return async page => {
    assert.deepEqual(await page.evaluate(() => window.__previewEvidence()), {
      accesses: [], theme: 'dark', rows: 'sentinel-m2', storageCounts: [1, 1], cookies: '',
    });
    assert.deepEqual(await context.cookies(), []);
    assert.deepEqual(setCookies, []);
    assert.deepEqual(unexpectedRequests, []);
    if (sandbox) {
      assert.ok(headersSeen.has('/assets/google-sans-flex.woff2'));
      assert.ok(headersSeen.has('/assets/solar.svg'));
      assert.ok(await page.evaluate(async () => {
        await document.fonts.ready;
        return document.fonts.check('16px "Google Sans Flex"');
      }));
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(sockets, []);
    assert.deepEqual(requests.filter(url => new URL(url).origin !== origin), []);
    assert.deepEqual(requests.filter(url => /\/src\/(?:App\.|main\.|google\/|finance\/|m2\/(?:demo|Dashboard|QuickEntry|Shell)\b)/.test(url)), []);
  };
}

async function geometry(page) {
  const problems = await page.evaluate(() => {
    const root = document.documentElement;
    const drawer = document.querySelector('dialog[open]');
    const scope = drawer ?? document.querySelector('main');
    const overflow = (node) => node.scrollWidth > node.clientWidth + 1;
    return {
      pageOverflow: overflow(root),
      drawerOverflow: drawer ? overflow(drawer) : false,
      controls: [...scope.querySelectorAll('input[type="date"], button, .metric-value, dd')]
        .filter(node => node.clientWidth && overflow(node)).map(node => node.textContent || node.outerHTML),
    };
  });
  assert.deepEqual(problems, { pageOverflow: false, drawerOverflow: false, controls: [] });
}

async function axe(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)]), []);
}

async function expectMoney(page, values) {
  for (const [id, value] of Object.entries(values)) {
    assert.equal(await page.getByTestId(id).textContent(), value, id);
  }
}

async function post(page, kind, amount, options = {}) {
  await entry(page).click();
  const sheet = dialog(page);
  await verifySandboxNotice(sheet);
  assert.equal(await sheet.getByLabel('Nominal (Rp)').evaluate(node => node === document.activeElement), true);
  await sheet.getByRole('radio', { name: kind, exact: true }).check();
  await sheet.getByLabel('Nominal (Rp)').fill(amount);
  if (kind === 'Transfer') {
    await sheet.getByLabel('Rekening tujuan').selectOption({ label: 'Tabungan' });
    const fee = sheet.getByLabel('Biaya aktual (opsional)');
    await fee.fill(options.fee ?? '');
    if (options.fee === '2000') assert.equal(await fee.inputValue(), '2.000');
  }
  if (options.date) await sheet.getByLabel('Tanggal transaksi').fill(options.date);
  await geometry(page);
  if (options.double) {
    await button(sheet, 'Simpan transaksi').evaluate(node => { node.click(); node.click(); });
  } else await button(sheet, 'Simpan transaksi').click();
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await entry(page).evaluate(node => node === document.activeElement), true);
}

const accountRow = (page, name) => page.locator('.native-account')
  .filter({ has: page.getByRole('heading', { name, exact: true, level: 3 }) });

async function manageAccounts(page, startDate, checkValidation) {
  const sheet = dialog(page);
  const add = button(page, 'Tambah rekening');
  for (const [name, type] of [['Kantong kerja', 'operational'], ['Dana baru', 'savings']]) {
    await add.click();
    await verifySandboxNotice(sheet);
    assert.equal(await sheet.getByLabel('Nama rekening').evaluate(node => node === document.activeElement), true);
    if (checkValidation && name === 'Kantong kerja') {
      await button(sheet, 'Buka rekening').click();
      assert.equal(await sheet.getByText('Isi nama rekening.', { exact: true }).count(), 1);
      await sheet.getByLabel('Nama rekening').fill(' tabungan ');
      await button(sheet, 'Buka rekening').click();
      assert.equal(await sheet.getByText('Nama rekening sudah dipakai.', { exact: true }).count(), 1);
    }
    await sheet.getByLabel('Nama rekening').fill(name);
    await sheet.getByLabel('Jenis rekening').selectOption(type);
    await geometry(page);
    if (checkValidation) {
      await sheet.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
      await axe(page);
    }
    await button(sheet, 'Buka rekening').click();
    await sheet.waitFor({ state: 'hidden' });
    assert.equal(await add.evaluate(node => node === document.activeElement), true);
    assert.equal(await accountRow(page, name).locator('strong').textContent(), 'Rp0');
  }
  assert.equal(await page.getByText('4 aktif', { exact: true }).count(), 1);
  await expectMoney(page, { 'cash-total': 'Rp135.000', expenses: 'Rp32.000' });

  await entry(page).click();
  const date = sheet.getByLabel('Tanggal transaksi');
  const today = await date.getAttribute('max');
  await date.fill(startDate);
  await sheet.getByRole('radio', { name: 'Transfer' }).check();
  const source = sheet.getByLabel('Rekening asal');
  const destination = sheet.getByLabel('Rekening tujuan');
  assert.equal(await source.locator('option').count(), 3);
  assert.equal(await destination.getByRole('option', { name: 'Dana baru', exact: true }).count(), 0);
  await date.fill(today);
  assert.equal(await source.getByRole('option', { name: 'Kantong kerja', exact: true }).count(), 1);
  const option = destination.getByRole('option', { name: 'Dana baru', exact: true });
  const id = await option.getAttribute('value');
  await source.selectOption({ label: 'Operasional' });
  await destination.selectOption(id);
  await sheet.getByLabel('Nominal (Rp)').fill('10000');
  await sheet.getByLabel('Biaya aktual (opsional)').fill('1000');
  await button(sheet, 'Simpan transaksi').click();
  await sheet.waitFor({ state: 'hidden' });
  const expected = { 'cash-total': 'Rp134.000', operational: 'Rp64.000', savings: 'Rp70.000',
    income: 'Rp50.000', expenses: 'Rp33.000', adjustments: '−Rp3.000', reconciliation: 'Rp0' };
  await expectMoney(page, expected);
  assert.equal(await accountRow(page, 'Dana baru').locator('strong').textContent(), 'Rp10.000');

  await button(page, 'Kelola rekening Dana baru').click();
  await verifySandboxNotice(sheet);
  await sheet.getByLabel('Nama rekening').fill('Dana cadangan');
  await button(sheet, 'Simpan nama').click();
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Operasional → Dana cadangan', { exact: true }).count(), 1);
  await button(page, 'Kelola rekening Dana cadangan').click();
  await button(sheet, 'Sembunyikan rekening').click();
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await accountRow(page, 'Dana cadangan').isVisible(), false);
  assert.equal(await page.getByText('4 aktif', { exact: true }).count(), 1);
  await expectMoney(page, expected);

  await entry(page).click();
  await sheet.getByRole('radio', { name: 'Transfer' }).check();
  assert.equal(await sheet.getByLabel('Rekening tujuan')
    .getByRole('option', { name: 'Dana cadangan (disembunyikan)', exact: true }).getAttribute('value'), id);
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });

  await page.getByText('Rekening disembunyikan (1)', { exact: true }).click();
  assert.equal(await accountRow(page, 'Dana cadangan').locator('strong').textContent(), 'Rp10.000');
  await button(page, 'Kelola rekening Dana cadangan').click();
  await button(sheet, 'Tampilkan kembali').click();
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await accountRow(page, 'Dana cadangan').isVisible(), true);
  assert.equal(await page.getByText('Rekening disembunyikan (1)', { exact: true }).count(), 0);
  await expectMoney(page, expected);
  await geometry(page);
}

async function enterAt(input, start, end = start) {
  await input.evaluate((node, [from, to]) => {
    node.focus();
    node.setSelectionRange(from, to);
  }, [start, end]);
}

async function paste(input, text) {
  await input.evaluate((node, content) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', content);
    node.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, text);
}

async function exerciseCurrency(page) {
  const input = page.getByLabel('Operasional · saldo awal (Rp)');
  await input.pressSequentially('1000000');
  assert.equal(await input.inputValue(), '1.000.000');
  await enterAt(input, 2);
  await page.keyboard.insertText('5');
  assert.equal(await input.inputValue(), '15.000.000');
  assert.deepEqual(await input.evaluate(node => [node.selectionStart, node.selectionEnd]), [2, 2]);
  await enterAt(input, 3);
  await input.press('Backspace');
  assert.equal(await input.inputValue(), '1.000.000');
  await enterAt(input, 1);
  await input.press('Delete');
  assert.equal(await input.inputValue(), '100.000');

  await enterAt(input, 0, 7);
  await paste(input, '−Rp 1.000.000.001');
  assert.equal(await input.inputValue(), '-1.000.000.001');
  await enterAt(input, 11, 14);
  await page.keyboard.insertText('123');
  assert.equal(await input.inputValue(), '-1.000.000.123');
  await enterAt(input, 0, 14);
  await paste(input, '1.000,50');
  assert.equal(await input.inputValue(), '1.000,50');
  await button(page, 'Konfirmasi saldo awal').click();
  assert.match(await page.getByRole('alert').innerText(), /rupiah bulat/);

  await input.fill('1000');
  await input.evaluate(node => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(node, '1.0200');
    node.setSelectionRange(4, 4);
    node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: null }));
  });
  assert.equal(await input.inputValue(), '10.200');
  assert.equal(await input.evaluate(node => node.selectionStart), 4);
  await input.fill('');
  assert.equal(await input.inputValue(), '');
}

async function exerciseHistory(page) {
  const sheet = dialog(page);
  await page.getByRole('link', { name: 'Riwayat', exact: true }).click();
  await heading(page, 'Riwayat transaksi').waitFor();
  await page.getByText('Kelola kategori', { exact: true }).click();
  await button(page, 'Tambah kategori').click();
  await verifySandboxNotice(sheet);
  await sheet.getByLabel('Nama kategori').fill('Makan');
  await button(sheet, 'Simpan kategori').click();
  assert.match(await sheet.getByLabel('Nama kategori').getAttribute('aria-invalid'), /true/);
  await sheet.getByLabel('Nama kategori').fill('Perlengkapan uji');
  await sheet.getByLabel('Ikon kategori').selectOption('book');
  await sheet.getByLabel('Warna kategori').selectOption('lilac');
  await sheet.getByLabel('Kelompok anggaran').selectOption('needs');
  await button(sheet, 'Simpan kategori').click();
  await sheet.waitFor({ state: 'hidden' });

  await entry(page).click();
  await sheet.getByRole('radio', { name: 'Pengeluaran' }).check();
  const amount = sheet.getByLabel('Nominal (Rp)');
  await amount.pressSequentially('1000000000');
  assert.equal(await amount.inputValue(), '1.000.000.000');
  const picker = sheet.getByLabel('Kategori transaksi');
  const categoryId = await picker.getByRole('option', { name: 'Perlengkapan uji', exact: true }).getAttribute('value');
  await picker.selectOption(categoryId);
  await sheet.getByLabel('Catatan transaksi (opsional)').fill('  Bukti sintetis langka  ');
  const today = await sheet.getByLabel('Tanggal transaksi').getAttribute('max');
  await button(sheet, 'Simpan transaksi').click();
  await sheet.waitFor({ state: 'hidden' });
  const result = page.locator('.native-activity li').filter({ hasText: 'Bukti sintetis langka' });
  assert.match(await result.innerText(), /Perlengkapan uji.*−Rp1[.]000[.]000[.]000/s);
  assert.equal(await result.locator('.category-lilac use').count(), 1);

  const manage = name => button(page, 'Kelola kategori ' + name + ' Pengeluaran');
  await manage('Perlengkapan uji').click();
  await sheet.getByLabel('Nama kategori').fill('Nama berikutnya');
  await button(sheet, 'Simpan kategori').click();
  await sheet.waitFor({ state: 'hidden' });
  await manage('Nama berikutnya').click();
  await button(sheet, 'Arsipkan kategori').click();
  await sheet.waitFor({ state: 'hidden' });

  const query = page.getByLabel('Cari transaksi');
  await query.fill('BUKTI SINTETIS');
  await page.getByLabel('Jenis transaksi').selectOption('expense');
  await page.getByLabel('Rekening', { exact: true }).selectOption({ label: 'Operasional' });
  await page.getByLabel('Kategori', { exact: true }).selectOption(categoryId);
  await page.getByLabel('Dari tanggal').fill(today);
  await page.getByLabel('Sampai tanggal').fill(today);
  assert.equal(await page.locator('.native-activity li').count(), 1);
  assert.match(await result.innerText(), /Perlengkapan uji.*Diarsipkan/s);
  await page.getByLabel('Sampai tanggal').fill('2026-01-02');
  assert.equal(await page.getByLabel('Sampai tanggal').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('.native-activity li').count(), 0);
  await button(page, 'Reset filter').click();
  assert.equal(await page.locator('.native-activity li').count(), 5);
  await page.getByLabel('Kategori', { exact: true }).selectOption('expense-admin');
  assert.equal(await page.locator('.native-activity li').count(), 2);
  await geometry(page);
  await axe(page);

  await entry(page).click();
  assert.equal(await picker.getByRole('option', { name: 'Nama berikutnya' }).count(), 0);
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'Ringkasan', exact: true }).click();
  await heading(page, 'Ringkasan').waitFor();
  await expectMoney(page, {
    'cash-total': '−Rp999.866.000', income: 'Rp50.000',
    expenses: 'Rp1.000.033.000', adjustments: '−Rp3.000', reconciliation: 'Rp0',
  });
}

async function exerciseK05(page) {
  const sheet = dialog(page);
  await page.getByRole('link', { name: 'Riwayat', exact: true }).click();
  await heading(page, 'Riwayat transaksi').waitFor();
  const original = page.locator('.native-activity li').filter({ hasText: 'Operasional → Dana cadangan' })
    .filter({ hasText: 'Rp10.000' });
  await button(original, 'Koreksi').click();
  await verifySandboxNotice(sheet);
  const amount = sheet.getByLabel('Nominal (Rp)');
  const fee = sheet.getByLabel('Biaya aktual (opsional)');
  assert.equal(await amount.inputValue(), '10.000');
  assert.equal(await fee.inputValue(), '1.000');
  await amount.fill('12000');
  await fee.fill('1500');
  await button(sheet, 'Simpan koreksi').click();
  assert.match(await sheet.getByRole('alert').innerText(), /Isi alasan/);
  await sheet.getByLabel('Alasan koreksi').fill('Biaya contoh dikoreksi');
  await button(sheet, 'Simpan koreksi').click();
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await button(original, 'Koreksi').count(), 0);
  await original.getByText('Jejak perubahan', { exact: true }).click();
  assert.match(await original.innerText(), /Diganti oleh.*Biaya contoh dikoreksi/);
  const replacement = page.locator('.native-activity li').filter({ hasText: 'Pengganti' })
    .filter({ hasText: 'Operasional → Dana cadangan' });
  assert.match(await replacement.innerText(), /Rp12[.]000.*Rp1[.]500/s);

  const expense = page.locator('.native-activity li').filter({ hasText: 'Bukti sintetis langka' });
  await button(expense, 'Batalkan').click();
  await verifySandboxNotice(sheet);
  await sheet.getByLabel('Alasan pembatalan').fill('Duplikat uji');
  await button(sheet, 'Konfirmasi pembatalan').evaluate(node => { node.click(); node.click(); });
  await sheet.waitFor({ state: 'hidden' });
  await page.getByLabel('Status transaksi').selectOption('cancelled');
  assert.equal(await page.locator('.native-activity li').count(), 1);
  await expense.getByText('Jejak perubahan', { exact: true }).click();
  assert.match(await expense.innerText(), /Duplikat uji/);
  assert.equal(await button(expense, 'Batalkan').count(), 0);
  await page.getByRole('link', { name: 'Ringkasan', exact: true }).click();
  await heading(page, 'Ringkasan').waitFor();
  await expectMoney(page, { 'cash-total': 'Rp133.500', income: 'Rp50.000', expenses: 'Rp33.500', reconciliation: 'Rp0' });
  if (!sandbox) {
    await button(page, 'Simpan contoh').click();
    await page.getByText(/Simpanan contoh terverifikasi/).waitFor();
  }
}

async function adjust(page, value, reason) {
  await button(page, 'Sesuaikan saldo Operasional').click();
  const sheet = dialog(page);
  await verifySandboxNotice(sheet);
  assert.equal(await sheet.getByLabel('Saldo teramati (Rp)').inputValue(), '');
  const observed = sheet.getByLabel('Saldo teramati (Rp)');
  await observed.fill(value);
  assert.equal(await observed.inputValue(), value.replace(/\B(?=(?:\d{3})+(?!\d))/g, '.'));
  await sheet.getByLabel('Alasan penyesuaian').fill(reason);
  await button(sheet, 'Tinjau perubahan').click();
  assert.equal(await sheet.getByRole('heading', { name: 'Periksa perubahan' })
    .evaluate(node => node === document.activeElement), true);
  await geometry(page);
  return sheet;
}

async function exerciseViewport(width, height, dark) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'id-ID', hasTouch: width <= 768 });
  const isolation = await monitor(context);
  const page = await context.newPage();
  const response = await page.goto(origin + route);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['cache-control'], 'no-store');
  await heading(page, initialHeading).waitFor();
  if (sandbox) await verifySandboxNotice(page, true);
  else assert.equal(await page.getByText('Pratinjau lokal · data sintetis').count(), 1);
  assert.equal(await page.getByTestId('cash-total').count(), 0);
  assert.equal(await theme(page).getAttribute('aria-pressed'), 'false');
  if (width <= 768) await theme(page).tap();
  else await theme(page).click();
  assert.equal(await theme(page).getAttribute('aria-pressed'), 'true');
  if (!dark) await theme(page).press('Space');
  assert.equal(await theme(page).getAttribute('aria-pressed'), String(dark));
  await geometry(page);

  if (width === 390) await axe(page);
  if (width === 390) await exerciseCurrency(page);
  await button(page, 'Konfirmasi saldo awal').click();
  assert.equal(await page.getByRole('alert').count(), 1);
  await page.getByLabel('Nama rekening').fill('Tabungan');
  await button(page, 'Tambah rekening').click();
  const startDate = '2026-01-02';
  await page.getByLabel('Tanggal saldo awal').fill(startDate);
  await page.getByLabel('Operasional · saldo awal (Rp)').fill(width === 390 ? '99000' : '100000');
  await page.getByLabel('Tabungan · saldo awal (Rp)').fill('20000');
  await button(page, 'Konfirmasi saldo awal').click();
  await heading(page, 'Ringkasan').waitFor();
  if (sandbox) {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await verifySandboxNotice(page, true);
    await page.evaluate(() => scrollTo(0, 0));
  }
  await expectMoney(page, { 'cash-total': width === 390 ? 'Rp119.000' : 'Rp120.000' });

  if (width === 390) {
    const opening = await adjust(page, '101000', 'Contoh revisi saldo awal');
    assert.match(await opening.innerText(), /Perubahan saldo awal/);
    assert.equal(await opening.getByLabel('Tanggal saldo').getAttribute('readonly'), '');
    assert.match(await opening.innerText(), /Total saldo awal.*Rp119\.000\s*→\s*Rp121\.000/s);
    await page.keyboard.press('Escape');
    assert.equal(await button(page, 'Sesuaikan saldo Operasional').evaluate(node => node === document.activeElement), true);
    await expectMoney(page, { 'cash-total': 'Rp119.000' });
    const openingReview = await adjust(page, '100000', 'Contoh revisi saldo awal');
    await button(openingReview, 'Simpan perubahan').click();
    await openingReview.waitFor({ state: 'hidden' });
    await expectMoney(page, { 'cash-total': 'Rp120.000' });
    assert.match(await page.locator('.audit-receipt summary').textContent(), /Perubahan saldo awal/);
  }

  await post(page, 'Pemasukan', '50000', { double: true });
  await post(page, 'Pengeluaran', '30000');
  await post(page, 'Transfer', '40000', { fee: '2000' });
  await expectMoney(page, {
    'cash-total': 'Rp138.000', operational: 'Rp78.000', savings: 'Rp60.000',
    income: 'Rp50.000', expenses: 'Rp32.000', reconciliation: 'Rp0',
  });

  await entry(page).focus();
  await page.keyboard.press('Enter');
  const sheet = dialog(page);
  const dateField = sheet.getByLabel('Tanggal transaksi');
  await dateField.fill('2026-01-01');
  await sheet.getByLabel('Nominal (Rp)').fill('1000');
  await button(sheet, 'Simpan transaksi').click();
  assert.match(await sheet.getByRole('alert').innerText(), /setelah tanggal saldo awal/);
  assert.equal(await sheet.getByLabel('Nominal (Rp)').inputValue(), '1.000');
  if (width === 320) {
    await page.setViewportSize({ width: 320, height: 340 });
    await dateField.focus();
    await dateField.evaluate(node => node.scrollIntoView({ block: 'center' }));
    const fieldRect = await dateField.boundingBox();
    assert.ok(fieldRect.y >= 0 && fieldRect.y + fieldRect.height <= 340);
    assert.equal(await dateField.evaluate(node => node === document.activeElement), true);
    await dateField.evaluate(node => node.showPicker());
    await page.keyboard.press('Escape');
    await geometry(page);
    await page.setViewportSize({ width, height });
  }
  if (await sheet.isVisible()) await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await entry(page).evaluate(node => node === document.activeElement), true);
  await entry(page).click();
  assert.equal(await sheet.getByLabel('Nominal (Rp)').inputValue(), '1.000');
  await button(sheet, 'Tutup dan simpan draf').click();
  await expectMoney(page, { 'cash-total': 'Rp138.000' });

  const matches = await adjust(page, '78000', 'Saldo contoh sudah cocok');
  assert.match(await matches.innerText(), /Saldo sudah cocok/);
  assert.equal(await button(matches, 'Simpan perubahan').count(), 0);
  await button(matches, 'Batal').click();

  const review = await adjust(page, '75000', 'Selisih kas contoh');
  assert.match(await review.innerText(), /Rp78\.000[\s\S]*Rp75\.000[\s\S]*−Rp3\.000[\s\S]*Rp138\.000\s*→\s*Rp135\.000/);
  if (width === 390 && dark) {
    if (directory) await page.screenshot({ path: resolve(directory, 'mobile-adjustment-dark.png') });
    await axe(page);
  }
  await button(review, 'Simpan perubahan').evaluate(node => { node.click(); node.click(); });
  await review.waitFor({ state: 'hidden' });
  assert.equal(await button(page, 'Sesuaikan saldo Operasional').evaluate(node => node === document.activeElement), true);
  await expectMoney(page, { 'cash-total': 'Rp135.000', operational: 'Rp75.000', savings: 'Rp60.000',
    income: 'Rp50.000', expenses: 'Rp32.000', adjustments: '−Rp3.000', reconciliation: 'Rp0' });
  const runningReceipt = page.locator('.audit-receipt').filter({ hasText: 'Penyesuaian saldo berjalan' });
  await runningReceipt.locator('summary').click();
  assert.match(await runningReceipt.innerText(), /Selisih kas contoh[\s\S]+aktor-sintetis[\s\S]+UTC/);
  assert.equal(await runningReceipt.count(), 1);
  await runningReceipt.locator('summary').click();
  await geometry(page);
  if (width === 1440 || width === 390) {
    await axe(page);
    await page.evaluate(() => scrollTo(0, 0));
    const name = (width === 390 ? 'mobile' : 'desktop') + (dark ? '-dark' : '-light');
    if (directory) await page.screenshot({ path: resolve(directory, name + '.png'), fullPage: true });
  }

  await manageAccounts(page, startDate, width === 390);
  if (width === 390) {
    await exerciseHistory(page);
    await exerciseK05(page);
  }
  else {
    await page.getByRole('link', { name: 'Riwayat', exact: true }).click();
    await heading(page, 'Riwayat transaksi').waitFor();
    assert.equal(await page.locator('.native-activity li').count(), 4);
    await geometry(page);
    await page.getByRole('link', { name: 'Ringkasan', exact: true }).click();
    await heading(page, 'Ringkasan').waitFor();
  }
  await isolation(page);
  const newTab = await context.newPage();
  await newTab.goto(origin + route);
  await heading(newTab, initialHeading).waitFor();
  assert.equal(await theme(newTab).getAttribute('aria-pressed'), 'false');
  await isolation(newTab);
  await newTab.close();
  await button(page, 'Reset').click();
  await page.keyboard.press('Escape');
  await expectMoney(page, { 'cash-total': width === 390 ? 'Rp133.500' : 'Rp134.000' });
  await button(page, 'Reset').click();
  await button(dialog(page), 'Reset pratinjau').click();
  await heading(page, initialHeading).waitFor();
  assert.equal(await page.getByLabel('Operasional · saldo awal (Rp)').inputValue(), '');
  assert.equal(await page.getByLabel('Tabungan · saldo awal (Rp)').count(), 0);
  assert.equal(await theme(page).getAttribute('aria-pressed'), 'false');
  await isolation(page);
  if (width === 390 && !sandbox) {
    await button(page, 'Buka simpanan contoh').click();
    await heading(page, 'Ringkasan').waitFor();
    await expectMoney(page, { 'cash-total': 'Rp133.500', expenses: 'Rp33.500', reconciliation: 'Rp0' });
    await page.getByRole('link', { name: 'Riwayat', exact: true }).click();
    await heading(page, 'Riwayat transaksi').waitFor();
    await page.getByLabel('Status transaksi').selectOption('cancelled');
    assert.equal(await page.getByText('Bukti sintetis langka', { exact: true }).count(), 1);
    await button(page, 'Reset').click();
    await button(dialog(page), 'Reset pratinjau').click();
    await heading(page, initialHeading).waitFor();
  }
  await page.getByLabel('Operasional · saldo awal (Rp)').fill('-1000000001');
  assert.equal(await page.getByLabel('Operasional · saldo awal (Rp)').inputValue(), '-1.000.000.001');
  await button(page, 'Konfirmasi saldo awal').click();
  await expectMoney(page, { 'cash-total': '−Rp1.000.000.001' });
  await button(page, 'Tambah rekening').click();
  assert.equal(await button(dialog(page), 'Buka rekening').isDisabled(), true);
  assert.match(await dialog(page).innerText(), /bisa dibuka mulai \d{4}-\d{2}-\d{2}.*setelah tanggal saldo awal/);
  await page.keyboard.press('Escape');
  await page.reload();
  await heading(page, initialHeading).waitFor();
  assert.equal(await page.getByLabel('Operasional · saldo awal (Rp)').inputValue(), '');
  await isolation(page);
  await context.close();
  console.log(dark ? 'Gelap' : 'Terang', width + '×' + height,
    '· setup, transaksi, penyesuaian, kelola rekening, transfer, fokus, reset, isolasi lulus',
    width === 390 ? '· input rupiah, kategori, histori, filter dan K05 lulus' : '· tata letak riwayat lulus');
}

try {
  if (directory) await mkdir(directory, { recursive: true });
  if (sandbox) {
    for (const path of ['/tidak-ada', '/src/native-preview/main.tsx', '/native-preview.html', '/_headers']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 404);
      assert.match(await response.text(), /Halaman tidak ditemukan/);
    }
    const probe = await browser.newPage();
    await probe.goto(origin);
    const blocked = await probe.evaluate(async () => {
      const violation = new Promise(resolve => document.addEventListener('securitypolicyviolation',
        event => resolve(event.effectiveDirective), { once: true }));
      const outcome = await fetch('/licenses/OFL.txt').then(() => 'allowed', () => 'blocked');
      return [outcome, outcome === 'blocked' ? await violation : null];
    });
    assert.deepEqual(blocked, ['blocked', 'connect-src']);
    await probe.close();
    console.log('Chromium', browser.version(), '· dist-sandbox · header persis sesuai kontrak · 404 statis · fetch diblokir CSP');
  } else {
    const off = await fetch(offOrigin + route);
    const nonLoopback = await new Promise((resolveStatus, reject) => {
      get(origin + route, { headers: { Host: '192.0.2.8' } }, response => {
        response.resume();
        resolveStatus(response.statusCode);
      }).on('error', reject);
    });
    const production = await fetch(prodOrigin + route);
    assert.equal(off.status, 404);
    assert.equal(nonLoopback, 404);
    const productionHtml = await production.text();
    assert.equal(productionHtml, await (await fetch(prodOrigin)).text());
    assert.doesNotMatch(productionHtml, /native-preview|Native Finance Preview/);
    const unbuilt = await browser.newPage();
    await unbuilt.goto(offOrigin + '/sandbox/index.html');
    await unbuilt.getByText(warning, { exact: true }).waitFor();
    assert.equal(await heading(unbuilt, initialHeading).count(), 0);
    await unbuilt.close();
    console.log('Chromium', browser.version(), '· opt-in mati/host non-loopback → 404 · sandbox dev tidak bootstrap · URL produksi → shell M2');
  }

  for (const dark of [false, true]) {
    for (const [width, height] of viewports) await exerciseViewport(width, height, dark);
  }

  const page = await browser.newPage();
  await page.goto(origin + route);
  await heading(page, initialHeading).waitFor();
  assert.equal(await page.locator('.theme-moon').evaluate(node => getComputedStyle(node).transitionDuration), '0.25s, 0.18s');
  await theme(page).click();
  assert.ok(await page.locator('.theme-moon').evaluate(node => node.getAnimations().length));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await theme(page).press('Enter');
  assert.equal(await theme(page).getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('.theme-moon').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
  console.log('Tema · sentuh, klik, Space/Enter, animasi aktif dan reduced motion lulus');
  await page.close();
} finally {
  await browser.close();
  sandbox?.server.close();
}
