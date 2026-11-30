import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

const tools = createRequire(resolve(process.env.GT_BROWSER_TOOLS ?? '.', 'package.json'));
const { chromium } = tools('playwright-core');
const origin = 'http://localhost:5173';
const google = new Set(['https://accounts.google.com', 'https://www.googleapis.com', 'https://sheets.googleapis.com']);
const drive = 'https://www.googleapis.com';
const files = new Map();
const faults = { marker: false, share: false, schema: false, target: false };
let sheetWrites = 0;
let driveWrites = 0;
let rejectedBatches = 0;
let external = 0;
const forbidden = [];

const gis = `window.google = { accounts: { oauth2: { initTokenClient(config) {
  if (config.scope !== 'https://www.googleapis.com/auth/drive.file' || config.include_granted_scopes !== false)
    throw Error('scope mismatch');
  return { requestAccessToken() { config.callback({
    scope: config.scope, expires_in: 3600, access_token: window.syntheticOtherAccount ? 'fake-other' : 'fake-owner'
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
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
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
      const draft = requests(file, body);
      if (!draft) {
        rejectedBatches++;
        return reply({ error: { message: 'synthetic duplicate metadata, do not leak fake spreadsheet identifier' } }, 400);
      }
      files.set(id, draft);
      return reply({ spreadsheetId: id, replies: body.requests.map(() => ({})) });
    }
    assert.ok(url.searchParams.get('fields').includes('data(startRow,startColumn,rowData(values(userEnteredValue))'));
    const ranges = url.searchParams.getAll('ranges');
    if (ranges.length) assert.deepEqual(ranges, ['NativeIdentity!A1:B8', 'NativeOperations!A1:E65', 'NativeFacts!A1:C257']);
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
try {
  const owner = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await attach(owner);
  page = await owner.newPage();
  const tab = name => page.getByRole('button', { name, exact: true });
  const live = () => page.getByRole('status');
  const status = async pattern => live().filter({ hasText: pattern }).waitFor();
  const checkAlert = async pattern => page.getByRole('alert').filter({ hasText: pattern }).waitFor();
  const open = async () => {
    const response = await page.goto(origin + '/connected-alpha.html');
    const headers = response.headers();
    assert.equal(headers['cross-origin-opener-policy'], 'same-origin-allow-popups');
    assert.equal(headers['cache-control'], 'no-store');
    assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
    await tab('Siapkan Google').waitFor();
  };
  const connect = async () => {
    await tab('Siapkan Google').click();
    await tab('Hubungkan Google').click();
    await status(/Akun uji terhubung/);
  };
  const reopen = async () => {
    await page.getByRole('button', { name: /^Buka dummy / }).click();
    await status(/Head terbaca/);
  };

  await open();
  assert.equal(external, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await connect();
  await tab('Buat dummy baru').click();
  await status(/Head terbaca/);
  const summary = page.getByRole('region', { name: 'Dummy aktif' });
  await summary.getByText(/Versi 1 .*Rp-50000.*Selisih Rp0/).waitFor();
  await tab('Simpan pemasukan uji').click();
  await status(/Pemasukan sintetis tersimpan/);
  await summary.getByText(/Versi 2 .*12345628901/).waitFor();
  await open();
  await connect();
  await reopen();
  await summary.getByText(/Versi 2 .*12345628901/).waitFor();
  await tab('Koreksi transaksi uji').click();
  await status(/Koreksi K05/);
  await summary.getByText(/Versi 3 .*Rp200000.*1 operasi audit/).waitFor();

  await tab('Uji putus sebelum kirim').click();
  await checkAlert(/sebelum POST/);
  await open();
  await connect();
  await page.getByRole('button', { name: /^Buka dummy / }).click();
  await status(/Pending belum terlihat/);
  assert.equal(await tab('Simpan pemasukan uji').isDisabled(), true);
  await tab('Coba ulang pending identik').click();
  await status(/Retry identik/);

  await tab('Uji respons hilang sesudah kirim').click();
  await checkAlert(/Respons sengaja diabaikan/);
  await open();
  await connect();
  await reopen();
  await summary.getByText(/Versi 5 .*Selisih Rp0/).waitFor();
  const persisted = await page.evaluate(() => new Promise((ok, fail) => {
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
  assert.equal(persisted.length, 1);
  assert.deepEqual(Object.keys(persisted[0]), ['accepted']);
  assert.deepEqual(Object.keys(persisted[0].accepted).sort(), ['datasetId', 'digest', 'fileId', 'version']);
  const storage = await page.evaluate(() => [localStorage.length, sessionStorage.length]);
  assert.deepEqual(storage, [0, 0]);

  await tab('Balap dua klien Google').click();
  await status(/Dua POST satu head/);
  assert.equal(rejectedBatches, 2);
  const backupEvent = page.waitForEvent('download');
  await tab('Unduh cadangan').click();
  const backup = await readFile(await (await backupEvent).path());
  await page.getByLabel('Verifikasi cadangan terhadap checkpoint').setInputFiles({
    name: 'synthetic-backup.json', mimeType: 'application/json', buffer: backup,
  });
  await status(/Cadangan cocok dengan checkpoint/);
  const workbook = [...files.values()][0];
  assert.ok(workbook.sheets[2].values.some(row =>
    row.values?.some(cell => cell.userEnteredValue.stringValue.includes('=1+1'))));
  const download = page.waitForEvent('download');
  await tab('Unduh proof perangkat').click();
  const proof = await readFile(await (await download).path());

  const other = await browser.newContext();
  await attach(other);
  const second = await other.newPage();
  await second.goto(origin + '/connected-alpha.html');
  await second.getByRole('button', { name: 'Siapkan Google' }).click();
  await second.getByRole('button', { name: 'Hubungkan Google' }).click();
  await second.getByRole('status').filter({ hasText: /Akun uji terhubung/ }).waitFor();
  await second.getByLabel('Pasangkan dari proof perangkat tepercaya').setInputFiles({
    name: 'synthetic-proof.json', mimeType: 'application/json', buffer: proof,
  });
  await second.getByRole('status').filter({ hasText: /Head terbaca/ }).waitFor();
  await tab('Siapkan kandidat A').click();
  await second.getByRole('button', { name: 'Siapkan kandidat B' }).click();
  const beforeSeparate = sheetWrites;
  await Promise.all([tab('Kirim kandidat').click(), second.getByRole('button', { name: 'Kirim kandidat' }).click()]);
  await tab('Baca ulang').click();
  await second.getByRole('button', { name: 'Baca ulang' }).click();
  await Promise.all([status(/Head terbaca|Perangkat lain menang/),
    second.getByRole('status').filter({ hasText: /Head terbaca|Perangkat lain menang/ }).waitFor()]);
  assert.equal(sheetWrites - beforeSeparate, 2);
  const [left, right] = await Promise.all([live().textContent(), second.getByRole('status').textContent()]);
  assert.equal([left, right].filter(message => message.includes('Perangkat lain menang')).length, 1);
  const losePage = left.includes('Perangkat lain menang') ? page : second;
  await losePage.getByRole('button', { name: 'Terima head yang ditampilkan' }).click();
  await losePage.getByRole('status').filter({ hasText: /Head terbaca/ }).waitFor();

  const sibling = await owner.newPage();
  await sibling.goto(origin + '/connected-alpha.html');
  await sibling.getByRole('button', { name: 'Siapkan Google' }).click();
  await sibling.getByRole('button', { name: 'Hubungkan Google' }).click();
  await sibling.getByRole('button', { name: /^Buka dummy / }).click();
  await sibling.getByRole('status').filter({ hasText: /Head terbaca/ }).waitFor();
  await tab('Siapkan kandidat A').click();
  await sibling.getByRole('button', { name: 'Siapkan kandidat B' }).click();
  const beforeTabs = sheetWrites;
  await Promise.all([tab('Kirim kandidat').click(), sibling.getByRole('button', { name: 'Kirim kandidat' }).click()]);
  await Promise.race([
    page.getByRole('alert').filter({ hasText: /Checkpoint tab lain/ }).waitFor(),
    sibling.getByRole('alert').filter({ hasText: /Checkpoint tab lain/ }).waitFor(),
  ]);
  await Promise.race([status(/Kandidat terverifikasi/),
    sibling.getByRole('status').filter({ hasText: /Kandidat terverifikasi/ }).waitFor()]);
  assert.equal(sheetWrites - beforeTabs, 1);

  await tab('Uji recovery pada dummy terpisah').click();
  await status(/rollback server ditolak oleh checkpoint/);
  assert.equal(driveWrites, 2);
  for (const [fault, regex] of Object.entries({
    marker: /penanda dummy Drive/, share: /hanya memiliki satu pemilik/, schema: /Skema grid/, target: /File dummy unik/,
  })) {
    faults[fault] = true;
    const before = sheetWrites;
    await page.getByRole('button', { name: /^Buka dummy / }).click();
    await checkAlert(regex);
    assert.equal(sheetWrites, before);
    faults[fault] = false;
  }

  await tab('Putuskan sesi').click();
  await page.evaluate(() => { window.syntheticOtherAccount = true; });
  await tab('Hubungkan Google').click();
  await status(/Akun uji terhubung/);
  await page.getByRole('button', { name: /^Buka dummy / }).click();
  await checkAlert(/File dummy unik/);
  assert.deepEqual(forbidden, []);
  console.log('Connected Chromium, transport Google tiruan · OAuth drive.file, simpan, reload, K05, pending, dua konteks, CAS tab, backup/rollback, isolasi lulus.');
} catch (error) {
  if (page) console.error('Alert harness:', await page.getByRole('alert').allTextContents());
  throw error;
} finally {
  await browser.close();
}
