import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const require = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = require('playwright-core');
const origin = process.env.GT2_CUSTOMER_ORIGIN ?? 'https://gt2-commercial-fixture.pages.dev';
const bundle = resolve('dist-layout4-hosted-commercial');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
const loadingText = 'Menyiapkan dashboard Anda...';
const loginName = /Lanjutkan dengan Google|Hubungkan ulang Google|Pilih akun Google/;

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
  const context = await browser.newContext(options);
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

async function assertLoading(page, reducedMotion) {
  const status = page.getByRole('status').filter({ hasText: loadingText });
  await status.waitFor();
  assert.equal(await page.getByRole('button', { name: loginName }).count(), 0);
  assert.equal(await page.getByRole('img', { name: 'Gajian Terkendali' }).count(), 1);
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
    await assertLoading(mobile, false);
  } finally {
    script.release();
    anonymous.release();
  }
  await mobile.getByRole('button', { name: loginName }).waitFor();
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
  const discovery = gate();
  const { page: desktop, context: desktopContext, pageErrors: desktopErrors } = await fixture(
    { viewport: { width: 1280, height: 900 }, colorScheme: 'dark', reducedMotion: 'reduce' },
    async (route, url) => {
      if (url.pathname === '/auth/state') {
        return route.fulfill({ json: { authenticated: true, csrf: 'a'.repeat(43), owner, expiresAt: Date.now() + 900_000 } });
      }
      const request = route.request();
      assert.equal(url.pathname, GOOGLE_PROXY);
      assert.equal(url.search, '');
      const header = await request.headerValue(GOOGLE_TARGET_HEADER);
      assert.ok(header);
      const target = decodeURIComponent(header);
      assert.match(target, /^\/(?:drive\/v3|v4\/spreadsheets)\//);
      const path = target.split('?')[0];
      if (path === '/drive/v3/files') await discovery.wait();
      const channel = path.startsWith('/drive/') ? 'drive' : 'reads';
      const host = channel === 'drive' ? 'www.googleapis.com' : 'sheets.googleapis.com';
      assert.equal(request.method(), path.endsWith(':getByDataFilter') ? 'POST' : 'GET');
      return route.fulfill({ json: await provider.send({ channel, url: 'https://' + host + target,
        body: request.postData() ?? undefined }) });
    },
  );
  await desktop.goto(origin);
  try {
    await discovery.reached();
    await assertLoading(desktop, true);
  } finally {
    discovery.release();
  }
  await desktop.locator('.gt-hosted-dashboard').waitFor();
  assert.equal(await desktop.getByRole('button', { name: loginName }).count(), 0);
  assert.equal(await desktop.getByText(loadingText).count(), 0);
  assert.deepEqual(desktopErrors, []);
  await desktopContext.close();
  console.log('Commercial loading browser smoke passed');
} finally {
  await browser.close();
  await vite.close();
}
