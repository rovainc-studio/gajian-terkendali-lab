import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'vite';

const require = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium, webkit, devices } = require('playwright-core');
const mobileWebKit = process.env.GT2_TEST_WEBKIT === '1';
const origin = process.env.GT2_CUSTOMER_ORIGIN ?? 'https://gt2-commercial-fixture.pages.dev';
const bundle = resolve('dist-layout4-hosted-commercial');
const browser = mobileWebKit ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
const loadingText = 'Menyiapkan dashboard Anda...';
const loginName = /Lanjutkan dengan Google|Hubungkan ulang Google|Pilih akun Google/;

const brandQc = mobileWebKit ? undefined : process.env.GT2_BRAND_QC_DIR;
if (brandQc) await mkdir(brandQc, { recursive: true });

async function assertBrand(page, selector) {
  const badge = page.locator(selector).filter({ visible: true });
  await badge.waitFor();
  const image = await badge.evaluate(node => getComputedStyle(node, '::before').backgroundImage);
  assert.match(image, /^url\("data:image\/png;base64,/);
}

async function captureBrand(page, state, restoreTheme) {
  if (!brandQc) return;
  const original = page.viewportSize();
  for (const [device, viewport] of [['desktop', { width: 1440, height: 940 }], ['mobile', { width: 390, height: 844 }]]) {
    await page.setViewportSize(viewport);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      const selector = state === 'login' ? '.gt-auth-brand .gt-brand-symbol'
        : device === 'mobile' ? '.product-header .gt-brand-symbol' : '.product-rail-brand .gt-brand-symbol';
      await assertBrand(page, selector);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: resolve(brandQc, state + '-' + device + '-' + colorScheme + '.png'), animations: 'disabled' });
    }
  }
  await page.setViewportSize(original);
  await page.emulateMedia({ colorScheme: restoreTheme });
}

function gate() {
  const { promise, resolve: release } = Promise.withResolvers();
  const { promise: arrived, resolve: markArrived } = Promise.withResolvers();
  return { async reached() {
    const deadline = AbortSignal.timeout(15_000);
    await Promise.race([arrived, new Promise((_, reject) =>
      deadline.addEventListener('abort', () => reject(new Error('Expected browser request did not arrive')), { once: true }))]);
  }, release, async wait() { markArrived(); await promise; } };
}

async function fixture(options, api) {
  const context = await browser.newContext({
    ...(mobileWebKit ? devices['iPhone 13'] : {}), ...options, serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/auth/')) return api(route, url);
    const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    return route.fulfill({ path: resolve(bundle, filename) });
  });
  return { page, context, pageErrors };
}

async function assertLoading(page, reducedMotion, message = loadingText) {
  const status = page.getByRole('status').filter({ hasText: message });
  await status.waitFor();
  assert.equal(await page.getByRole('button', { name: loginName }).count(), 0);
  assert.equal(await page.getByRole('img', { name: 'Gajian Terkendali' }).count(), 1);
  await assertBrand(page, '.gt-auth-brand .gt-brand-symbol');
  const layout = await page.locator('.gt-hosted-loading-content').evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return {
      centered: Math.abs(bounds.left + bounds.width / 2 - innerWidth / 2) <= 2 &&
        Math.abs(bounds.top + bounds.height / 2 - innerHeight / 2) <= 2,
      fits: document.documentElement.scrollWidth <= innerWidth,
    };
  });
  assert.deepEqual(layout, { centered: true, fits: true });
  const spinner = page.locator('.gt-hosted-spinner');
  assert.equal(await spinner.evaluate(node => getComputedStyle(node).animationName), reducedMotion ? 'none' : 'gt-hosted-spin');
}

try {
  const anonymous = gate();
  const { page: mobile, context: mobileContext, pageErrors: mobileErrors } = await fixture(
    { viewport: { width: 320, height: 640 }, colorScheme: 'light', reducedMotion: 'no-preference' },
    async route => {
      assert.equal(new URL(route.request().url()).pathname, '/auth/state');
      await anonymous.wait();
      return route.fulfill({ json: { authenticated: false } });
    },
  );
  // Hold script download to cover the server HTML before React loads as well.
  const script = gate();
  await mobile.route('**/assets/index-*.js', async route => { await script.wait(); await route.fallback(); });
  await mobile.goto(origin, { waitUntil: 'commit' });
  try {
    await script.reached();
    await assertLoading(mobile, false);
    script.release();
    await anonymous.reached();
    await assertLoading(mobile, false, 'Memeriksa sesi…');
  } finally {
    script.release();
    anonymous.release();
  }
  await mobile.getByRole('button', { name: loginName }).waitFor();
  await assertBrand(mobile, '.gt-auth-brand .gt-brand-symbol');
  assert.equal(await mobile.title(), 'Gajian Terkendali 2.0');
  const icons = await mobile.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll(items =>
    items.map(icon => ({ path: new URL(icon.href).pathname, sizes: icon.sizes.value })));
  assert.deepEqual(icons, [{ path: '/favicon.ico', sizes: '16x16 32x32' },
    { path: '/apple-touch-icon.png', sizes: '180x180' }]);
  const [favicon, apple] = await Promise.all(icons.map(({ path }) => readFile(resolve(bundle, path.slice(1)))));
  assert.deepEqual(Array.from(favicon.subarray(0, 10)), [0, 0, 1, 0, 2, 0, 16, 16, 0, 0]);
  assert.deepEqual(Array.from(favicon.subarray(22, 24)), [32, 32]);
  assert.deepEqual(Array.from(apple.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
  await captureBrand(mobile, 'login', 'light');
  assert.equal(await mobile.getByText(loadingText).count(), 0);
  assert.deepEqual(mobileErrors, []);
  await mobileContext.close();

  let stateCalls = 0;
  const { page: retry, context: retryContext, pageErrors: retryErrors } = await fixture({}, route => {
    stateCalls++;
    return route.fulfill(stateCalls === 1 ? { status: 503, json: {} } : { json: { authenticated: false } });
  });
  await retry.goto(origin);
  await retry.getByRole('button', { name: 'Coba lagi' }).waitFor();
  assert.equal(await retry.getByRole('button', { name: loginName }).count(), 0);
  await retry.getByRole('button', { name: 'Coba lagi' }).click();
  await retry.getByRole('button', { name: loginName }).waitFor();
  assert.deepEqual(retryErrors, []);
  await retryContext.close();

  const { SheetsProvider, OWNER } = await vite.ssrLoadModule('/layout4-daily-rest/provider-fixture.ts');
  const { hash } = await vite.ssrLoadModule('/engineering/layout4/wire.ts');
  const { RestProofWorkbook } = await vite.ssrLoadModule('/engineering/layout4/sheets-proof/workbook.ts');
  const { GOOGLE_PROXY, GOOGLE_TARGET_HEADER } = await vite.ssrLoadModule('/engineering/hosted-auth/google-transport.ts');
  const { opening } = await vite.ssrLoadModule('/tests/layout4/fixtures.ts');
  const owner = hash('gt2-hosted-alpha:' + new SheetsProvider().principal);
  const run = [owner.slice(0, 8), owner.slice(8, 12), owner.slice(12, 16), owner.slice(16, 20), owner.slice(20, 32)].join('-');
  const provider = new SheetsProvider('hosted-alpha', run);
  await RestProofWorkbook.create(run, opening, provider.send, OWNER, undefined, undefined, 'hosted-alpha');
  const discovery = gate(), initialRead = gate(), batch = gate(), readback = gate();
  let writes = 0;
  let abortNextRead = false;
  let holdInitialRead = false;
  let wrongAccount = false;
  const wrongAccountPaths = [];
  let expiresAt = Date.now() + 900_000;
  let batchHold = batch;
  let loseAck = false;
  const { page: desktop, context: desktopContext, pageErrors: desktopErrors } = await fixture(
    { ...(!mobileWebKit ? { viewport: { width: 1280, height: 900 } } : {}), colorScheme: 'dark', reducedMotion: 'reduce' },
    async (route, url) => {
      if (url.pathname === '/auth/state') {
        return route.fulfill({ json: { authenticated: true, csrf: 'a'.repeat(43), owner, expiresAt } });
      }
      const request = route.request();
      assert.equal(url.pathname, GOOGLE_PROXY);
      assert.equal(url.search, '');
      const header = await request.headerValue(GOOGLE_TARGET_HEADER);
      assert.ok(header);
      const target = decodeURIComponent(header);
      assert.match(target, /^\/(?:drive\/v3|v4\/spreadsheets)\//);
      const path = target.split('?')[0];
      if (wrongAccount) {
        wrongAccountPaths.push(path);
        assert.equal(path, '/drive/v3/about');
        return route.fulfill({ json: { user: { permissionId: 'fixture-other-owner', emailAddress: 'other@example.invalid' } } });
      }
      if (path === '/drive/v3/files') await discovery.wait();
      const channel = path.startsWith('/drive/') ? 'drive' : path.endsWith(':batchUpdate') ? 'writes' : 'reads';
      if (channel === 'writes') { writes++; await batchHold.wait(); }
      if (channel === 'reads' && abortNextRead) { abortNextRead = false; return route.abort(); }
      if (channel === 'reads' && holdInitialRead) {
        holdInitialRead = false;
        await initialRead.wait();
      }
      if (channel === 'reads' && writes) await readback.wait();
      const host = channel === 'drive' ? 'www.googleapis.com' : 'sheets.googleapis.com';
      assert.equal(request.method(), channel === 'writes' || path.endsWith(':getByDataFilter') ? 'POST' : 'GET');
      const json = await provider.send({ channel, url: 'https://' + host + target,
        body: request.postData() ?? undefined });
      // Commit the second batch in the fixture but lose the acknowledgement.
      if (channel === 'writes' && loseAck) { loseAck = false; return route.abort(); }
      return route.fulfill({ json });
    },
  );
  await desktop.goto(origin);
  try {
    await discovery.reached();
    await assertLoading(desktop, true, 'Menghubungkan penyimpanan…');
  } finally {
    discovery.release();
  }
  await desktop.locator('.gt-hosted-dashboard').waitFor();
  await captureBrand(desktop, 'dashboard', 'dark');
  assert.equal(await desktop.getByRole('button', { name: loginName }).count(), 0);
  assert.equal(await desktop.getByText(loadingText).count(), 0);
  if (!mobileWebKit) await desktop.setViewportSize({ width: 390, height: 844 });
  desktop.setDefaultTimeout(12000);
  await desktop.locator('.product-nav [data-view="entry"]').click();
  const form = desktop.locator('form.product-entry:visible');
  const amount = form.locator('input[name="amount"]');
  await amount.fill('50000');
  const save = form.locator('button[type="submit"]');
  const status = desktop.locator('.product-status [role="status"]');
  abortNextRead = true;
  await save.click();
  await desktop.locator('.product-status').getByText(/Simpan gagal/).waitFor().catch(async error => {
    console.log('Save before durability:', await desktop.locator('.product-status').innerText(),
      await amount.inputValue(), { writes, abortNextRead, desktopErrors });
    throw error;
  });
  assert.equal(await amount.inputValue(), '50.000');
  assert.equal(writes, 0);
  holdInitialRead = true;
  await form.evaluate(element => { element.requestSubmit(); element.requestSubmit(); });
  try {
    await initialRead.reached();
    assert.equal(await amount.inputValue(), '50.000');
    assert(await amount.isDisabled());
    assert.equal(writes, 0);
    await status.filter({ hasText: 'Tidak perlu menekan Simpan lagi' }).waitFor();
    initialRead.release();
    await batch.reached();
    await status.getByText('Memverifikasi transaksi sebelumnya…').waitFor();
    assert.equal(await amount.inputValue(), '');
    assert.equal(writes, 1);
    const category = form.locator('input[value="expense-shopping"]');
    const account = form.getByLabel('Rekening asal');
    const date = form.getByLabel('Tanggal transaksi');
    const note = form.getByLabel('Catatan (opsional)');
    await amount.fill('10000');
    await category.check();
    const accountId = await account.locator('option').last().getAttribute('value');
    await account.selectOption(accountId);
    const dateValue = await date.getAttribute('min');
    await date.fill(dateValue);
    await note.fill('Draf sintetis kedua');
    const assertDraft = async () => {
      assert.equal(await amount.inputValue(), '10.000');
      assert(await category.isChecked());
      assert.equal(await account.inputValue(), accountId);
      assert.equal(await date.inputValue(), dateValue);
      assert.equal(await note.inputValue(), 'Draf sintetis kedua');
    };
    await form.evaluate(element => element.requestSubmit());
    await assertDraft();
    batch.release();
    await readback.reached();
    assert.doesNotMatch(await status.innerText(), /Tersimpan/);
    assert(await save.isDisabled());
    const viewport = await desktop.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
    assert(viewport.content <= viewport.width, JSON.stringify(viewport));
    readback.release();
    await status.filter({ hasText: /^Tersimpan$/ }).waitFor();
    await assertDraft();
    assert(await save.isEnabled());
  } finally {
    initialRead.release();
    batch.release();
    readback.release();
  }
  await status.filter({ hasText: /^Tersimpan$/ }).waitFor();
  assert.equal(writes, 1);
  assert.equal(await amount.inputValue(), '10.000');
  assert.equal(await desktop.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const timings = await desktop.evaluate(() => performance.getEntriesByType('measure')
    .filter(entry => entry.name.startsWith('gt2.')).map(({ name, duration }) => [name, duration]));
  for (const name of ['open.session', 'open.discovery', 'open.journal', 'open.history', 'open.total',
    'request.list', 'request.writes', 'save.feedback', 'save.initial-read', 'save.atomic', 'save.readback',
    'save.accept', 'save.total']) assert(timings.some(([key]) => key === 'gt2.' + name), name);
  console.log('Fixture submit to DOM (ms)', timings.find(([key]) => key === 'gt2.save.feedback')[1]);
  batchHold = gate();
  loseAck = true;
  await save.click();
  await batchHold.reached();
  await amount.fill('7000');
  const thirdNote = form.getByLabel('Catatan (opsional)');
  await thirdNote.fill('Draf ketiga tetap ada');
  batchHold.release();
  await status.filter({ hasText: 'Simpan tertunda' }).waitFor();
  assert(await save.isDisabled());
  assert.equal(await amount.inputValue(), '7.000');
  assert.equal(await desktop.evaluate(() => performance.getEntriesByName('gt2.save.total').length), 1);
  assert.equal(await desktop.evaluate(() => performance.getEntriesByName('gt2.save.interrupted').length), 2);
  await desktop.getByRole('button', { name: 'Periksa ulang simpan' }).click();
  await status.filter({ hasText: /^Tersimpan$/ }).waitFor({ timeout: 25000 });
  assert.equal(writes, 2);
  assert.equal(await amount.inputValue(), '7.000');
  assert.equal(await thirdNote.inputValue(), 'Draf ketiga tetap ada');
  assert(await save.isEnabled());

  // Lose the third response after commit, then refresh with a durable pending record.
  batchHold = gate();
  loseAck = true;
  await save.click();
  await batchHold.reached();
  await amount.fill('9000');
  batchHold.release();
  await status.filter({ hasText: 'Simpan tertunda' }).waitFor();
  await desktop.reload();
  await desktop.locator('.gt-hosted-dashboard').waitFor();
  assert.equal(writes, 3);
  await desktop.locator('.product-nav [data-view="entry"]').click();
  assert.equal(await amount.inputValue(), '');
  assert(await amount.isEnabled());

  // Expiry can tear down the form without duplicating the durable transaction.
  expiresAt = Date.now() + 9000;
  await desktop.reload();
  await desktop.locator('.gt-hosted-dashboard').waitFor();
  await desktop.locator('.product-nav [data-view="entry"]').click();
  batchHold = gate();
  await amount.fill('6000');
  await save.click();
  await batchHold.reached();
  await amount.fill('8000');
  assert(await save.isDisabled());
  await desktop.getByText('Sesi GT2 berakhir. Hubungkan ulang Google.').waitFor();
  batchHold.release();
  assert.equal(await form.count(), 0);
  assert.equal(writes, 4);
  await desktop.waitForFunction(() => !document.querySelector('.gt-hosted-dashboard'));
  expiresAt = Date.now() + 900_000;
  // Re-open with a different provider identity while the original pending is still durable.
  wrongAccount = true;
  await desktop.reload();
  await desktop.getByText('Pilih akun Google yang sebelumnya terhubung di tab ini.').waitFor();
  assert.equal(writes, 4);
  assert.deepEqual(wrongAccountPaths, ['/drive/v3/about']);
  assert.equal(await form.count(), 0);
  wrongAccount = false;
  await desktop.reload();
  await desktop.locator('.gt-hosted-dashboard').waitFor();
  assert.equal(writes, 4);
  assert.deepEqual(desktopErrors, []);
  await desktopContext.close();
  console.log('Commercial loading browser smoke passed');
} finally {
  await browser.close();
  await vite.close();
}
