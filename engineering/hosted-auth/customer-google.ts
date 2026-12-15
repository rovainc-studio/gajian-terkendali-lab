import { archivePageFields, gridFields, hostedDiagnosticsFields, hostedTopologyFields, topologyFields } from '../layout4/sheets-proof/protocol';
import { DENSE_COLUMNS, DENSE_ROWS } from '../layout4/sheets-grid';
import { keys } from '../layout4/wire';
import { AuthError } from './security';
import { GOOGLE_PROXY, GOOGLE_TARGET_HEADER } from './google-transport';

export const drive = 'https://www.googleapis.com/drive/v3/files';
export const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
export const workbookId = /^[A-Za-z0-9_-]{15,150}$/;
export const workbookMime = 'application/vnd.google-apps.spreadsheet';
export const ownerFields = 'user(permissionId,emailAddress)';
export const fileFields = 'id,mimeType,ownedByMe,trashed,driveId,isAppAuthorized,appProperties,capabilities(canEdit)';
export const permissionsFields = 'nextPageToken,permissions(id,type,role,view,deleted)';
export const listFields = 'nextPageToken,incompleteSearch,files(id)';
export const controlFields = 'spreadsheetId,developerMetadata(metadataId,metadataKey,metadataValue,visibility,location)';
export const bootstrapFields = 'spreadsheetId,namedRanges(namedRangeId,name,range)';
export const gridTopology = 'spreadsheetId,sheets(properties(sheetId,sheetType))';
const volumeCells = 'spreadsheetId,sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue))))';
const volumeHeader = volumeCells + ',' + controlFields.slice('spreadsheetId,'.length);
const rootFields = new Set([topologyFields, hostedDiagnosticsFields, hostedTopologyFields, bootstrapFields]);
export type WorkbookKind = 'root' | 'control' | 'volume';
export type GoogleOperation = 'about' | 'list' | 'create' | 'file' | 'permissions' | 'read' | 'filter' | 'batch';

type Target = { target: string; operation: GoogleOperation; id?: string; params: URLSearchParams };

function require(valid: unknown): asserts valid {
  if (!valid) throw new AuthError(400);
}

export function googleTarget(request: Request, route: URL): Target {
  const header = request.headers.get(GOOGLE_TARGET_HEADER);
  let relative;
  if (route.pathname === GOOGLE_PROXY) {
    require(!route.search && header && header.length <= 25_350);
    try { relative = decodeURIComponent(header); } catch { throw new AuthError(400); }
    require(encodeURIComponent(relative) === header);
  } else {
    // Old clients still use this form behind Access. It shares the same operation validator.
    require(header === null);
    relative = route.pathname.slice(GOOGLE_PROXY.length) + route.search;
  }
  require(relative.length <= 8450 && /^\/(?:drive\/v3\/|v4\/spreadsheets\/)/.test(relative));
  const url = new URL(relative, route.origin);
  const { pathname: path } = url;
  require(path + url.search === relative);
  const method = request.method;
  require(url.search.length <= 8192);
  const params = url.searchParams;
  const unique = new Set(params.keys());
  require(unique.size === [...params.keys()].length);
  const only = (...names: string[]) => [...unique].every(name => names.includes(name));
  const fields = params.get('fields');
  if (path === '/drive/v3/about' && method === 'GET' && only('fields') && fields === ownerFields) {
    return { target: 'https://www.googleapis.com' + path + url.search, operation: 'about', params };
  }
  if (path === '/drive/v3/files') {
    if (method === 'POST' && only('fields') && fields === 'id') return { target: drive + '?fields=id', operation: 'create', params };
    require(method === 'GET' && only('fields', 'q', 'pageSize', 'corpora', 'spaces') &&
      fields === listFields && params.get('pageSize') === '2' && params.get('corpora') === 'user' && params.get('spaces') === 'drive');
    return { target: drive + url.search, operation: 'list', params };
  }

  const file = /^\/drive\/v3\/files\/([A-Za-z0-9_-]{15,150})(\/permissions)?$/.exec(path);
  if (file) {
    const [, id, permissions] = file;
    const shortFields = 'id,mimeType,ownedByMe,trashed,isAppAuthorized,appProperties';
    require(method === 'GET' && (permissions
      ? only('fields', 'pageSize', 'includePermissionsForView') && fields === permissionsFields &&
        params.get('pageSize') === '2' && params.get('includePermissionsForView') === 'published'
      : only('fields') && (fields === fileFields || fields === shortFields)));
    return { target: 'https://www.googleapis.com' + path + url.search, operation: permissions ? 'permissions' : 'file', id, params };
  }

  const sheet = /^\/v4\/spreadsheets\/([A-Za-z0-9_-]{15,150})(?::(getByDataFilter|batchUpdate))?$/.exec(path);
  require(sheet);
  const [, id, action] = sheet;
  const operation = action === 'batchUpdate' ? 'batch' : action === 'getByDataFilter' ? 'filter' : 'read';
  require(method === (action ? 'POST' : 'GET'));
  if (operation === 'batch') require(unique.size === 0);
  if (operation === 'filter') require(only('fields') && (fields === gridFields || fields === archivePageFields));
  if (operation === 'read') {
    require(only('fields', 'ranges', 'prettyPrint') && (!params.has('prettyPrint') || params.get('prettyPrint') === 'false'));
    const range = params.get('ranges');
    require(range ? fields === volumeHeader && range === 'A1:F1' || fields === volumeCells && volumeRange(range)
      : fields && (rootFields.has(fields) || fields === gridTopology || fields === controlFields));
  }
  return { target: 'https://sheets.googleapis.com' + path + url.search, operation, id, params };
}

function volumeRange(range: string) {
  const pair = /^A([1-9]\d{0,3}):C([1-9]\d{0,3})$/.exec(range);
  return pair && +pair[1] >= 2 && +pair[2] >= +pair[1] && +pair[2] <= 1025;
}

export async function readCustomerBody(request: Request, limit: number) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) throw new AuthError(400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  const parts: string[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > limit) throw new AuthError(400);
      parts.push(decoder.decode(part.value, { stream: true }));
    }
    return parts.join('') + decoder.decode();
  } catch {
    throw new AuthError(400);
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function parseBody(body: string) {
  try { return JSON.parse(body); } catch { throw new AuthError(400); }
}

export async function requestField(request: Request, key: string) {
  const value = parseBody(await readCustomerBody(request, 4096))?.[key];
  require(typeof value === 'string' && value.length <= 2048);
  return value;
}

const int = (value: unknown, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
const idNumber = (value: unknown) => int(value, 2_147_483_647);
const oneRow = (range: any, rows: number, columns: number) => keys(range, ['sheetId', 'startRowIndex', 'endRowIndex', 'startColumnIndex', 'endColumnIndex']) &&
  idNumber(range.sheetId) && int(range.startRowIndex, rows - 1) && range.endRowIndex === range.startRowIndex + 1 &&
  int(range.startColumnIndex, columns - 1) && int(range.endColumnIndex, columns) && range.endColumnIndex > range.startColumnIndex;
const literal = (cell: any) => keys(cell, []) || keys(cell, ['userEnteredValue']) && keys(cell.userEnteredValue, ['stringValue']) &&
  typeof cell.userEnteredValue.stringValue === 'string' && cell.userEnteredValue.stringValue.length <= 50_000;

export function sheetsRead(kind: WorkbookKind, target: Target) {
  const fields = target.params.get('fields')!;
  require(kind === 'root' ? target.operation === 'filter' || rootFields.has(fields)
    : kind === 'control' ? fields === controlFields : fields === gridTopology || fields === volumeCells || fields === volumeHeader);
}

export function gridFilters(body: any) {
  require(keys(body, ['dataFilters']) && Array.isArray(body.dataFilters) && body.dataFilters.length > 0 &&
    body.dataFilters.length <= 2048 && body.dataFilters.every((entry: any) =>
      keys(entry, ['gridRange']) && oneRow(entry.gridRange, DENSE_ROWS, DENSE_COLUMNS)));
  const sheetId: number = body.dataFilters[0].gridRange.sheetId;
  require(body.dataFilters.every((entry: any) => entry.gridRange.sheetId === sheetId));
  return sheetId;
}

export function sheetBatch(body: any, kind?: WorkbookKind, pending = false) {
  require(keys(body, ['requests']) && Array.isArray(body.requests) && body.requests.length > 0 && body.requests.length <= 2048);
  const reqs = body.requests;
  const sheetIds = new Set<number>();
  const rows = kind === 'volume' ? 1025 : DENSE_ROWS;
  const columns = kind === 'volume' ? 6 : DENSE_COLUMNS;
  let guards = 0, resize = 0, named = 0;
  for (const entry of reqs) {
    if (keys(entry, ['updateCells']) && kind !== 'control') {
      const cell = entry.updateCells;
      require(keys(cell, ['start', 'rows', 'fields']) && cell.fields === 'userEnteredValue' &&
        keys(cell.start, ['sheetId', 'rowIndex', 'columnIndex']) && idNumber(cell.start.sheetId) &&
        int(cell.start.rowIndex, rows - 1) && int(cell.start.columnIndex, columns - 1) &&
        (kind !== 'volume' || cell.start.columnIndex === 0) &&
        Array.isArray(cell.rows) && cell.rows.length === 1 && keys(cell.rows[0], ['values']) &&
        Array.isArray(cell.rows[0].values) && cell.rows[0].values.length > 0 &&
        cell.rows[0].values.length + cell.start.columnIndex <= columns && cell.rows[0].values.every(literal));
      sheetIds.add(cell.start.sheetId);
    } else if (keys(entry, ['updateSheetProperties']) && kind !== 'control') {
      const { updateSheetProperties: update } = entry;
      const p = update?.properties;
      require(keys(update, ['properties', 'fields']) && idNumber(p?.sheetId));
      const root = keys(p, ['sheetId', 'title', 'gridProperties']) && p.title === 'GT2 Layout 4 dummy' &&
        keys(p.gridProperties, ['rowCount', 'columnCount']) && p.gridProperties.rowCount === DENSE_ROWS &&
        p.gridProperties.columnCount === DENSE_COLUMNS && update.fields === 'title,gridProperties.rowCount,gridProperties.columnCount';
      const volume = keys(p, ['sheetId', 'gridProperties']) && keys(p.gridProperties, ['rowCount']) &&
        p.gridProperties.rowCount === 1025 && update.fields === 'gridProperties.rowCount';
      require(kind === 'root' ? root : kind === 'volume' ? volume : root || volume);
      sheetIds.add(p.sheetId);
      resize++;
    } else if (keys(entry, ['createDeveloperMetadata'])) {
      const create = entry.createDeveloperMetadata;
      const m = create?.developerMetadata;
      require(keys(create, ['developerMetadata']) && m && idNumber(m.metadataId) && m.metadataId > 0 &&
        m.visibility === 'PROJECT' && keys(m.location, ['spreadsheet']) && m.location.spreadsheet === true);
      const base = ['metadataId', 'metadataKey', 'visibility', 'location'];
      const root = m.metadataKey === 'g' && m.metadataId <= 1025 && keys(m, base);
      const volume = m.metadataKey === 'gt2VolumeGuard' && m.metadataId <= 1025 && (m.metadataId === 1
        ? keys(m, base) : keys(m, base) || keys(m, [...base, 'metadataValue']) &&
          typeof m.metadataValue === 'string' && /^[1-9]\d{0,4}$/.test(m.metadataValue) && +m.metadataValue <= 45_000);
      const control = m.metadataKey === 'gt2VolumeHandoff' && keys(m, [...base, 'metadataValue']) &&
        typeof m.metadataValue === 'string' && m.metadataValue.length <= 2048;
      require(kind === 'root' ? root : kind === 'volume' ? volume : kind === 'control' ? control : root || volume || control);
      guards++;
    } else if (keys(entry, ['addNamedRange']) && (!kind || kind === 'root')) {
      const add = entry.addNamedRange;
      const r = add?.namedRange;
      require(keys(add, ['namedRange']) && keys(r, ['namedRangeId', 'name', 'range']) &&
        typeof r.namedRangeId === 'string' && /^GT2RolloverBootstrap_(reserve|attempt|active)$/.test(r.namedRangeId) &&
        typeof r.name === 'string' && r.name.startsWith(r.namedRangeId + '_') && /^[a-f0-9]{64}$/.test(r.name.slice(r.namedRangeId.length + 1)) &&
        oneRow(r.range, 1, 1));
      sheetIds.add(r.range.sheetId);
      named++;
    } else throw new AuthError(400);
  }
  require(sheetIds.size <= 1 && (named ? reqs.length === 1 : guards === 1 && resize <= 1 &&
    (!resize || keys(reqs[0], ['updateSheetProperties'])) && keys(reqs.at(-1), ['createDeveloperMetadata'])));
  if (kind === 'control') require(reqs.length === 1);
  if (pending) require(kind === 'volume' && reqs.length === 3 && resize === 1 &&
    reqs[1]?.updateCells?.start?.rowIndex === 0 && reqs[2]?.createDeveloperMetadata?.developerMetadata?.metadataId === 1);
  if (kind === 'volume' && !pending) require(reqs.length === 3 && (resize === 1 || reqs[1]?.updateCells?.start?.rowIndex === 0));
  if (kind === 'root' && !named) require(sheetIds.size === 1 && (!resize || reqs.at(-1).createDeveloperMetadata.developerMetadata.metadataId === 1));
  return [...sheetIds][0];
}
