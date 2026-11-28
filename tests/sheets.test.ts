import { expect, test, vi } from 'vitest';
import { LabSheets } from '../src/google/sheets';

const run = '12345678-1234-1234-1234-123456789012';
const fileId = 'dummy-file-abcdef';
const header = ['ID', 'Jenis', 'Nominal Rp', 'Rekening', 'Tujuan', 'Biaya Rp'];

function mockGoogle() {
  const rows: (string | number)[][] = [];
  const named = new Set<string>();
  const file = {
    id: fileId, name: 'GT2 Lab M1 Dummy', ownedByMe: true, trashed: false,
    appProperties: { gtLab: 'gt2-m1-dummy-v1', gtRun: run }, mimeType: 'application/vnd.google-apps.spreadsheet',
  };
  const state = {
    exists: false, tabExists: false, loseCreateResponse: false, loseWriteResponse: false,
    hideInSearch: false, failNext: 0, batches: 0, creates: 0,
  };
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    if (state.failNext) {
      const status = state.failNext;
      state.failNext = 0;
      return Response.json({ error: { message: 'PRIVATE_DETAIL' } }, { status });
    }
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer mock-token' });
    expect(init?.cache).toBe('no-store');
    expect(init?.redirect).toBe('error');

    if (url.hostname === 'www.googleapis.com') {
      if (url.pathname.endsWith('/' + fileId)) return Response.json(file);
      if (init?.method === 'GET') {
        expect(url.searchParams.get('q')).toContain("'me' in owners");
        return Response.json({ files: state.exists && !state.hideInSearch ? [file] : [] });
      }
      state.creates++;
      const body = JSON.parse(String(init?.body));
      expect(body.appProperties).toEqual(file.appProperties);
      expect(body.mimeType).toBe(file.mimeType);
      state.exists = true;
      if (state.loseCreateResponse) throw new Error('lost after commit');
      return Response.json(file);
    }

    if (url.pathname.includes(':batchUpdate')) {
      state.batches++;
      const { requests } = JSON.parse(String(init?.body));
      const additions = requests.filter((op: { addNamedRange?: unknown }) => op.addNamedRange)
        .map((op: { addNamedRange: { namedRange: { namedRangeId: string } } }) => op.addNamedRange.namedRange.namedRangeId);
      if (additions.some((id: string) => named.has(id))) {
        return Response.json({ error: { message: 'duplicate' } }, { status: 400 });
      }
      for (const id of additions) named.add(id);
      for (const op of requests) {
        if (op.addSheet) state.tabExists = true;
        if (op.updateCells) {
          rows[op.updateCells.start.rowIndex] = op.updateCells.rows[0].values.map(
            (cell: { userEnteredValue: { numberValue?: number; stringValue?: string } }) =>
              cell.userEnteredValue.numberValue ?? cell.userEnteredValue.stringValue,
          );
        }
      }
      if (state.loseWriteResponse && additions.length) throw new Error('lost after commit');
      return Response.json({});
    }
    if (url.pathname.includes('/values/')) {
      expect(url.searchParams.get('valueRenderOption')).toBe('FORMULA');
      return Response.json({ values: structuredClone(rows) });
    }
    return Response.json({ sheets: state.tabExists
      ? [{ properties: { sheetId: 20261128, title: 'Transaksi Dummy M1' } }] : [] });
  });
  const controller = new AbortController();
  const session = { token: 'mock-token', expiresAt: Date.now() + 60_000 };
  return { adapter: new LabSheets(session, controller.signal, request), request, state, rows, file, session, controller };
}

test('buat file pribadi dan header, tulis, baca ulang dan buka di sesi baru', async () => {
  const { adapter, request, rows, session, controller } = mockGoogle();
  const file = await adapter.create(run);
  expect(rows).toEqual([header]);
  expect((await adapter.writeDummy(file)).inserted).toBe(3);
  const reopened = new LabSheets(session, controller.signal, request);
  expect(await reopened.open(fileId)).toEqual(file);
  expect((await reopened.read(file)).map(row => row.id)).toEqual(['m1_gaji', 'm1_transfer', 'm1_belanja']);
  expect((await reopened.writeDummy(file)).inserted).toBe(0);
  expect(rows).toHaveLength(4);
});

test('retry penulisan setelah respons hilang membaca efek pertama dan tidak mengulang batch', async () => {
  const { adapter, state, rows } = mockGoogle();
  const file = await adapter.create(run);
  state.loseWriteResponse = true;
  await expect(adapter.writeDummy(file)).rejects.toMatchObject({ code: 'retry' });
  expect((await adapter.writeDummy(file)).inserted).toBe(0);
  expect(rows).toHaveLength(4);
  expect(state.batches).toBe(2);
});

test('dua penulis dengan snapshot awal sama hanya menulis satu set', async () => {
  const { adapter, request, rows, session, controller } = mockGoogle();
  const file = await adapter.create(run);
  const second = new LabSheets(session, controller.signal, request);
  const results = await Promise.all([adapter.writeDummy(file), second.writeDummy(file)]);
  expect(results.map(result => result.inserted).sort()).toEqual([0, 3]);
  expect(rows).toHaveLength(4);
});

test('konflik isi, ID duplikat dan formula tidak ditimpa', async () => {
  const { adapter, state, rows } = mockGoogle();
  const file = await adapter.create(run);
  await adapter.writeDummy(file);
  rows[1][2] = 99;
  await expect(adapter.writeDummy(file)).rejects.toMatchObject({ code: 'conflict' });
  expect(rows[1][2]).toBe(99);
  rows[1][2] = '=990/10';
  await expect(adapter.read(file)).rejects.toMatchObject({ code: 'invalid' });
  rows[1][2] = 99;
  rows.push([...rows[1]]);
  await expect(adapter.read(file)).rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('ganda') });
  expect(state.batches).toBe(2);
});

test('file yang tidak dimiliki atau tanpa penanda tidak diakses melalui Sheets', async () => {
  const { adapter, file, request } = mockGoogle();
  file.ownedByMe = false;
  await expect(adapter.open(fileId)).rejects.toMatchObject({ code: 'access' });
  file.ownedByMe = true;
  file.appProperties.gtLab = 'other';
  await expect(adapter.open(fileId)).rejects.toMatchObject({ code: 'access' });
  expect(request).toHaveBeenCalledTimes(2);
});

test('create yang tidak pasti hanya dicari kembali, termasuk sebelum indeks Drive menemukan file', async () => {
  const { adapter, state } = mockGoogle();
  state.loseCreateResponse = true;
  await expect(adapter.create(run)).rejects.toMatchObject({ code: 'retry' });
  state.hideInSearch = true;
  await expect(adapter.create(run)).rejects.toMatchObject({ code: 'retry' });
  expect(state.creates).toBe(1);
  state.hideInSearch = false;
  expect((await adapter.create(run)).id).toBe(fileId);
  expect(state.creates).toBe(1);
});

test('expiry, token ditolak, kuota dan disconnect menghentikan akses dengan status aman', async () => {
  const { adapter, state, session, controller, request } = mockGoogle();
  session.expiresAt = Date.now() - 1;
  await expect(adapter.open(fileId)).rejects.toMatchObject({ code: 'expired' });
  expect(request).not.toHaveBeenCalled();
  session.expiresAt = Date.now() + 1000;
  state.failNext = 401;
  await expect(adapter.open(fileId)).rejects.toMatchObject({ code: 'expired' });
  state.failNext = 429;
  await expect(adapter.open(fileId)).rejects.toMatchObject({
    code: 'retry', message: expect.not.stringContaining('PRIVATE_DETAIL'),
  });
  state.failNext = 403;
  await expect(adapter.open(fileId)).rejects.toMatchObject({ code: 'access' });
  controller.abort();
  await expect(adapter.open(fileId)).rejects.toMatchObject({ name: 'AbortError' });
  expect(request).toHaveBeenCalledTimes(3);
});

test('fetch bawaan dipanggil tanpa receiver adapter seperti yang diperlukan Chromium', async () => {
  const { request, session, controller } = mockGoogle();
  vi.stubGlobal('fetch', function (this: unknown, ...args: Parameters<typeof fetch>) {
    if (this instanceof LabSheets) throw new TypeError('Illegal invocation');
    return request(...args);
  });
  try {
    const adapter = new LabSheets(session, controller.signal);
    expect((await adapter.create(run)).id).toBe(fileId);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('file dummy v0.1.0 dapat dibuka via ID atau URL tanpa penulisan maupun transaksi tambahan', async () => {
  const { adapter, request, state, rows } = mockGoogle();
  state.exists = true;
  state.tabExists = true;
  rows.push(
    header,
    ['m1_gaji', 'Pemasukan', 100_000, 'Dompet uji', '', 0],
    ['m1_transfer', 'Transfer', 70_000, 'Dompet uji', 'Tabungan uji', 2_500],
    ['m1_belanja', 'Pengeluaran', 45_000, 'Dompet uji', '', 0],
  );
  const before = structuredClone(rows);
  const oldFile = await adapter.open(fileId);
  const expected = await adapter.read(oldFile);
  const idRequests = request.mock.calls.map(([input]) => String(input));
  request.mockClear();
  const url = 'https://docs.google.com/spreadsheets/d/' + fileId + '/edit?usp=sharing#gid=0';
  const fromLink = await adapter.open(url);

  expect(fromLink).toEqual(oldFile);
  expect(await adapter.read(fromLink)).toEqual(expected);
  expect(request.mock.calls.map(([input]) => String(input))).toEqual(idRequests);
  expect((await adapter.writeDummy(fromLink)).inserted).toBe(0);
  expect(rows).toEqual(before);
  expect(state.batches).toBe(0);
  expect(state.creates).toBe(0);
  expect(request.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
});

test('tautan yang ditolak tidak memicu permintaan Google', async () => {
  const { adapter, request } = mockGoogle();
  const url = 'https://docs.google.com.example.com/spreadsheets/d/' + fileId + '/edit';
  await expect(adapter.open(url)).rejects.toMatchObject({ code: 'invalid' });
  expect(request).not.toHaveBeenCalled();
});

test('URL valid tetap harus lolos pemeriksaan kepemilikan dan penanda file', async () => {
  const { adapter, request, file } = mockGoogle();
  const url = 'https://docs.google.com/spreadsheets/d/' + fileId + '/edit';
  file.ownedByMe = false;
  await expect(adapter.open(url)).rejects.toMatchObject({ code: 'access' });
  file.ownedByMe = true;
  file.appProperties.gtLab = 'other';
  await expect(adapter.open(url)).rejects.toMatchObject({ code: 'access' });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.every(([input]) => new URL(String(input)).hostname === 'www.googleapis.com')).toBe(true);
});
