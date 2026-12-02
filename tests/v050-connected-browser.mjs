import assert from 'node:assert/strict';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { get } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { googleFixture, testToken } from './support/v050-google.mjs';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const { AxeBuilder } = tools('@axe-core/playwright');
const localOrigin = 'http://localhost:5173';
const localRoute = '/v050-connected.html';
const hosted = process.argv.includes('--https');
const origin = hosted ? 'https://gt2-native-alpha.pages.dev' : localOrigin;
const route = hosted ? '/' : localRoute;
const output = process.env.GT_SCREENSHOTS;
const built = hosted || process.argv.includes('--build');
const deployed = resolve(process.env.GT_V050_PUBLIC_DIR ?? 'dist-v050-https');
const localBuild = resolve('dist-v050-connected');
if (output) await mkdir(output, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const allowed = new Set(['https://www.googleapis.com', 'https://sheets.googleapis.com']);
const gis = "window.google = {accounts:{oauth2:{initTokenClient(options) {" +
  "if (options.scope !== 'https://www.googleapis.com/auth/drive.file' || options.include_granted_scopes) throw Error('unexpected scope');" +
  "return {requestAccessToken() {options.callback({scope:options.scope,expires_in:3600,access_token:" + JSON.stringify(testToken) + "});}};}}}};";
const headers = {};
for (const line of (await readFile(hosted ? resolve(deployed, '_headers') : 'alpha/_headers', 'utf8')).split('\n').slice(1)) {
  if (line.trim()) {
    const i = line.indexOf(':');
    headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
}
const localFiles = built ? new Set((await readdir(localBuild, { recursive: true })).filter(name => name.includes('.') && !name.startsWith('.'))) : new Set();
const deployedFiles = hosted ? new Set((await readdir(deployed, { recursive: true })).filter(name => name.includes('.') && !name.startsWith('.'))) : new Set();
const allowedHosted = path => deployedFiles.has(path) && (path.startsWith('assets/') || path.startsWith('licenses/') || path === '404.html');
const contentTypes = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain' };

async function serve(intercept, name, root, status = 200) {
  return intercept.fulfill({ path: resolve(root, name), status, contentType: contentTypes[name.split('.').at(-1)], headers });
}

const getButton = (container, name) => container.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const see = locator => locator.waitFor({ state: 'visible' });
const app = (page, heading) => see(page.getByRole('heading', { name: heading, exact: true, level: 1 }));
async function shot(page, name) {
  if (!output) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled' });
}
const cash = (page, amount) => page.waitForFunction(expected => document.querySelector('[data-testid="v050-cash"]')?.textContent === expected, amount);

async function a11y(page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(axe.violations.map(item => item.id), []);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0);
}

async function wrapped(viewport, mock) {
  const context = await browser.newContext({ viewport, locale: 'id-ID', reducedMotion: 'reduce', acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => errors.push(socket.url()));
  await context.route('**/*', async intercept => {
    const request = intercept.request();
    const url = new URL(request.url());
    if (hosted && url.origin === origin) {
      if (url.pathname === '/') return serve(intercept, 'index.html', deployed);
      const name = url.pathname.slice(1);
      if (allowedHosted(name)) return serve(intercept, name, deployed);
      return serve(intercept, '404.html', deployed, 404);
    }
    if (url.origin === localOrigin) {
      if (!built) return intercept.continue();
      const name = url.pathname.slice(1);
      if (!localFiles.has(name) || name !== localRoute.slice(1) && !name.startsWith('assets/')) {
        return intercept.fulfill({ status: 404 });
      }
      return serve(intercept, name, localBuild);
    }
    if (url.href === 'https://accounts.google.com/gsi/client') return intercept.fulfill({ contentType: 'text/javascript', body: gis });
    if (!allowed.has(url.origin)) {
      errors.push('unexpected origin ' + url.origin);
      return intercept.abort();
    }
    try {
      const result = await mock.handle(url.href, request.method(), (await request.allHeaders()).authorization, request.postDataJSON());
      return intercept.fulfill(result);
    } catch (error) {
      if (!error.message.startsWith('Injected timeout')) errors.push(error.message);
      return intercept.abort('timedout');
    }
  });
  const response = await page.goto(origin + route);
  assert.match(response.headers()['content-security-policy'], /drive|www\.googleapis\.com/);
  assert.equal(response.headers()['cross-origin-opener-policy'], 'same-origin-allow-popups');
  return { page, context, async finish() { assert.deepEqual(errors, []); await context.close(); } };
}

async function login(page) {
  await app(page, 'Pengaturan');
  await getButton(page, 'Hubungkan akun uji Google').click();
  await see(getButton(page, 'Buat spreadsheet dummy baru'));
}

async function settings(page) {
  const mobile = page.viewportSize().width <= 750;
  const nav = page.getByRole('navigation', { name: mobile ? 'Navigasi seluler' : 'Navigasi utama' });
  await nav.getByRole('link', { name: mobile ? 'Lainnya' : 'Pengaturan' }).click();
  await app(page, 'Pengaturan');
}

async function checkOriginGate() {
  const context = await browser.newContext();
  const attempted = [];
  const errors = [];
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('Origin tidak sah membaca checkpoint'); } });
  });
  await context.route('**/*', intercept => {
    const url = new URL(intercept.request().url());
    if ([origin, 'http://gt2-native-alpha.pages.dev', 'https://gt2-native-alpha.pages.dev:444',
      'https://preview.gt2-native-alpha.pages.dev', 'https://other.pages.dev'].includes(url.origin)) {
      const name = url.pathname.slice(1);
      return serve(intercept, name.startsWith('assets/') && allowedHosted(name) ? name : 'index.html', deployed);
    }
    attempted.push(url.href);
    return intercept.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  for (const rejected of ['http://gt2-native-alpha.pages.dev/', 'https://gt2-native-alpha.pages.dev:444/',
    'https://preview.gt2-native-alpha.pages.dev/', 'https://other.pages.dev/', origin + '/v050-connected.html', origin + '/index.html']) {
    await page.goto(rejected);
    await see(page.getByText('Connected v0.5.0 tidak tersedia pada alamat ini.', { exact: true }));
  }
  assert.deepEqual(attempted, []);
  assert.deepEqual(errors, []);
  await context.close();
}

async function checkHostedHeaders(page) {
  const result = await page.evaluate(async () => {
    const violations = [];
    const listen = event => violations.push(event.effectiveDirective);
    document.addEventListener('securitypolicyviolation', listen);
    const script = document.createElement('script');
    script.textContent = 'window.syntheticInlineExecuted=true';
    document.head.append(script);
    await fetch('https://example.invalid/should-not-escape').catch(() => undefined);
    await new Promise(resolve => setTimeout(resolve, 100));
    document.removeEventListener('securitypolicyviolation', listen);
    return { ran: window.syntheticInlineExecuted === true, violations };
  });
  assert.equal(result.ran, false);
  assert(result.violations.includes('script-src-elem'));
  assert(result.violations.includes('connect-src'));
  const opened = await page.goto(origin + '/src/private.ts');
  assert.equal(opened.status(), 404);
  assert.equal(opened.headers()['cache-control'], 'no-store');
  await see(page.getByRole('heading', { name: 'Halaman tidak ditemukan' }));
}

async function checkPairing() {
  const mock = googleFixture();
  const run = await wrapped({ width: 1024, height: 900 }, mock);
  const { page } = run;
  await page.goto(localOrigin + localRoute);
  await login(page);
  await getButton(page, 'Buat spreadsheet dummy baru').click();
  await cash(page, 'Rp6.297.500');
  await settings(page);
  await page.getByText('Cadangan dan bukti', { exact: true }).click();
  const download = page.waitForEvent('download');
  await getButton(page, 'Unduh bukti perangkat').click();
  const raw = await readFile(await (await download).path(), 'utf8');
  const proof = JSON.parse(raw);
  await page.goto(origin);
  await login(page);
  assert.equal(await getButton(page, 'Buka dummy tersimpan').count(), 0);
  assert.equal(await page.locator('[data-testid=v050-cash]').count(), 0);
  const writeCount = () => mock.requests.filter(row => row.method === 'POST').length;
  const start = writeCount();
  const upload = async json => page.getByLabel('Pasangkan bukti perangkat tepercaya').setInputFiles({
    name: 'gt2-proof.json', mimeType: 'application/json', buffer: Buffer.from(json),
  });
  await upload(JSON.stringify({ ...proof, digest: '0'.repeat(64) }));
  await see(page.getByRole('alert').getByText(/Rollback|histori/));
  const file = mock.files.get(proof.fileId);
  const marker = file.appProperties.gt2Native;
  file.appProperties.gt2Native = 'GT2_NATIVE_ALPHA_DUMMY';
  await upload(raw);
  await see(page.getByRole('alert').getByText(/Dummy unik/));
  file.appProperties.gt2Native = marker;
  await upload(raw);
  await cash(page, 'Rp6.297.500');
  assert.equal(writeCount(), start);
  await page.reload();
  await login(page);
  await getButton(page, 'Buka dummy tersimpan').click();
  await cash(page, 'Rp6.297.500');
  assert.equal(writeCount(), start);
  assert.equal(mock.files.size, 1);
  await run.finish();
}

try {
  if (hosted) {
    await checkOriginGate();
    const guard = await wrapped({ width: 1024, height: 900 }, googleFixture());
    const seen = new Set();
    guard.page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && url.pathname.startsWith('/assets/')) {
        assert.equal(response.headers()['content-security-policy'], headers['Content-Security-Policy']);
        assert.equal(response.headers()['x-content-type-options'], 'nosniff');
        seen.add(url.pathname.slice(1));
      }
    });
    const loaded = await guard.page.goto(origin);
    for (const [key, value] of Object.entries(headers)) assert.equal(loaded.headers()[key.toLowerCase()], value);
    await login(guard.page);
    await getButton(guard.page, 'Buat spreadsheet dummy baru').click();
    await cash(guard.page, 'Rp6.297.500');
    await guard.page.evaluate(() => document.fonts.ready);
    assert.deepEqual([...seen].sort(), [...deployedFiles].filter(name => name.startsWith('assets/')).sort());
    await checkHostedHeaders(guard.page);
    await guard.finish();
    await checkPairing();
    console.log('HTTPS: origin/alias/path ditolak sebelum OAuth; header, aset, 404, CSP, proof antar-origin dan isolasi layout 2 lulus.');
  }
  if (!built) {
    const foreign = await new Promise(resolveStatus => get(origin + route, { headers: { Host: '192.0.2.1' } }, response => {
      response.resume(); resolveStatus(response.statusCode);
    }));
    assert.equal(foreign, 404);
  }
  const mock = googleFixture();
  const mobile = await wrapped({ width: 390, height: 844 }, mock);
  const { page } = mobile;
  await login(page);
  await a11y(page);
  await shot(page, 'mobile-koneksi');
  await getButton(page, 'Buat spreadsheet dummy baru').click();
  await app(page, 'Ringkasan');
  await cash(page, 'Rp6.297.500');
  await a11y(page);
  await shot(page, 'mobile-ringkasan-terverifikasi');
  mock.faults.before = true;
  await getButton(page, 'Catat transaksi').click();
  await dialog(page).getByRole('radio', { name: 'Transfer' }).check();
  await getButton(dialog(page), 'Rp100.000').click();
  await dialog(page).getByLabel('Rekening tujuan').selectOption({ label: 'Tabungan' });
  await getButton(dialog(page), 'Rp2.500').click();
  await getButton(dialog(page), 'Simpan transaksi').click();
  await see(page.locator('.v-dummy').getByText('Data contoh · Dijeda'));
  await cash(page, 'Rp6.297.500');
  await page.reload();
  await login(page);
  await getButton(page, 'Buka dummy tersimpan').click();
  await app(page, 'Ringkasan');
  await cash(page, 'Rp6.297.500');
  assert.equal(await getButton(page, 'Catat transaksi').isDisabled(), true);
  await settings(page);
  await see(getButton(page, 'Coba ulang simpan'));
  await shot(page, 'mobile-simpan-tertunda');
  await getButton(page, 'Coba ulang simpan').click();
  await see(page.getByText('Terverifikasi di Google Sheets', { exact: true }).last());
  await page.getByRole('navigation', { name: 'Navigasi seluler' }).getByRole('link', { name: 'Ringkasan' }).click();
  await cash(page, 'Rp6.295.000');
  assert.equal(mock.files.size, 1);
  assert.deepEqual(await page.evaluate(async () => {
    const request = indexedDB.open('gt2-connected-v050-proof-v1');
    const db = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = reject; });
    const all = db.transaction('checkpoints').objectStore('checkpoints').getAll();
    const rows = await new Promise((resolve, reject) => { all.onsuccess = () => resolve(all.result); all.onerror = reject; });
    db.close();
    return { local: localStorage.length, session: sessionStorage.length, records: rows.map(row => Object.keys(row)) };
  }), { local: 0, session: 0, records: [['proof']] });
  await mobile.finish();
  console.log('Connected ponsel 390px: autentikasi mock, bootstrap, timeout, reload pending IndexedDB, retry persis dan readback lulus.');

  for (const [name, width, height] of [['tablet', 820, 1180], ['desktop', 1440, 1000]]) {
    const run = await wrapped({ width, height }, mock);
    await login(run.page);
    await getButton(run.page, 'Buat spreadsheet dummy baru').click();
    await app(run.page, 'Ringkasan');
    await getButton(run.page, 'Tema gelap').click();
    await a11y(run.page);
    await shot(run.page, name + '-ringkasan-gelap');
    await settings(run.page);
    await a11y(run.page);
    await shot(run.page, name + '-pengaturan-gelap');
    if (name === 'desktop') {
      await run.page.getByText('Diagnostik Google Sheets', { exact: true }).click();
      await getButton(run.page, 'Jalankan uji dummy Google').click();
      await run.page.getByText('Lima pemeriksaan Google Sheets lulus.', { exact: true }).waitFor({ timeout: 60000 });
      assert.equal(await run.page.locator('.v-test-list li').filter({ hasText: /· Lulus/ }).count(), 5);
      await shot(run.page, 'desktop-diagnostik-mock');
      const calls = mock.requests.length;
      await getButton(run.page, 'Laporan').click();
      await app(run.page, 'Laporan');
      await see(run.page.getByRole('heading', { name: 'Rincian arus kas' }));
      await a11y(run.page);
      assert.equal(await getButton(run.page, 'Unduh CSV contoh').count(), 0);
      await run.page.getByRole('navigation', { name: 'Navigasi utama' }).getByRole('link', { name: 'Rencana' }).click();
      await app(run.page, 'Rencana');
      assert.equal(await run.page.getByRole('heading', { name: 'Simulasi hingga gajian' }).count(), 0);
      assert.equal(mock.requests.length, calls);
      await settings(run.page);
      await run.page.getByText('Cadangan dan bukti', { exact: true }).click();
      const download = run.page.waitForEvent('download');
      await getButton(run.page, 'Unduh cadangan dummy').click();
      const backup = await (await download).path();
      const writes = mock.requests.filter(row => row.origin === 'https://sheets.googleapis.com' && row.method === 'POST').length;
      await run.page.getByLabel('Buka cadangan terverifikasi (baca saja)').setInputFiles(backup);
      await see(run.page.getByText('Cadangan cocok dengan checkpoint dan sekarang dibuka untuk dibaca.'));
      assert.equal(await getButton(run.page, 'Catat').isDisabled(), true);
      await getButton(run.page, 'Tutup tampilan cadangan').click();
      assert.equal(mock.requests.filter(row => row.origin === 'https://sheets.googleapis.com' && row.method === 'POST').length, writes);
    }
    await run.finish();
    console.log('Connected ' + name + ': navigasi, tema, aksesibilitas dan penyimpanan Google tiruan lulus.');
  }
} finally {
  await browser.close();
}
