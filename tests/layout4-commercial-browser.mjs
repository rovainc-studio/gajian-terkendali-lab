import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer as httpsServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'))('playwright-core');
const bundle = resolve('dist-layout4-hosted-commercial');
const vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false } });
const temp = await mkdtemp(join(tmpdir(), 'gt2-customer-browser-'));
let browser, server;

commercialFixture: try {
  const { customerFixture, fixtureEmail, fixtureOrigin: origin, fixtureOwner, fixtureAccess, fixtureRefresh } =
    await vite.ssrLoadModule('/tests/layout4/customer-auth-fixture.ts');
  const { FILE, SheetsProvider } = await vite.ssrLoadModule('/layout4-daily-rest/provider-fixture.ts');
  const owner = createHash('sha256').update('gt2-hosted-alpha:' + fixtureOwner).digest('hex');
  const run = [owner.slice(0, 8), owner.slice(8, 12), owner.slice(12, 16), owner.slice(16, 20), owner.slice(20, 32)].join('-');
  const provider = new SheetsProvider('hosted-alpha', run);
  provider.email = fixtureEmail;
  // The bundled mail parser expects the Worker global when imported into the Node fixture.
  globalThis.self ??= globalThis;
  const worker = await import(pathToFileURL(join(bundle, '_worker.js')));
  assert.equal((await worker.default.fetch(new Request(origin + '/auth/health'), {})).status, 404);
  const fixture = await customerFixture(async (url, init) => {
    const path = new URL(url).pathname;
    const channel = path.startsWith('/drive/') ? 'drive' : path.endsWith(':batchUpdate') ? 'writes' : 'reads';
    return Response.json(await provider.send({ url, channel, body: init?.body }));
  }, worker.customerAuth);
  const workerCalls = { total: 0 };
  const failures = [];
  const assetHeaders = Object.fromEntries((await readFile(join(bundle, '_headers'), 'utf8')).trimEnd()
    .split(/\r?\n/).slice(1).map(line => line.trim().split(/: (.*)/).slice(0, 2)));
  const key = join(temp, 'key.pem'), cert = join(temp, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout', key, '-out', cert,
    '-subj', '/CN=' + new URL(origin).hostname], { stdio: 'ignore' });
  server = httpsServer({ key: await readFile(key), cert: await readFile(cert) }, async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, origin);
      if (url.origin === origin && url.pathname.startsWith('/auth/')) {
        workerCalls.total++;
        const response = await fixture.handle(new Request(url, { method: incoming.method, headers: incoming.headers,
          ...(incoming.method === 'POST' && { body: Readable.toWeb(incoming), duplex: 'half' }) }));
        const headers = Object.fromEntries(response.headers);
        delete headers['set-cookie'];
        if (response.headers.has('set-cookie')) headers['set-cookie'] = response.headers.getSetCookie();
        outgoing.writeHead(response.status, headers);
        if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
        else outgoing.end();
        return;
      }
      const index = url.pathname === '/';
      if (incoming.method !== 'GET' || !index && !/^\/assets\/[\w-]+\.(?:css|js)$/.test(url.pathname)) {
        outgoing.writeHead(404).end();
        return;
      }
      const type = index ? 'text/html' : url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
      outgoing.writeHead(200, { ...assetHeaders, 'Content-Type': type });
      outgoing.end(await readFile(join(bundle, index ? 'index.html' : url.pathname.slice(1))));
    } catch (error) {
      failures.push(error.message);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const hostname = new URL(origin).hostname;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--host-resolver-rules=MAP ' + hostname + ' 127.0.0.1:' + server.address().port + ', MAP * ~NOTFOUND',
      '--no-proxy-server'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  let consent = 0;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth') {
      consent++;
      return route.fulfill({ status: 303, headers: { location: fixture.authorize(url).href } });
    }
    failures.push('Unexpected external browser request');
    return route.abort();
  });
  context.on('page', page => page.on('pageerror', error => failures.push(error.message)));

  const snapshot = () => ({ ...fixture.calls, ...fixture.metrics, requests: workerCalls.total });
  const counts = (before, after = snapshot()) => Object.fromEntries(Object.keys(after).map(key => [key, after[key] - before[key]]));
  const click = (page, label) => page.getByRole('button', { name: label, exact: true }).click();
  const dashboard = async (page, writeBatches, balance) => {
    await click(page, 'Ringkasan');
    const report = page.getByRole('region', { name: 'Laporan terverifikasi' });
    await report.getByText('Tersinkron', { exact: true }).waitFor();
    await report.getByText('Total kas', { exact: true }).locator('..').getByText(balance, { exact: true }).waitFor();
    assert.equal(fixture.calls.writes, writeBatches);
  };
  let page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(origin);
  const helpOnly = process.argv.includes('--customer-help');
  if (helpOnly) {
    await page.getByText('Bantuan kode aktivasi dan akun Google', { exact: true }).click();
    await page.getByText('Email aktivasi belum terlihat?', { exact: true }).waitFor();
  }
  await page.getByLabel('Kode aktivasi pembelian (pembeli baru)').fill(await fixture.sign());
  await click(page, 'Lanjutkan dengan Google');
  await page.getByLabel('Estimasi gaji bulanan (Rp)').fill('2500000');
  await page.getByLabel('Saldo operasional (Rp)', { exact: true }).fill('900000');
  await page.getByLabel('Saldo tabungan (Rp)', { exact: true }).fill('80000');
  await click(page, 'Mulai Mengatur Keuangan');
  await dashboard(page, 3, 'Rp980.000');
  const onboarding = snapshot();
  if (helpOnly) {
    const welcome = page.getByRole('region', { name: 'Selamat datang di Gajian Terkendali' });
    await welcome.waitFor();
    await click(welcome, 'Ikuti tur singkat');
    await click(page.getByRole('dialog', { name: 'Tur singkat GT2' }), 'Tutup');
    await click(welcome, 'Lewati sambutan');
    await click(page, 'Pengaturan');
    await page.getByRole('region', { name: 'Bantuan menggunakan GT2' }).waitFor();
    assert.deepEqual(snapshot(), onboarding);
    await page.reload();
    await dashboard(page, 3, 'Rp980.000');
    assert.equal(await welcome.count(), 0);
    assert.equal(fixture.calls.create, 1);
    assert.equal(consent, 1);
    assert.deepEqual(failures, []);
    console.log('PASS commercial fixture · activation FAQ, new-workbook welcome, help without extra requests, saved-workbook reload · 0 real provider calls');
    break commercialFixture;
  }

  await click(page, 'Catat');
  const journal = page.locator('section[aria-labelledby="transaction"]');
  await journal.getByRole('radio', { name: 'Masuk', exact: true }).check();
  await journal.getByLabel('Nominal (Rp)', { exact: true }).fill('1000');
  await click(journal, 'Simpan transaksi');
  await dashboard(page, 4, 'Rp981.000');
  const transaction = counts(onboarding);
  const beforeResume = snapshot();

  const [session] = await context.cookies(origin);
  assert.match(session.name, /^__Host-gt2-session$/);
  assert(session.httpOnly && session.secure && session.sameSite === 'Lax');
  assert.equal(await page.evaluate(() => document.cookie), '');
  await page.reload();
  await dashboard(page, 4, 'Rp981.000');
  const reload = counts(beforeResume);
  const beforeReopen = snapshot();
  await page.close();
  page = await context.newPage();
  await page.goto(origin);
  await dashboard(page, 4, 'Rp981.000');
  const reopen = counts(beforeReopen);
  assert.equal(consent, 1);
  assert.equal(fixture.calls.refresh, 0);
  assert.equal(fixture.calls.create, 1);
  assert.equal(beforeResume.writes, fixture.calls.writes);
  assert.equal((await context.cookies(origin))[0].value, session.value);

  const stored = await page.evaluate(async () => {
    const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
    for (const db of await indexedDB.databases()) {
      const rows = await new Promise((resolve, reject) => {
        const reading = indexedDB.open(db.name);
        reading.onerror = () => reject(reading.error);
        reading.onsuccess = async () => {
          const database = reading.result;
          try {
            resolve(await Promise.all([...database.objectStoreNames].map(name => new Promise((res, rej) => {
              const request = database.transaction(name).objectStore(name).getAll();
              request.onsuccess = () => res(request.result);
              request.onerror = () => rej(request.error);
            }))));
          } catch (error) { reject(error); }
          finally { database.close(); }
        };
      });
      values.push(JSON.stringify(rows));
    }
    return values.join('\n');
  });
  assert(![fixtureAccess, fixtureRefresh, session.value].some(secret => stored.includes(secret)));
  await click(page, 'Pengaturan');
  assert.equal(await page.locator('a[href^="https://docs.google.com/spreadsheets/d/"]').getAttribute('href'),
    'https://docs.google.com/spreadsheets/d/' + FILE + '/edit');
  const beforeLogout = snapshot();
  await click(page, 'Logout');
  await page.getByText('Anda sudah logout.', { exact: true }).waitFor();
  const logout = counts(beforeLogout);
  assert.deepEqual(await context.cookies(origin), []);
  await context.addCookies([session]);
  await page.reload();
  await page.getByRole('button', { name: 'Lanjutkan dengan Google' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Ringkasan' }).count(), 0);
  const beforeReturning = snapshot();
  await click(page, 'Lanjutkan dengan Google');
  await dashboard(page, 4, 'Rp981.000');
  const returning = counts(beforeReturning);
  assert.equal(consent, 2);
  assert.equal(fixture.calls.create, 1);
  assert.deepEqual(failures, []);
  console.log(JSON.stringify({ onboarding, transaction, reload, reopen, logout, returning, realProviderCalls: 0 }));
} finally {
  await browser?.close();
  await new Promise(resolve => server ? server.close(resolve) : resolve());
  await vite.close();
  await rm(temp, { recursive: true, force: true });
}
