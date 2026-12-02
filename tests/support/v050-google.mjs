import assert from 'node:assert/strict';

const drive = 'https://www.googleapis.com';
const sheets = 'https://sheets.googleapis.com';
const mimeType = 'application/vnd.google-apps.spreadsheet';
const owner = 'synthetic-owner-token';
const blank = () => ({ properties: { sheetId: 0, title: 'Sheet1', sheetType: 'GRID',
  gridProperties: { rowCount: 1000, columnCount: 26 } }, rows: [] });
const response = (value, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(value) });

export function googleFixture() {
  const files = new Map();
  const requests = [];
  const faults = { before: false, after: false, malformedReply: false };
  let next = 0;
  let duplicates = 0;
  const gates = [];
  function holdNextWrites(count) {
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    gates.push({ count, wait, release });
  }

  function apply(id, file, payload) {
    const draft = structuredClone(file);
    const ids = new Set(draft.metadata.map(item => item.metadataId));
    for (const request of payload.requests) {
      assert.equal(Object.keys(request).length, 1);
      if (request.addSheet) {
        const properties = request.addSheet.properties;
        assert(!draft.sheets.some(sheet => sheet.properties.sheetId === properties.sheetId));
        draft.sheets.push({ properties: { ...properties, sheetType: 'GRID' }, rows: [] });
      } else if (request.deleteSheet) {
        draft.sheets = draft.sheets.filter(sheet => sheet.properties.sheetId !== request.deleteSheet.sheetId);
        assert(draft.sheets.length > 0, 'temporary bootstrap tab prevents removing the last tab');
      } else if (request.updateCells) {
        const { start, rows, fields } = request.updateCells;
        assert.equal(fields, 'userEnteredValue');
        const sheet = draft.sheets.find(sheet => sheet.properties.sheetId === start.sheetId);
        assert(sheet);
        rows.forEach((row, rowOffset) => {
          const i = start.rowIndex + rowOffset;
          const existing = sheet.rows[i]?.values ?? [];
          const values = existing.slice();
          row.values.forEach((cell, columnOffset) => {
            assert.deepEqual(Object.keys(cell.userEnteredValue), ['stringValue']);
            values[start.columnIndex + columnOffset] = cell;
          });
          sheet.rows[i] = { values };
        });
      } else if (request.appendCells) {
        const { sheetId, rows, fields } = request.appendCells;
        const sheet = draft.sheets.find(sheet => sheet.properties.sheetId === sheetId);
        assert(sheet);
        assert.equal(fields, 'userEnteredValue');
        assert(rows.every(row => row.values.every(cell => typeof cell.userEnteredValue?.stringValue === 'string')));
        assert(sheet.rows.length + rows.length <= sheet.properties.gridProperties.rowCount);
        sheet.rows.push(...rows);
      } else if (request.createDeveloperMetadata) {
        const value = request.createDeveloperMetadata.developerMetadata;
        if (ids.has(value.metadataId)) { duplicates++; return false; }
        ids.add(value.metadataId);
        draft.metadata.push({ ...value, location: { ...value.location, locationType: 'SPREADSHEET' } });
      } else throw Error('Unexpected Sheets request');
    }
    files.set(id, draft);
    return true;
  }

  async function handle(url, method, auth, payload) {
    const path = new URL(url);
    const isOwner = auth === 'Bearer ' + owner;
    requests.push({ origin: path.origin, path: path.pathname, method });
    assert([drive, sheets].includes(path.origin));
    if (path.origin === drive && path.pathname === '/drive/v3/files') {
      if (method === 'POST') {
        if (!isOwner) return response({}, 403);
        const id = 'v050-sheet-fixture-' + ++next;
        const { appProperties, name } = payload;
        files.set(id, { id, name, appProperties, mimeType, ownedByMe: true, isAppAuthorized: true, trashed: false,
          capabilities: { canEdit: true }, permissions: [{ type: 'user', role: 'owner' }], metadata: [], sheets: [blank()] });
        return response({ id });
      }
      const filter = path.searchParams.get('q') ?? '';
      const found = isOwner ? [...files.values()].filter(file => Object.values(file.appProperties).every(v => filter.includes(v))) : [];
      return response({ files: found.map(({ id }) => ({ id })), incompleteSearch: false });
    }
    const tail = path.pathname.split('/').at(-1);
    const id = path.pathname.endsWith('/permissions') ? path.pathname.split('/').at(-2) : tail.replace(':batchUpdate', '');
    const file = files.get(id);
    if (!isOwner || !file) return response({ secretRawError: 'raw details must not escape' }, 404);
    if (path.origin === drive) {
      return path.pathname.endsWith('/permissions')
        ? response({ permissions: file.permissions, ...(file.permissionPage ? { nextPageToken: 'page' } : {}) })
        : response({ id, mimeType, ownedByMe: file.ownedByMe, trashed: file.trashed, isAppAuthorized: file.isAppAuthorized,
          appProperties: file.appProperties, capabilities: file.capabilities, ...(file.driveId ? { driveId: file.driveId } : {}) });
    }
    if (method === 'GET') {
      assert.equal(path.searchParams.get('includeGridData'), 'true');
      return response({ spreadsheetId: id, developerMetadata: file.metadata,
        sheets: file.sheets.map(sheet => ({ properties: sheet.properties, developerMetadata: sheet.metadata,
          data: [{ rowData: [...sheet.rows, ...(sheet.rows.length < sheet.properties.gridProperties.rowCount ? [{}] : [])],
            ...(sheet.rowMetadata ? { rowMetadata: sheet.rowMetadata } : {}) }] })) });
    }
    const single = payload.requests.length === 4;
    if (single && faults.before) { faults.before = false; throw new TypeError('Injected timeout before commit'); }
    const gate = single && gates[0];
    if (gate) {
      if (--gate.count === 0) { gates.shift(); gate.release(); }
      await gate.wait;
    }
    if (!apply(id, files.get(id), payload)) return response({ duplicate: true }, 400);
    if (single && faults.after) { faults.after = false; throw new TypeError('Injected timeout after commit'); }
    if (single && faults.malformedReply) { faults.malformedReply = false; return response({ replies: [] }); }
    return response({ spreadsheetId: id, replies: payload.requests.map(() => ({})) });
  }

  const fetcher = async (url, init = {}) => {
    const result = await handle(String(url), init.method, new Headers(init.headers).get('Authorization'),
      init.body ? JSON.parse(init.body) : undefined);
    return new Response(result.body, { status: result.status, headers: { 'Content-Type': result.contentType } });
  };
  return { files, requests, faults, handle, fetcher, holdNextWrites, duplicates: () => duplicates };
}

export const testToken = owner;
