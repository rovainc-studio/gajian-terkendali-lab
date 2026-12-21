import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const origin = 'https://gt2-connected-alpha.pages.dev';
const persistentUx = process.argv.includes('--persistent-ux');
const sessionUx = process.argv.includes('--session-ux') || persistentUx;
const candidate = process.argv.includes('--candidate');
const driveBudget = process.argv.includes('--drive-budget');
const segmentedHistory = process.argv.includes('--segmented-history');
const functionalCompletion = process.argv.includes('--functional-completion');
const userAcceptance = process.argv.includes('--user-acceptance');
const cashFlow = process.argv.includes('--cash-flow');
assert(!cashFlow || userAcceptance);
assert(!userAcceptance || functionalCompletion);
assert(!segmentedHistory || candidate && !sessionUx && !driveBudget);
assert(!functionalCompletion || candidate && !sessionUx && !segmentedHistory);
const manifest = sessionUx || candidate ? process.env.GT_ACCEPTANCE_MANIFEST : '45d87fe671d10bef717acee40c7005d8a82d665b9d59ce3b83b1a5c5f6b4ab87';
assert.match(manifest ?? '', /^[a-f0-9]{64}$/);
assert(process.env.GT_ACCEPTANCE_BUNDLE, 'Set GT_ACCEPTANCE_BUNDLE to the verified PR #94 build directory.');
const bundle = resolve(process.env.GT_ACCEPTANCE_BUNDLE);
const python = process.env.GT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
const manifestArgs = persistentUx ? ['ops/layout4-delivery/hosted_session_manifest.py', bundle] :
  ['ops/layout4-delivery/hosted_connected_release.py', 'manifest', bundle];
assert.equal(execFileSync(python, ['-B', ...manifestArgs],
  { encoding: 'utf8' }).trim(), manifest);

const { chromium } = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'))('playwright-core');
const server = await createServer({ configFile: false, server: { middlewareMode: true, ws: false } });
const scratch = await mkdtemp(join(tmpdir(), 'gt2-synthetic-acceptance-'));
const codes = { A: 'synthetic-acceptance-writer-ticket-01', B: 'synthetic-acceptance-reader-ticket-02' };
const hash = value => createHash('sha256').update(value).digest('hex');
const dataset = hash('gt2-hosted-alpha:fictional-owner-permission');
const runId = [dataset.slice(0, 8), dataset.slice(8, 12), dataset.slice(12, 16),
  dataset.slice(16, 20), dataset.slice(20, 32)].join('-');
const headers = Object.fromEntries((await readFile(join(bundle, '_headers'), 'utf8')).trimEnd()
  .split(/\r?\n/).slice(1).map(line => line.trim().split(/: (.*)/).slice(0, 2)));
const identity = `window.google={accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:async ({prompt})=>{
  await window.recordFixturePrompt(prompt);
  opts.callback({access_token:'fixture-token',expires_in:3600,scope:opts.scope});
}})}}};`;
let browser;

try {
  const { PilotRun } = await server.ssrLoadModule('/layout4-connected/pilot-approval.ts');
  const { pilotRequestGapMs, pilotBudgets } = await server.ssrLoadModule('/layout4-connected/pilot-policy.ts');
  const { FILE, SheetsProvider } = await server.ssrLoadModule('/layout4-daily-rest/provider-fixture.ts');
  const provider = new SheetsProvider('hosted-alpha', runId);
  const trace = [];
  const prompts = [];
  let sessionStarts = 0;
  let sessionRefreshes = 0;
  let sessionLogouts = 0;
  let refuseNext = false;
  const byRole = { A: { drive: 0, reads: 0, writes: 0 }, B: { drive: 0, reads: 0, writes: 0 } };
  const routeFailures = [];
  const pageErrors = [];
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS' };
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } :
      process.platform === 'win32' ? { channel: 'msedge' } : { executablePath: '/usr/bin/chromium' }),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });

  async function open(role, viewport) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block', ...(candidate && role === 'B' ? { reducedMotion: 'reduce' } : {}) });
    let authenticated = false;
    const csrf = 'a'.repeat(43);
    await context.exposeBinding('recordFixturePrompt', (_source, prompt) => { prompts.push(prompt); });
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      try {
        if (url.origin === origin && method === 'GET' && !url.search &&
            (url.pathname === '/' || /^\/assets\/[\w-]+\.(?:css|js)$/.test(url.pathname))) {
          return await route.fulfill({ path: join(bundle, url.pathname === '/' ? 'index.html' : url.pathname.slice(1)), headers });
        }
        if (method === 'GET' && url.href === 'https://accounts.google.com/gsi/client') {
          assert.equal(persistentUx, false, 'Persistent authentication must never load GIS.');
          return await route.fulfill({ body: identity, contentType: 'text/javascript' });
        }
        if (persistentUx && url.href === 'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=' +
            encodeURIComponent(origin + '/auth/callback') && method === 'GET') {
          authenticated = true;
          return await route.fulfill({ status: 303, headers: { location: origin + '/' } });
        }
        if (persistentUx && url.origin === origin && url.pathname.startsWith('/auth/')) {
          const noStore = { 'cache-control': 'no-store' };
          if (url.pathname === '/auth/state' && method === 'GET') {
            return await route.fulfill({ json: authenticated ? { authenticated, csrf } : { authenticated }, headers: noStore });
          }
          assert.equal(method, 'POST');
          if (url.pathname === '/auth/start') {
            sessionStarts++;
            return await route.fulfill({ json: { next: 'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=' +
              encodeURIComponent(origin + '/auth/callback') }, headers: noStore });
          }
          assert(authenticated);
          assert.equal((await request.allHeaders())['x-gt2-csrf'], csrf);
          if (url.pathname === '/auth/refresh') {
            sessionRefreshes++;
            return await route.fulfill({ json: { token: 'fixture-token', expiresAt: Date.now() + 3600000, owner: dataset }, headers: noStore });
          }
          assert.equal(url.pathname, '/auth/logout');
          sessionLogouts++;
          authenticated = false;
          return await route.fulfill({ json: { authenticated }, headers: noStore });
        }

        const drive = url.origin === 'https://www.googleapis.com';
        const sheets = url.origin === 'https://sheets.googleapis.com';
        const listing = drive && url.pathname === '/drive/v3/files' && url.searchParams.has('q');
        const create = drive && url.pathname === '/drive/v3/files' && !url.searchParams.has('q');
        const about = drive && url.pathname === '/drive/v3/about';
        const metadata = drive && ['/drive/v3/files/' + FILE, '/drive/v3/files/' + FILE + '/permissions'].includes(url.pathname);
        const sheet = sheets && url.pathname === '/v4/spreadsheets/' + FILE;
        const filtered = sheets && url.pathname === '/v4/spreadsheets/' + FILE + ':getByDataFilter';
        const write = sheets && url.pathname === '/v4/spreadsheets/' + FILE + ':batchUpdate';
        assert(about || listing || create || metadata || sheet || filtered || write, 'Endpoint fixture tidak diizinkan.');
        if (method === 'OPTIONS') return await route.fulfill({ status: 204, headers: cors });
        assert.equal(method, create || filtered || write ? 'POST' : 'GET');
        assert.equal((await request.allHeaders()).authorization, 'Bearer fixture-token');

        const channel = drive ? 'drive' : write ? 'writes' : 'reads';
        const permit = { kind: about || listing ? 'about' : create ? 'create' : 'file', channel, target: hash(FILE) };
        // Measure the full fixture trace, then replay its permits through the bounded supervisor.
        trace.push({ role, permit });
        byRole[role][channel]++;
        if (refuseNext) {
          refuseNext = false;
          return await route.fulfill({ status: 401, headers: cors });
        }
        const result = await provider.send({ url: url.href, channel, body: request.postData() ?? undefined });
        if (create) assert.equal(result.id, FILE);
        return await route.fulfill({ json: result, headers: cors });
      } catch (error) {
        routeFailures.push(error.message);
        return await route.abort();
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(segmentedHistory ? 70_000 : 25_000);
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(origin);
    return page;
  }

  const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
  const login = page => click(page, 'Masuk dengan Google');
  const report = page => page.getByRole('region', { name: 'Laporan terverifikasi' });
  const journal = page => page.locator('section[aria-labelledby="transaction"]');
  const metric = (page, label, amount) =>
    report(page).getByText(label, { exact: true }).locator('..').getByText(amount, { exact: true }).waitFor();
  const expenseTotal = (page, amount) =>
    report(page).locator('.product-metrics').getByText('Pengeluaran dan biaya', { exact: true })
      .locator('..').getByText(amount, { exact: true }).waitFor();
  const confirmed = page => page.getByRole('status').getByText('Perubahan terverifikasi.').waitFor();
  async function verify(page, head, total, savings, operational) {
    await click(page, 'Ringkasan');
    await report(page).getByText(new RegExp('versi ' + head + '$')).waitFor();
    await metric(page, 'Total kas', total);
    await metric(page, 'Tabungan', savings);
    if (operational) await metric(page, 'Kas tersedia', operational);
    await metric(page, 'Selisih', 'Rp0');
  }

  if (segmentedHistory) {
    const { Layout4, MemoryDevice } = await server.ssrLoadModule('/engineering/layout4/client.ts');
    const { RestProofWorkbook } = await server.ssrLoadModule('/engineering/layout4/sheets-proof/workbook.ts');
    const { LIMIT } = await server.ssrLoadModule('/engineering/layout4/wire.ts');
    const { clock, opening, income } = await server.ssrLoadModule('/tests/layout4/fixtures.ts');
    const { workbook, invitation } = await RestProofWorkbook.create(runId, opening, provider.send,
      hash(provider.email), undefined, undefined, 'hosted-alpha');
    const writer = new Layout4(workbook, new MemoryDevice(), clock);
    await writer.pair(invitation.witness);
    for (let version = 1; version <= LIMIT.operations; version++) {
      await writer.commit({ ...writer.stamp('histori-fiktif-' + version), kind: 'post', payload: income('1') });
    }
    const stamp = writer.stamp('buat-kategori-fiktif');
    await writer.commit({ ...stamp, kind: 'category', payload: {
      action: 'create', expectedVersion: stamp.expectedVersion, categoryId: 'kategori-fiktif', kind: 'expense',
      style: { name: 'Kategori sebelum ubah', budgetGroup: 'needs', icon: 'list', color: 'sage' },
    } });
    assert.equal(writer.witness().head.active.segment, 1);
  }
  const a = await open('A', candidate ? { width: 390, height: 844 } : { width: 1280, height: 900 });
  await login(a);
  if (!segmentedHistory) {
    const opening = a.getByLabel('Saldo operasional (Rp)', { exact: true });
    await opening.fill('900000');
    assert.equal(await opening.inputValue(), '900.000');
    await a.getByLabel('Saldo simpanan (Rp)', { exact: true }).fill('80000');
    await click(a, 'Buat spreadsheet pribadi');
    await verify(a, 0, 'Rp980.000', 'Rp80.000', 'Rp900.000');
  }

  async function post(kind, nominal, fee) {
    const quick = candidate && kind === 'Masuk';
    if (quick) await click(a.getByRole('group', { name: 'Catat cepat' }), kind);
    else await click(a, 'Catat');
    const form = journal(a);
    if (quick) assert.equal(await form.getByLabel('Nominal (Rp)', { exact: true }).evaluate(input => input === document.activeElement), true);
    await form.getByRole('radio', { name: kind, exact: true }).check();
    await form.getByLabel('Nominal (Rp)', { exact: true }).fill(nominal);
    if (segmentedHistory) {
      const more = form.getByRole('button', { name: 'Kategori lain' });
      if (await more.count()) {
        await more.click();
        await form.getByRole('radio', { name: 'Kategori sebelum ubah', exact: true }).locator('..').click();
      } else await form.getByLabel('Kategori transaksi').selectOption('kategori-fiktif');
    }
    if (kind === 'Pindah') {
      await form.getByLabel('Rekening tujuan').selectOption('save');
      await form.getByLabel('Nominal diterima (Rp)').fill('250');
    }
    if (fee) {
      await form.getByText('Biaya tambahan', { exact: true }).click();
      await form.getByLabel('Biaya (Rp)', { exact: true }).fill(fee);
    }
    await click(form, 'Simpan transaksi');
    await confirmed(a);
    if (candidate) assert.equal(await a.locator('.product-status-check').count(), 1);
  }

  if (segmentedHistory) {
    await a.getByRole('button', { name: 'Ringkasan', exact: true }).waitFor().catch(async error => {
      throw new Error(`Workbook fixture tidak terbuka: ${await a.getByRole('status').allTextContents()}; ${routeFailures}`, { cause: error });
    });
    await verify(a, 251, 'Rp980.250', 'Rp80.000', 'Rp900.250');
    await click(a, 'Riwayat');
    const history = a.getByRole('region', { name: 'Riwayat transaksi aktif' });
    await history.getByRole('button', { name: 'Baca segmen sebelumnya' }).waitFor();
    await post('Keluar', '400', '20');
    await verify(a, 252, 'Rp979.830', 'Rp80.000', 'Rp899.830');
    await click(a, 'Pengaturan');
    await click(a, 'Kelola');
    const row = a.locator('.product-category-list > li').filter({ hasText: 'Kategori sebelum ubah' });
    const category = await row.count() ? row :
      a.locator('details').filter({ has: a.getByText('Kategori sebelum ubah · Pengeluaran', { exact: true }) });
    await category.locator('summary, button').first().click();
    await category.getByLabel('Nama kategori', { exact: true }).fill('Kategori setelah ubah');
    await click(category, 'Simpan kategori');
    await confirmed(a);
    await verify(a, 253, 'Rp979.830', 'Rp80.000', 'Rp899.830');
    await click(a, 'Riwayat');
    await history.getByRole('button', { name: /Kategori sebelum ubah.*Rp400\b/ }).click({ timeout: 7_000 });
    await click(a.getByRole('dialog'), 'Tinjau untuk koreksi');
    await journal(a).getByLabel('Nominal (Rp)', { exact: true }).fill('550');
    await journal(a).getByLabel('Alasan koreksi').fill('Koreksi fiktif lintas segmen');
    await click(journal(a), 'Simpan koreksi');
    await confirmed(a);
    await verify(a, 254, 'Rp979.680', 'Rp80.000', 'Rp899.680');
    await click(a, 'Riwayat');
    await history.getByRole('button', { name: /Kategori sebelum ubah.*Rp550\b/ }).waitFor();
    assert.equal(await history.getByRole('button', { name: /Rp400\b/ }).count(), 0);
    assert.equal(await history.getByRole('button', { name: 'Unduh rekap transaksi' }).count(), 0);
    await click(history, 'Periksa histori terbaru');
    await click(history, 'Baca segmen sebelumnya');
    await history.getByRole('radio', { name: 'Pengeluaran', exact: true }).check();
    const [download] = await Promise.all([a.waitForEvent('download'), click(history, 'Unduh rekap transaksi')]);
    const csv = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n');
    assert.equal(csv.length, 2);
    assert.match(csv[1], /,"Pengeluaran","Kategori sebelum ubah",.*?,550,"",20,"",0,0,0,"","[^"]*",-570,550,20$/);
    const writes = byRole.A.writes;
    await a.reload();
    await click(a, 'Hubungkan ulang Google');
    await verify(a, 254, 'Rp979.680', 'Rp80.000', 'Rp899.680');
    await click(a, 'Riwayat');
    await history.getByRole('button', { name: /Rp550\b/ }).waitFor();
    assert.equal(await history.getByRole('button', { name: /Rp400\b/ }).count(), 0);
    assert.equal(writes, 3);
    assert.equal(byRole.A.writes, writes, 'Reload and export must not write.');
    assert.deepEqual(routeFailures, []);
    assert.deepEqual(pageErrors, []);
    console.log(JSON.stringify({ manifest, segmentedHistory, head: 254, writes, reconciliation: '0', realProviderCalls: 0 }));
  } else if (persistentUx) {
    await click(a, 'Pengaturan');
    assert.equal(await a.getByRole('link', { name: 'Buka spreadsheet', exact: true }).getAttribute('href'),
      'https://docs.google.com/spreadsheets/d/' + FILE + '/edit');
    const before = byRole.A.writes;
    const beforeRefresh = sessionRefreshes;
    await a.reload();
    await verify(a, 0, 'Rp980.000', 'Rp80.000', 'Rp900.000');
    assert.equal(sessionStarts, 1);
    assert.equal(sessionRefreshes, beforeRefresh + 1);
    assert.equal(byRole.A.writes, before);
    assert.equal(await a.evaluate(() => Object.values(sessionStorage).concat(Object.values(localStorage))
      .some(value => value.includes('fixture-token'))), false);
    await click(a, 'Tutup sesi Google');
    await a.getByRole('status').getByText('Sesi Google sudah ditutup.').waitFor();
    await a.reload();
    await a.getByRole('button', { name: 'Masuk dengan Google', exact: true }).waitFor();
    assert.equal(sessionLogouts, 1);
    refuseNext = true;
    await login(a);
    await click(a, 'Tutup sesi Google');
    await a.getByRole('status').getByText('Sesi Google sudah ditutup.').waitFor();
    assert.equal(sessionStarts, 2);
    assert.equal(sessionLogouts, 2);
    assert.equal(byRole.A.writes, before);
    assert.deepEqual(prompts, []);
    assert.deepEqual(routeFailures, []);
    assert.deepEqual(pageErrors, []);
    console.log(JSON.stringify({ manifest, sessionStarts, sessionRefreshes, sessionLogouts, syntheticWriteBatches: byRole.A.writes, realProviderCalls: 0 }));
  } else if (sessionUx) {
    const before = trace.length;
    const fixtureOwner = provider.principal;
    await click(a, 'Pengaturan');
    const workbook = a.getByRole('link', { name: 'Buka spreadsheet', exact: true });
    assert.equal(await workbook.getAttribute('href'), 'https://docs.google.com/spreadsheets/d/' + FILE + '/edit');
    assert.equal(await workbook.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(trace.length, before, 'Displaying the workbook link does not make a provider request.');
    await a.reload();
    await a.getByRole('button', { name: 'Hubungkan ulang Google', exact: true }).waitFor();
    assert.equal(trace.length, before, 'Reload never requests a provider token by itself.');
    assert.deepEqual(prompts, ['select_account']);
    assert.match(await a.evaluate(() => sessionStorage.getItem('gt2-hosted-tab-account')), /^[a-f0-9]{64}$/);

    provider.principal = 'different-fixture-account';
    await click(a, 'Hubungkan ulang Google');
    await a.getByRole('status').getByText('Pilih akun Google yang sebelumnya terhubung di tab ini.').waitFor();
    assert.equal(trace.length, before + 1, 'A different account cannot search workbooks.');
    assert.deepEqual(prompts, ['select_account', '']);

    provider.principal = fixtureOwner;
    await click(a, 'Pilih akun Google');
    await verify(a, 0, 'Rp980.000', 'Rp80.000', 'Rp900.000');
    assert.deepEqual(prompts, ['select_account', '', 'select_account']);

    refuseNext = true;
    await click(a, 'Catat');
    await journal(a).getByLabel('Nominal (Rp)', { exact: true }).fill('100');
    await click(journal(a), 'Simpan transaksi');
    await a.getByText(/Izin Google berakhir/).waitFor();
    assert.equal(byRole.A.writes, 1, 'Only the seed was sent.');
    await click(a, 'Hubungkan ulang Google');
    await verify(a, 0, 'Rp980.000', 'Rp80.000', 'Rp900.000');
    assert.deepEqual(prompts, ['select_account', '', 'select_account', '']);
    assert.equal(byRole.A.writes, 1, 'Reconnection does not write.');
    assert.equal(await a.evaluate(() => Object.values(sessionStorage).concat(Object.values(localStorage))
      .some(value => value.includes('fixture-token'))), false);

    await click(a, 'Tutup sesi Google');
    assert.equal(await a.evaluate(() => sessionStorage.getItem('gt2-hosted-tab-account')), null);
    await a.reload();
    await a.getByRole('button', { name: 'Masuk dengan Google', exact: true }).waitFor();
    assert.deepEqual(routeFailures, []);
    assert.deepEqual(pageErrors, []);
    console.log(JSON.stringify({ manifest, prompts, syntheticWriteBatches: byRole.A.writes, realProviderCalls: 0 }));
  } else {
    await post('Masuk', '1000');
    await verify(a, 1, 'Rp981.000', 'Rp80.000', 'Rp901.000');
    await post('Keluar', '400', '20');
    await verify(a, 2, 'Rp980.580', 'Rp80.000', 'Rp900.580');
    if (candidate) await expenseTotal(a, 'Rp420');
    await post('Pindah', '250', '10');
    await verify(a, 3, 'Rp980.570', 'Rp80.250', 'Rp900.320');
    await metric(a, 'Pemasukan', 'Rp1.000');
    if (!candidate) await metric(a, 'Pengeluaran', 'Rp400');
    if (candidate) await expenseTotal(a, 'Rp430');
    else await metric(a, 'Pengeluaran dan biaya', 'Rp430');

    await click(a, 'Utang');
    await a.getByText('Daftarkan utang baru', { exact: true }).click();
    await a.getByLabel('Nama utang', { exact: true }).fill('Cicilan fiktif');
    await a.getByLabel('Pokok terdaftar (Rp)', { exact: true }).fill('10000');
    await click(a, 'Daftarkan utang');
    await confirmed(a);
    await verify(a, 4, 'Rp980.570', 'Rp80.250', 'Rp900.320');

    await click(a, 'Catat');
    await click(journal(a), 'Bayar cicilan');
    await journal(a).getByLabel('Total terdebit (Rp)').fill('500');
    await journal(a).getByLabel('Utang aktif').selectOption({ label: 'Cicilan fiktif · Rp10.000' });
    if (userAcceptance) {
      const pay = journal(a).getByRole('button', { name: 'Simpan pembayaran', exact: true });
      assert(await pay.isEnabled());
      await journal(a).getByLabel('Total terdebit (Rp)').fill('10001');
      assert(await pay.isDisabled());
      await journal(a).getByText(/Pengurangan pokok melebihi sisa pokok/).waitFor();
      await journal(a).getByLabel('Total terdebit (Rp)').fill('500');
      await journal(a).getByLabel('Pembayaran mencakup bunga atau biaya').check();
      await journal(a).getByLabel('Bunga (Rp)', { exact: true }).fill('501');
      assert(await pay.isDisabled());
    } else {
      await journal(a).getByLabel('Rincian pembayaran').selectOption('split');
      await journal(a).getByLabel('Pokok (Rp)', { exact: true }).fill('450');
    }
    await journal(a).getByLabel('Bunga (Rp)', { exact: true }).fill('50');
    if (userAcceptance) {
      const paymentSummary = journal(a).locator('.product-payment-summary');
      await paymentSummary.getByText('Pengurangan pokok').locator('..').getByText('Rp450', { exact: true }).waitFor();
      await paymentSummary.getByText('Biaya', { exact: true }).locator('..').getByText('Rp50', { exact: true }).waitFor();
    }
    const beforePayment = byRole.A.writes;
    await click(journal(a), 'Simpan pembayaran');
    await confirmed(a);
    assert.equal(byRole.A.writes, beforePayment + 1);
    await verify(a, 5, 'Rp980.070', 'Rp80.250', 'Rp899.820');
    await click(a, 'Utang');
    await a.getByText(/Cicilan fiktif.*Sisa pokok Rp9\.550/).waitFor();

    if (cashFlow) {
      await click(a, 'Ringkasan');
      await a.getByRole('radio', { name: 'Bulan', exact: true }).check();
      await click(a, 'Buka Laporan');
      const reportPanel = a.getByRole('region', { name: 'Laporan periode' });
      assert.equal(await reportPanel.getByLabel('Periode laporan').inputValue(), 'calendar');
      await reportPanel.locator('.product-insight-totals').getByText('Rp930', { exact: true }).waitFor();
      await reportPanel.locator('.product-donut-total').getByText('Rp930', { exact: true }).waitFor();
      await reportPanel.locator('.product-insight-totals').getByText('Rp70', { exact: true }).waitFor();
      const [download] = await Promise.all([a.waitForEvent('download'), click(reportPanel, 'Unduh CSV laporan')]);
      const [header, row] = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n').map(line => line.split(','));
      assert.equal(row[header.indexOf('cash_out_idr')], '930');
      assert.equal(row[header.indexOf('net_cash_flow_idr')], '70');
      assert.equal(row[header.indexOf('principal_idr')], '450');
    }

    await click(a, 'Riwayat');
    await a.getByRole('region', { name: 'Riwayat transaksi aktif' }).getByRole('button', { name: /Rp400\b/ }).click();
    const detail = a.getByRole('dialog');
    if (driveBudget) {
      const grip = await detail.locator('.product-sheet-grip').boundingBox();
      assert(grip);
      const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
      await a.mouse.move(x, y);
      await a.mouse.down();
      await a.mouse.move(x, y + 30, { steps: 3 });
      assert.equal(await detail.getAttribute('data-dragging'), 'true');
      await a.mouse.up();
      assert.equal(await detail.getAttribute('data-dragging'), null);
      assert.equal(await detail.isVisible(), true);
    }
    await detail.locator('summary').filter({ hasText: 'Batalkan transaksi' }).click();
    await detail.getByLabel('Alasan pembatalan').fill('Batalkan transaksi fiktif');
    await click(detail, 'Batalkan transaksi');
    await confirmed(a);
    await verify(a, 6, 'Rp980.490', 'Rp80.250', 'Rp900.240');
    const beforeReopen = { ...byRole.A };

    if (functionalCompletion) {
      await click(a, 'Pengaturan');
      const workbook = a.getByRole('link', { name: 'Buka spreadsheet', exact: true });
      assert.equal(await workbook.getAttribute('href'), 'https://docs.google.com/spreadsheets/d/' + FILE + '/edit');
      assert.equal(await workbook.getAttribute('rel'), 'noopener noreferrer');
      await a.getByLabel('Tema', { exact: true }).selectOption('dark');
      if (userAcceptance) assert.equal(await a.getByRole('region', { name: 'Sesi Google' }).evaluate(
        element => getComputedStyle(element).backgroundColor), 'rgb(35, 42, 37)');
    }

    await a.reload();
    if (candidate) await click(a, 'Hubungkan ulang Google');
    else await login(a);
    await verify(a, 6, 'Rp980.490', 'Rp80.250', 'Rp900.240');
    if (functionalCompletion) assert.equal(await a.getByLabel('Tema', { exact: true }).inputValue(), 'dark');
    await click(a, 'Tutup sesi Google');
    await login(a);
    await verify(a, 6, 'Rp980.490', 'Rp80.250', 'Rp900.240');
    assert(byRole.A.drive > beforeReopen.drive);
    assert.equal(byRole.A.writes, beforeReopen.writes);

    const b = await open('B', candidate ? { width: 1280, height: 900 } : { width: 390, height: 844 });
    await login(b);
    await verify(b, 6, 'Rp980.490', 'Rp80.250', 'Rp900.240');
    if (functionalCompletion) assert.equal(await b.getByLabel('Tema', { exact: true }).inputValue(), 'system');
    if (candidate) assert.equal(await b.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    await click(b, 'Riwayat');
    const history = b.getByRole('region', { name: 'Riwayat transaksi aktif' });
    assert.equal(await history.getByRole('button', { name: /Rp1\.000\b/ }).count(), 1);
    assert.equal(await history.getByRole('button', { name: /Rp500\b/ }).count(), 1);
    assert.equal(await history.getByRole('button', { name: /Rp400\b/ }).count(), 0);

    assert.equal(byRole.A.writes, 7, 'One seed and six mutations.');
    assert.equal(byRole.B.writes, 0);
    assert.equal(provider.calls.length, Object.values(byRole).flatMap(Object.values).reduce((sum, n) => sum + n, 0));
    assert.deepEqual(routeFailures, []);
    assert.deepEqual(pageErrors, []);

    let now = 0;
    const supervisor = new PilotRun(scratch, '1', codes, () => now);
    const tickets = { A: supervisor.activate({ code: codes.A }).ticket, B: supervisor.activate({ code: codes.B }).ticket };
    assert.throws(() => new PilotRun(scratch, '1', codes, () => now).activate({ code: codes.A }));
    assert.throws(() => supervisor.permit(tickets.B, { kind: 'create', channel: 'drive' }));
    assert.throws(() => supervisor.permit(tickets.A, { kind: 'file', channel: 'reads', target: hash(FILE) }));
    const accepted = { A: { drive: 0, reads: 0, writes: 0 }, B: { drive: 0, reads: 0, writes: 0 } };
    let stopped;
    for (const { role, permit } of trace) {
      now += pilotRequestGapMs;
      try {
        supervisor.permit(tickets[role], permit);
      } catch (error) {
        assert.match(error.message, /Anggaran atau laju/);
        assert.equal(accepted[role][permit.channel], pilotBudgets[role][permit.channel]);
        stopped = { role, channel: permit.channel, allowed: accepted[role][permit.channel] };
        break;
      }
      accepted[role][permit.channel]++;
      if (permit.kind === 'create') {
        supervisor.bind(tickets.A, hash(FILE));
        assert.throws(() => supervisor.permit(tickets.B, { kind: 'file', channel: 'writes', target: hash(FILE) }));
        assert.throws(() => supervisor.permit(tickets.A, { kind: 'about', channel: 'drive' }), /Anggaran atau laju/);
      }
    }
    const overages = ['A', 'B'].flatMap(role => ['drive', 'reads', 'writes'].filter(channel =>
      byRole[role][channel] > pilotBudgets[role][channel]).map(channel =>
      ({ role, channel, observed: byRole[role][channel], limit: pilotBudgets[role][channel] })));
    assert.equal(Boolean(stopped), overages.length > 0);
    if (driveBudget) {
      assert.equal(byRole.B.drive, 12);
      assert.deepEqual(overages, []);
    }
    console.log(JSON.stringify({ manifest, head: 6, tracked: '980490', savings: '80250', reconciliation: '0', byRole,
      replayClock: 'virtual; replay after fixture-only browser trace',
      overages, boundedReplay: stopped ?? 'within caps', browserProfiles: 2, realProviderCalls: 0, physicalDevices: 0 }, null, 2));
  }
} finally {
  await browser?.close();
  await server.close();
  await rm(scratch, { recursive: true, force: true });
}
