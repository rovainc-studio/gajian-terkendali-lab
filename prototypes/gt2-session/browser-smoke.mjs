import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { startFixture } from './server.mjs';

const [certPath, keyPath] = process.argv.slice(2);
assert(certPath && keyPath, 'Sertakan sertifikat dan kunci HTTPS lokal.');
const require = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = require('playwright-core');
const { server, origin } = await startFixture({ cert: readFileSync(certPath), key: readFileSync(keyPath) });
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--host-resolver-rules=EXCLUDE 127.0.0.1, MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  const outside = [];
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  const status = page.getByRole('status');
  await page.goto(origin);
  await status.getByText('Belum masuk.').waitFor();
  await page.getByRole('button', { name: 'Masuk dengan akun fiktif' }).click();
  await page.getByRole('button', { name: 'Izinkan sesi fiktif' }).click();
  await status.getByText(/Sesi pulih tanpa klik/).waitFor();
  const [session] = await context.cookies(origin);
  assert.equal(session.name, '__Host-gt2-fixture-session');
  assert.equal(session.httpOnly, true);
  assert.equal(session.secure, true);
  assert.equal(session.sameSite, 'Lax');
  assert.equal(session.path, '/');
  assert.deepEqual(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]), ['', 0, 0]);

  const stateResponse = await context.request.get(origin + '/auth/state');
  assert.equal(stateResponse.headers()['cache-control'], 'no-store');
  const { csrf } = await stateResponse.json();
  for (const headers of [{ origin }, { origin: 'https://outside.invalid', 'x-gt2-csrf': csrf }]) {
    assert.equal((await context.request.post(origin + '/auth/refresh', { headers })).status(), 403);
  }

  await page.reload();
  await status.getByText(/Sesi pulih tanpa klik/).waitFor();
  assert.equal((await context.cookies(origin))[0].value, session.value);
  await page.getByRole('button', { name: 'Keluar', exact: true }).click();
  await status.getByText('Sesi ditutup.').waitFor();
  await page.reload();
  await status.getByText('Belum masuk.').waitFor();
  assert.deepEqual(await context.cookies(origin), []);
  await context.addCookies([session]);
  const stale = await context.request.get(origin + '/auth/state');
  assert.deepEqual(await stale.json(), { authenticated: false });
  assert.deepEqual(outside, []);
  console.log('Chromium HTTPS fixture: cookie aman, reload tanpa klik, CSRF ditolak, logout bertahan setelah reload, trafik luar nol.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
