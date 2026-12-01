import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const hosted = process.env.GT_ALPHA_BROWSER_ORIGIN;
const origin = hosted || 'http://localhost:5173';
const entryPath = hosted ? '/' : '/connected-alpha.html';
const previewAlias = hosted ? 'https://preview.' + new URL(origin).hostname : undefined;
const insecureOrigin = hosted ? 'http://' + new URL(origin).hostname : undefined;
const hostedOrigins = hosted ? new Set([origin, previewAlias, insecureOrigin]) : new Set();
const staticFiles = new Map();
const served = new Set();
const staticTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const staticHeaders = {};
if (hosted) {
  const root = resolve('dist-alpha');
  const rules = await readFile(resolve(root, '_headers'), 'utf8');
  assert.equal(rules, await readFile('alpha/_headers', 'utf8'));
  const [pattern, ...fields] = rules.trimEnd().split('\n');
  assert.equal(pattern, '/*');
  for (const field of fields) {
    const colon = field.indexOf(':');
    staticHeaders[field.slice(0, colon).trim().toLowerCase()] = field.slice(colon + 1).trim();
  }
  for (const name of await readdir(root, { recursive: true })) {
    if (extname(name) in staticTypes) staticFiles.set('/' + name, await readFile(resolve(root, name)));
  }
}
const google = new Set(['https://accounts.google.com', 'https://www.googleapis.com', 'https://sheets.googleapis.com']);
const drive = 'https://www.googleapis.com';
const files = new Map();
const faults = { marker: false, share: false, schema: false, target: false };
let sheetWrites = 0;
let driveWrites = 0;
let rejectedBatches = 0;
let external = 0;
let interrupt;
let heldRead;
const forbidden = [];

const gis = `window.google = { accounts: { oauth2: { initTokenClient(config) {
  if (config.scope !== 'https://www.googleapis.com/auth/drive.file' || config.include_granted_scopes !== false)
    throw Error('scope mismatch');
  return { requestAccessToken() { config.callback({
    scope: config.scope, expires_in: window.syntheticExpiry ?? 3600, access_token: window.syntheticOtherAccount ? 'fake-other' : 'fake-owner'
  }); } };
} } } };`;

function requests(file, body) {
  const draft = structuredClone(file);
  for (const request of body.requests) {
    if (request.addSheet) {
      const props = request.addSheet.properties;
      draft.sheets.push({ properties: { ...props, sheetType: 'GRID' }, values: [] });
    } else if (request.deleteSheet) {
      draft.sheets = draft.sheets.filter(sheet => sheet.properties.sheetId !== request.deleteSheet.sheetId);
    } else if (request.createDeveloperMetadata) {
      const guard = request.createDeveloperMetadata.developerMetadata;
      if (draft.metadata.some(item => item.metadataId === guard.metadataId)) return null;
      draft.metadata.push({ ...guard, location: { ...guard.location, locationType: 'SPREADSHEET' } });
    } else if (request.deleteDeveloperMetadata) {
      const id = request.deleteDeveloperMetadata.dataFilter.developerMetadataLookup.metadataId;
      draft.metadata = draft.metadata.filter(item => item.metadataId !== id);
    } else {
      const change = request.appendCells ?? request.updateCells;
      const location = change.start ?? change.range ?? change;
      const sheet = draft.sheets.find(sheet => sheet.properties.sheetId === location.sheetId);
      assert.ok(sheet);
      assert.equal(change.fields, 'userEnteredValue');
      if (request.appendCells || change.start) {
        const offset = change.start?.rowIndex ?? sheet.values.length;
        const column = change.start?.columnIndex ?? 0;
        for (const [i, row] of change.rows.entries()) {
          const cells = sheet.values[offset + i]?.values ?? [];
          assert.ok(row.values.every(cell => typeof cell.userEnteredValue.stringValue === 'string'));
          row.values.forEach((cell, j) => { cells[column + j] = cell; });
          sheet.values[offset + i] = { values: cells };
        }
      } else if (change.range) {
        assert.deepEqual(change.rows, []);
        for (let i = location.startRowIndex; i < location.endRowIndex; i++) sheet.values[i] = {};
      }
    }
  }
  return draft;
}

async function attach(context) {
  if (hosted) await context.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.violatedDirective));
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (hostedOrigins.has(url.origin)) {
      assert.ok(['GET', 'HEAD'].includes(request.method()));
      const requested = url.pathname === '/' ? '/index.html' : url.pathname;
      const exists = staticFiles.has(requested);
      const filename = exists ? requested : '/404.html';
      served.add(filename);
      return route.fulfill({ status: exists ? 200 : 404,
        headers: { ...staticHeaders, 'content-type': staticTypes[extname(filename)] },
        body: request.method() === 'HEAD' ? '' : staticFiles.get(filename) });
    }
    if (url.origin === origin) return route.continue();
    if (!google.has(url.origin)) {
      forbidden.push(url.origin);
      return route.abort('blockedbyclient');
    }
    external++;
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'authorization,content-type' };
    const reply = (response, status = 200) => route.fulfill({ status, headers, json: response });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.origin === 'https://accounts.google.com') {
      assert.equal(url.pathname, '/gsi/client');
      return route.fulfill({ status: 200, headers, contentType: 'text/javascript', body: gis });
    }
    const account = request.headers().authorization;
    assert.ok(account === 'Bearer fake-owner' || account === 'Bearer fake-other');
    const owner = account === 'Bearer fake-owner';
    if (url.origin === drive && url.pathname === '/drive/v3/files') {
      if (request.method() === 'POST') {
        assert.equal(owner, true);
        driveWrites++;
        const incoming = request.postDataJSON();
        assert.equal(incoming.mimeType, 'application/vnd.google-apps.spreadsheet');
        assert.match(incoming.appProperties.gt2Dataset, /^gt2-connected-/);
        const id = 'fake-spreadsheet-file-' + driveWrites;
        files.set(id, { id, appProperties: incoming.appProperties, metadata: [], sheets: [{
          properties: { sheetId: 0, title: 'Sheet1', sheetType: 'GRID', gridProperties: { rowCount: 1000, columnCount: 26 } },
          values: [],
        }] });
        return reply({ id });
      }
      const query = url.searchParams.get('q');
      assert.ok(query.includes("'me' in owners"));
      return reply({ files: faults.target ? [{ id: 'wrong-target-dummy' }] :
        owner ? [...files.values()].filter(file => query.includes(file.appProperties.gt2Dataset)).map(({ id }) => ({ id })) : [] });
    }
    const id = url.pathname.split('/')[url.origin === drive ? 4 : 3].split(':')[0];
    const file = files.get(id);
    if (!file || !owner) return reply({}, 404);
    if (url.origin === drive) {
      if (url.pathname.endsWith('/permissions')) {
        return reply({ permissions: [{ role: 'owner', type: 'user' }, ...(faults.share ? [{ role: 'writer', type: 'user' }] : [])] });
      }
      return reply({ id, mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, trashed: false,
        isAppAuthorized: true, capabilities: { canEdit: true },
        appProperties: { ...file.appProperties, ...(faults.marker ? { gt2Native: 'other' } : {}) } });
    }
    if (request.method() === 'POST') {
      sheetWrites++;
      const body = request.postDataJSON();
      assert.ok(url.pathname.endsWith(':batchUpdate'));
      if (interrupt === 'before') {
        interrupt = undefined;
        return route.abort('failed');
      }
      const draft = requests(file, body);
      if (!draft) {
        rejectedBatches++;
        return reply({ error: { message: 'synthetic duplicate metadata, do not leak fake spreadsheet identifier' } }, 400);
      }
      files.set(id, draft);
      if (interrupt === 'after') {
        interrupt = undefined;
        return route.abort('failed');
      }
      if (heldRead && !heldRead.armed) heldRead.armed = true;
      return reply({ spreadsheetId: id, replies: body.requests.map(() => ({})) });
    }
    assert.ok(url.searchParams.get('fields').includes('data(startRow,startColumn,rowData(values(userEnteredValue))'));
    const ranges = url.searchParams.getAll('ranges');
    if (ranges.length) assert.deepEqual(ranges, ['NativeIdentity!A1:B8', 'NativeOperations!A1:E65', 'NativeFacts!A1:C257']);
    if (heldRead?.armed) {
      const wait = heldRead;
      heldRead = undefined;
      wait.entered();
      await wait.until;
    }
    const snapshot = {
      spreadsheetId: id, developerMetadata: file.metadata,
      sheets: file.sheets.map(sheet => ({
        properties: { ...sheet.properties, ...(faults.schema ? { sheetType: 'OBJECT' } : {}) },
        data: [{ rowData: sheet.values.length < sheet.properties.gridProperties.rowCount ? [...sheet.values, {}] : sheet.values }],
      })),
    };
    return reply(snapshot);
  });
}

let page;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });

async function connect(page) {
  const response = await page.goto(origin + entryPath);
  const headers = response.headers();
  assert.equal(headers['cross-origin-opener-policy'], 'same-origin-allow-popups');
  assert.equal(headers['cache-control'], 'no-store');
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
  if (hosted) {
    for (const [field, value] of Object.entries(staticHeaders)) assert.equal(headers[field], value);
    assert.doesNotMatch(headers['content-security-policy'], /\*|unsafe-(inline|eval)/);
    assert.equal(await page.evaluate(() => isSecureContext), true);
  }
  await page.getByRole('button', { name: 'Siapkan Google', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Siapkan Google', exact: true }).click();
  await page.getByRole('button', { name: 'Hubungkan Google', exact: true }).click();
  await page.locator('.connected-panel > [role="status"]').filter({ hasText: 'Akun uji terhubung' }).waitFor();
}

function status(page, value) {
  return page.locator('.connected-panel > [role="status"]').filter({ hasText: value }).waitFor();
}

function button(page, name) {
  return page.getByRole('button', { name, exact: true });
}

async function cash(page, value) {
  await page.getByTestId('cash-total').filter({ hasText: value }).waitFor();
  assert.equal(await page.getByTestId('cash-total').textContent(), value);
  assert.equal(await page.getByTestId('reconciliation').textContent(), 'Rp0');
}

async function history(page) {
  await page.getByRole('link', { name: 'Riwayat', exact: true }).filter({ visible: true }).click();
  await page.getByRole('heading', { name: 'Riwayat transaksi', level: 1 }).waitFor();
}

async function dashboard(page) {
  await page.getByRole('link', { name: 'Ringkasan', exact: true }).filter({ visible: true }).click();
  await page.getByRole('heading', { name: 'Ringkasan', level: 1 }).waitFor();
}

async function entry(page, kind, amount) {
  await button(page, 'Catat').filter({ visible: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: kind, exact: true }).check();
  await button(dialog, amount).click();
  return dialog;
}

async function downloadFrom(page, name) {
  const event = page.waitForEvent('download');
  await button(page, name).click();
  return readFile(await (await event).path());
}

try {
  const owner = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await attach(owner);
  page = await owner.newPage();
  await page.goto(origin + entryPath);
  assert.equal(external, 0);
  await connect(page);
  await button(page, 'Buat dummy baru').click();
  await status(page, 'Versi 0');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.getByRole('heading', { name: 'Siapkan saldo awal' }).waitFor();
  await button(page, 'Gunakan saldo awal contoh').click();
  assert.equal(await page.getByLabel('Operasional · saldo awal (Rp)').inputValue(), '-50.000');
  assert.equal(await page.getByLabel('Operasional · saldo awal (Rp)').getAttribute('readonly'), '');
  await button(page, 'Konfirmasi saldo awal').click();
  await status(page, 'Versi 1');
  await cash(page, 'Rp150.000');

  let dialog = await entry(page, 'Pemasukan', 'Rp12.345.678.901');
  assert.equal(await dialog.getByLabel('Nominal (Rp)').inputValue(), '12.345.678.901');
  assert.equal(await dialog.getByLabel('Nominal (Rp)').getAttribute('readonly'), '');
  await dialog.getByLabel('Nominal (Rp)').evaluate(input =>
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true })));
  assert.equal(await dialog.getByLabel('Nominal (Rp)').inputValue(), '12.345.678.901');
  let release;
  const until = new Promise(resolve => { release = resolve; });
  let entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  heldRead = { armed: false, until, entered };
  await button(dialog, 'Simpan transaksi').click();
  await Promise.race([waiting, new Promise((_, reject) => setTimeout(() => reject(Error('Missing verified readback')), 4000))]);
  await status(page, 'Menyimpan dan memverifikasi');
  assert.equal(await page.getByTestId('cash-total').textContent(), 'Rp150.000');
  release();
  await status(page, 'Versi 2');
  await cash(page, 'Rp12.345.828.901');

  await button(page, 'Tambah rekening').click();
  await page.getByRole('dialog').getByLabel('Nama rekening contoh').selectOption('Dompet contoh');
  await button(page.getByRole('dialog'), 'Buka rekening').click();
  await status(page, 'Versi 3');
  await button(page, 'Kelola rekening Dompet contoh').click();
  await page.getByRole('dialog').getByLabel('Nama rekening contoh').selectOption('Dompet uji kedua');
  await button(page.getByRole('dialog'), 'Simpan nama').click();
  await status(page, 'Versi 4');
  await button(page, 'Kelola rekening Dompet uji kedua').click();
  await button(page.getByRole('dialog'), 'Sembunyikan rekening').click();
  await status(page, 'Versi 5');
  await page.getByText('Rekening disembunyikan (1)', { exact: true }).waitFor();
  await cash(page, 'Rp12.345.828.901');

  await history(page);
  await page.getByText('Kelola kategori', { exact: true }).click();
  await button(page, 'Tambah kategori').click();
  await page.getByRole('dialog').getByLabel('Nama kategori contoh').selectOption('Kategori uji A');
  await button(page.getByRole('dialog'), 'Simpan kategori').click();
  await status(page, 'Versi 6');
  dialog = await entry(page, 'Pengeluaran', 'Rp35.000');
  await dialog.getByLabel('Kategori transaksi').selectOption({ label: 'Kategori uji A' });
  await button(dialog, 'Simpan transaksi').click();
  await status(page, 'Versi 7');

  dialog = await entry(page, 'Transfer', 'Rp100.000');
  await dialog.getByLabel('Rekening asal').selectOption({ label: 'Operasional' });
  await dialog.getByLabel('Rekening tujuan').selectOption({ label: 'Tabungan contoh' });
  await button(dialog, 'Rp2.500').click();
  await button(dialog, 'Simpan transaksi').click();
  await status(page, 'Versi 8');
  await dashboard(page);
  await cash(page, 'Rp12.345.791.401');

  await history(page);
  const income = page.locator('.native-activity > li').filter({ hasText: 'Rp12.345.678.901' });
  await button(income, 'Koreksi').click();
  dialog = page.getByRole('dialog');
  await button(dialog, 'Rp250.000').click();
  await button(dialog, 'Simpan koreksi').click();
  await status(page, 'Versi 9');
  await income.getByText('Diganti', { exact: true }).waitFor();
  const expense = page.locator('.native-activity > li').filter({ hasText: 'Rp35.000' });
  await button(expense, 'Batalkan').click();
  await button(page.getByRole('dialog'), 'Konfirmasi pembatalan').click();
  await status(page, 'Versi 10');
  await expense.getByText('Dibatalkan', { exact: true }).first().waitFor();
  await dashboard(page);
  await cash(page, 'Rp397.500');
  await button(page, 'Sesuaikan saldo Tabungan contoh').click();
  dialog = page.getByRole('dialog');
  await button(dialog, 'Rp500.000').click();
  await button(dialog, 'Tinjau perubahan').click();
  await button(dialog, 'Simpan perubahan').click();
  await status(page, 'Versi 11');
  await cash(page, 'Rp597.500');

  dialog = await entry(page, 'Pemasukan', 'Rp250.000');
  interrupt = 'before';
  await button(dialog, 'Simpan transaksi').click();
  await status(page, 'Penyimpanan dibekukan');
  await button(dialog, 'Tutup dan simpan draf').click();
  await button(page, 'Baca ulang').click();
  await status(page, 'Penyimpanan tertunda');
  await button(page, 'Coba ulang kandidat identik').click();
  await status(page, 'Versi 12');
  await cash(page, 'Rp847.500');

  dialog = await entry(page, 'Pemasukan', 'Rp250.000');
  interrupt = 'after';
  await button(dialog, 'Simpan transaksi').click();
  await status(page, 'Penyimpanan dibekukan');
  const beforeReload = sheetWrites;
  await connect(page);
  const reopen = page.getByRole('button', { name: /^Buka dummy / });
  await reopen.click();
  await status(page, 'Versi 13');
  assert.equal(sheetWrites, beforeReload);
  await cash(page, 'Rp1.097.500');

  await page.getByText('File dummy dan sesi', { exact: true }).click();
  const proof = await downloadFrom(page, 'Unduh proof perangkat');
  const backup = await downloadFrom(page, 'Unduh cadangan');
  await page.getByLabel('Verifikasi cadangan terhadap checkpoint').setInputFiles({
    name: 'synthetic-backup.json', mimeType: 'application/json', buffer: backup,
  });
  await page.getByRole('status').filter({ hasText: 'Cadangan cocok' }).waitFor();

  const secondProfile = await browser.newContext();
  await attach(secondProfile);
  const other = await secondProfile.newPage();
  await connect(other);
  await other.getByLabel('Pasangkan proof perangkat tepercaya').setInputFiles({
    name: 'synthetic-proof.json', mimeType: 'application/json', buffer: proof,
  });
  await status(other, 'Versi 13');
  await cash(other, 'Rp1.097.500');
  const preserved = JSON.parse(proof.toString());
  assert.deepEqual(Object.keys(preserved).sort(), ['datasetId', 'digest', 'fileId', 'version']);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);

  const sibling = await owner.newPage();
  await connect(sibling);
  await sibling.getByRole('button', { name: /^Buka dummy / }).click();
  await status(sibling, 'Versi 13');
  const left = await entry(page, 'Pemasukan', 'Rp250.000');
  const right = await entry(sibling, 'Pemasukan', 'Rp12.345.678.901');
  const beforeTabs = sheetWrites;
  await Promise.all([button(left, 'Simpan transaksi').click(), button(right, 'Simpan transaksi').click()]);
  await Promise.race([status(page, 'Versi 14'), status(sibling, 'Versi 14')]);
  await Promise.race([status(page, 'Penyimpanan dibekukan'), status(sibling, 'Penyimpanan dibekukan')]);
  assert.equal(sheetWrites - beforeTabs, 1);
  if (await left.isVisible()) await button(left, 'Tutup dan simpan draf').click();
  await button(page, 'Baca ulang').click();
  await status(page, 'Versi 14');

  await page.getByText('Diagnostik teknis', { exact: true }).click();
  await button(page, 'Jalankan rangkaian diagnostik').click();
  const steps = page.getByRole('list', { name: 'Hasil diagnostik' });
  await steps.getByText('Lulus · Verifikasi cadangan dan recovery', { exact: true }).waitFor();
  assert.equal(await steps.getByText(/^Lulus ·/).count(), 5);
  assert.equal(rejectedBatches, 2);
  assert.equal(driveWrites, 3);
  await steps.getByText(/Kas Rp12.345.628.901 · Selisih Rp0/).first().waitFor();

  faults.marker = true;
  await button(page, 'Jalankan rangkaian diagnostik').click();
  await steps.getByText('Gagal · Simpan dan buka ulang dari Sheets', { exact: true }).waitFor();
  assert.equal(await steps.getByText(/^Belum dijalankan ·/).count(), 4);
  faults.marker = false;

  const lookup = other.getByText('File dummy dan sesi', { exact: true });
  if (!(await lookup.evaluate(summary => summary.parentElement.open))) await lookup.click();
  for (const [fault, pattern] of Object.entries({
    share: /hanya memiliki satu pemilik/, schema: /Skema grid/, target: /File dummy unik/,
  })) {
    faults[fault] = true;
    const before = sheetWrites;
    if (!(await lookup.evaluate(summary => summary.parentElement.open))) await lookup.click();
    await other.getByRole('button', { name: /^Buka dummy / }).click();
    await other.locator('.connected-panel').getByRole('alert').filter({ hasText: pattern }).waitFor();
    assert.equal(sheetWrites, before);
    faults[fault] = false;
  }
  if (!(await lookup.evaluate(summary => summary.parentElement.open))) await lookup.click();
  await button(other, 'Putuskan sesi').click();
  await other.evaluate(() => { window.syntheticOtherAccount = true; });
  await button(other, 'Hubungkan Google').click();
  await status(other, 'Akun uji terhubung');
  await other.getByLabel('Pasangkan proof perangkat tepercaya').setInputFiles({
    name: 'synthetic-proof.json', mimeType: 'application/json', buffer: proof,
  });
  await other.getByText(/File dummy unik tidak ditemukan/).waitFor();

  const stored = await page.evaluate(() => new Promise((ok, fail) => {
    const open = indexedDB.open('gt2-connected-dummy-proof-v1', 1);
    open.onerror = fail;
    open.onsuccess = () => {
      const connection = open.result;
      const txn = connection.transaction('proofs', 'readonly');
      const get = txn.objectStore('proofs').getAll();
      get.onsuccess = () => ok(get.result);
      txn.oncomplete = () => connection.close();
    };
  }));
  assert.ok(stored.every(proof => Object.keys(proof).join(',') === 'accepted' &&
    Object.keys(proof.accepted).sort().join(',') === 'datasetId,digest,fileId,version'));
  if (hosted) {
    for (const tab of [page, sibling, other]) assert.deepEqual(await tab.evaluate(() => window.cspViolations), []);
    assert.ok(served.has('/assets/google-sans-flex.woff2'));
    assert.ok(served.has('/assets/solar.svg'));

    const guard = await owner.newPage();
    const initialRequests = external;
    const wrongOrigin = [previewAlias, insecureOrigin];
    for (const alternate of wrongOrigin) {
      await guard.goto(alternate + '/');
      await guard.getByText('Connected Alpha tidak tersedia pada alamat ini.', { exact: true }).waitFor();
      assert.equal(await button(guard, 'Siapkan Google').count(), 0);
      assert.deepEqual(await guard.evaluate(() => indexedDB.databases()), []);
    }
    await guard.goto(origin + '/index.html');
    await guard.getByText('Connected Alpha tidak tersedia pada alamat ini.', { exact: true }).waitFor();
    assert.equal(external, initialRequests, 'Wrong origin must not call GIS or the APIs.');

    const missing = await guard.goto(origin + '/rute-tidak-ada');
    assert.equal(missing.status(), 404);
    assert.equal(missing.headers()['cache-control'], 'no-store');
    await guard.getByRole('heading', { name: 'Halaman tidak ditemukan' }).waitFor();
    assert.equal(await guard.locator('script').count(), 0);
    await guard.goto(origin + '/_headers').then(response => assert.equal(response.status(), 404));

    await guard.goto(origin + '/');
    await guard.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.inlineRan = true';
      document.head.append(script);
      void fetch('https://blocked.invalid/probe').catch(() => {});
    });
    await guard.waitForFunction(() => window.cspViolations.includes('connect-src') &&
      window.cspViolations.some(directive => directive.startsWith('script-src')));
    assert.equal(await guard.evaluate(() => window.inlineRan), undefined);

    // No automatic recovery from expiration or browser storage of a new token.
    const expiring = await browser.newContext();
    await attach(expiring);
    await expiring.addInitScript(() => { window.syntheticExpiry = 0.001; });
    const expired = await expiring.newPage();
    await connect(expired);
    const calls = external;
    await button(expired, 'Buat dummy baru').click();
    await expired.getByRole('alert').filter({ hasText: 'Sesi OAuth M1 tidak aktif' }).waitFor();
    assert.equal(external, calls);
    assert.deepEqual(await expired.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
    console.log('Hosted HTTPS · header artefak, aset lokal, 404, origin salah, CSP dan sesi kedaluwarsa lulus.');
  }
  assert.deepEqual(forbidden, []);
  console.log('Connected Native Chromium (' + (hosted ? 'HTTPS terkonfigurasi' : 'localhost') +
    '), Google tiruan · ledger, K05, readback, retry, reload, pairing, pemulihan dan isolasi akun lulus.');
} catch (error) {
  if (page) console.error('Alert harness:', await page.getByRole('alert').allTextContents());
  throw error;
} finally {
  await browser.close();
}
