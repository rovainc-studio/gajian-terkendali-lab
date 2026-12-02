import type { GoogleSession } from '../../google/oauth';
import { isSpreadsheetId } from '../../google/spreadsheetReference';
import { check } from '../../native-preview/alpha/archive';
import { DummyApiError, normalizeWorkbook } from '../../native-preview/alpha/connected/transport';
import { bytes, keys, MAX_BATCH_BYTES, parseCanonical, same, validDigest, validId } from '../../native-preview/alpha/incremental/model';
import { FACT_HEADER, OP_HEADER, row, tabs } from '../../native-preview/alpha/incremental/sheet';
import type { Batch } from '../../native-preview/alpha/incremental/sheet';
import { readSheetText } from '../../native-preview/alpha/sheet-literals';
import { checkBinding, checkOwner, DUMMY_MARKER } from '../../native-preview/alpha/sheets/schema';
import type { Binding, Row } from '../../native-preview/alpha/sheets/schema';
import { decodeReview, reviewBatch, reviewIdentity, reviewMarker, sealReview, tipOf, verifyReview } from '../incremental-format';
import type { ReviewIntent } from '../incremental-format';
import type { ReviewTarget } from '../incremental';
import { mockVersionLimit } from '../notebook';
import { checkFoundation, connectedFixture, validateConnectedChange } from './fixture';

const drive = 'https://www.googleapis.com/drive/v3/';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const mime = 'application/vnd.google-apps.spreadsheet';
const harness = 'GT2_CONNECTED_V050_DUMMY_V1';
const fileFields = 'id,mimeType,ownedByMe,trashed,driveId,isAppAuthorized,appProperties,capabilities(canEdit)';
const gridFields = 'spreadsheetId,developerMetadata(metadataId,metadataKey,metadataValue,location,visibility),' +
  'sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)),developerMetadata(metadataId),' +
  'data(startRow,startColumn,rowData(values(userEnteredValue)),rowMetadata(developerMetadata(metadataId)),columnMetadata(developerMetadata(metadataId))))';
const grids = [
  { sheetId: tabs.NativeIdentity, title: 'NativeIdentity', rowCount: 8, columnCount: 2, last: 'B' },
  { sheetId: tabs.NativeOperations, title: 'NativeOperations', rowCount: 65, columnCount: 5, last: 'E' },
  { sheetId: tabs.NativeFacts, title: 'NativeFacts', rowCount: 257, columnCount: 3, last: 'C' },
] as const;
const properties = (datasetId: string) => ({ gt2Native: reviewMarker, gt2Harness: harness, gt2Dataset: datasetId });
type SheetResponse = Parameters<typeof normalizeWorkbook>[1];

export function checkV050Binding(binding: Binding) {
  check(keys(binding, ['fileId', 'datasetId']), 'Binding dummy v0.5.0 tidak sah.');
  checkBinding(binding);
  check(/^gt2-v050-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(binding.datasetId),
    'Dataset bukan dummy v0.5.0.');
}

export function normalizeV050Workbook(binding: Binding, response: SheetResponse) {
  const book = normalizeWorkbook(binding, response);
  check(Array.isArray(book.metadata), 'Daftar guard tidak sah.');
  const metadata = book.metadata.map(value => {
    check(value && typeof value === 'object' && 'location' in value &&
      value.location && typeof value.location === 'object', 'Lokasi guard Sheets kosong.');
    const location = value.location as { locationType?: string; spreadsheet?: boolean };
    check((keys(location, ['spreadsheet']) || keys(location, ['locationType']) || keys(location, ['spreadsheet', 'locationType'])) &&
      (location.locationType === undefined || location.locationType === 'SPREADSHEET') &&
      (location.spreadsheet === true || location.spreadsheet === undefined && location.locationType === 'SPREADSHEET'),
    'Guard harus berada di spreadsheet, bukan di tab atau baris.');
    return { ...value, location: { spreadsheet: true } };
  });
  return { ...book, metadata };
}

function queryGrid(ranges: boolean) {
  const query = new URLSearchParams({ fields: gridFields, includeGridData: 'true' });
  if (ranges) for (const grid of grids) query.append('ranges', grid.title + '!A1:' + grid.last + grid.rowCount);
  return '?' + query;
}

async function readJson(response: Response) {
  const reader = response.body?.getReader();
  check(reader, 'Respons Google tidak lengkap.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  const pieces: string[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      check(size <= 4_000_000, 'Respons terlalu besar.');
      pieces.push(decoder.decode(value, { stream: true }));
    }
    return JSON.parse(pieces.join('') + decoder.decode()) as unknown;
  } catch {
    void reader.cancel().catch(() => undefined);
    throw new Error('Respons Google tidak dapat diverifikasi.');
  } finally { reader.releaseLock(); }
}

function update(sheetId: number, rows: readonly Row[]) {
  return { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows, fields: 'userEnteredValue' } };
}

export class V050Google {
  constructor(private readonly session: GoogleSession, private readonly signal: AbortSignal,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}
  get expiresAt() { return this.session.expiresAt; }

  private async request(url: string, service: 'Drive' | 'Sheets', payload?: object) {
    check(this.session.token && Date.now() < this.session.expiresAt && !this.signal.aborted, 'Sesi OAuth M1 berakhir. Hubungkan kembali.');
    const method = payload ? 'POST' : 'GET';
    let response: Response;
    try {
      response = await this.fetcher(url, { method, cache: 'no-store', credentials: 'omit', redirect: 'error',
        referrerPolicy: 'no-referrer', signal: AbortSignal.any([this.signal, AbortSignal.timeout(20_000)]),
        headers: { Authorization: 'Bearer ' + this.session.token, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
        body: payload ? JSON.stringify(payload) : undefined,
      });
    } catch { throw new Error(service + ' tidak memberikan respons. Periksa status sebelum melanjutkan.'); }
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new DummyApiError(service, response.status, method);
    }
    return readJson(response);
  }

  private async owner(binding: Binding) {
    checkV050Binding(binding);
    const path = drive + 'files/' + binding.fileId;
    const own = await this.request(path + '?fields=' + encodeURIComponent(fileFields), 'Drive') as
      { isAppAuthorized?: boolean; appProperties?: Record<string, string> };
    check(own?.isAppAuthorized === true && same(own.appProperties ?? null, properties(binding.datasetId)),
      'File bukan dummy v0.5.0 yang dibuat oleh aplikasi ini.');
    // Reuse the existing M1 ownership, MIME, trash, drive and edit checks after checking the new marker.
    checkOwner(binding, { ...own, appProperties: { ...own.appProperties, gt2Native: DUMMY_MARKER } });
    const permissions = await this.request(path + '/permissions?pageSize=2&fields=nextPageToken%2Cpermissions(type%2Crole)', 'Drive') as
      { nextPageToken?: string; permissions?: { role?: string; type?: string }[] };
    check(!permissions?.nextPageToken && Array.isArray(permissions?.permissions) && permissions.permissions.length === 1 &&
      permissions.permissions[0]?.role === 'owner' && permissions.permissions[0].type === 'user',
    'File dummy harus privat dan hanya memiliki satu pemilik.');
  }

  private async discover(binding: Binding) {
    checkV050Binding(binding);
    const filters = Object.entries(properties(binding.datasetId)).map(([key, value]) =>
      "appProperties has { key='" + key + "' and value='" + value + "' }");
    const params = new URLSearchParams({ q: ["trashed = false", "'me' in owners", "mimeType = '" + mime + "'", ...filters].join(' and '),
      spaces: 'drive', pageSize: '2', fields: 'nextPageToken,incompleteSearch,files(id)' });
    const list = await this.request(drive + 'files?' + params, 'Drive') as
      { nextPageToken?: string; incompleteSearch?: boolean; files?: { id?: string }[] };
    check(!list?.nextPageToken && list?.incompleteSearch !== true && list?.files?.length === 1 && list.files[0].id === binding.fileId,
      'Dummy unik tidak ditemukan untuk akun ini.');
  }

  private async inspect(binding: Binding) {
    await this.owner(binding);
    const raw = await this.request(sheets + binding.fileId + queryGrid(true), 'Sheets') as SheetResponse;
    const book = normalizeV050Workbook(binding, raw);
    const verified = await decodeReview(binding, book, validateConnectedChange);
    checkFoundation(verified.entries);
    return { book, ...verified };
  }

  private async send(binding: Binding, requests: readonly object[]) {
    check(bytes(JSON.stringify({ requests })) <= MAX_BATCH_BYTES, 'Batch dummy terlalu besar.');
    const response = await this.request(sheets + binding.fileId + ':batchUpdate', 'Sheets', { requests }) as
      { spreadsheetId?: string; replies?: unknown[] };
    check(response?.spreadsheetId === binding.fileId && Array.isArray(response.replies) && response.replies.length === requests.length,
      'Respons batch belum pasti. Periksa pending.');
  }

  private target(binding: Binding): ReviewTarget {
    const pinned = Object.freeze({ ...binding });
    return {
      binding: pinned, validate: validateConnectedChange,
      read: async requested => {
        check(same(requested, pinned), 'Binding dummy tidak cocok.');
        return (await this.inspect(pinned)).book;
      },
      apply: async (batch: Batch, requested, fault) => {
        check(same(requested, pinned) && !fault, 'Batch hanya boleh menuju dummy terikat.');
        const [operation, facts] = batch.requests;
        const [seq, id, previous, digest] = operation.appendCells.rows[0].values.map(readSheetText);
        const version = Number(seq);
        check(String(version) === seq && Number.isInteger(version) && version >= 2 && version < mockVersionLimit &&
          validId(id) && validDigest(previous) && validDigest(digest), 'Head kandidat tidak sah.');
        const intent = parseCanonical(readSheetText(facts.appendCells.rows[0].values[2])) as ReviewIntent;
        const entry = await sealReview(pinned, { version: version - 1, digest: previous }, intent);
        check(intent.kind === 'change' && intent.id === id && entry.digest === digest && same(reviewBatch(entry), batch),
          'Batch bukan satu append layout 3 yang kanonis.');
        const observed = await this.inspect(pinned);
        check(version === observed.tip.version + 1 && previous === observed.tip.digest, 'Head berubah sebelum batch. Periksa kembali file.');
        await verifyReview(pinned, [...observed.entries, entry], validateConnectedChange);
        await this.send(pinned, batch.requests);
      },
    };
  }

  async open(binding: Binding) {
    const pinned = structuredClone(binding);
    await this.discover(pinned);
    await this.owner(pinned);
    return this.target(pinned);
  }

  async create() {
    const run = crypto.randomUUID();
    const datasetId = 'gt2-v050-' + run;
    const result = await this.request(drive + 'files?fields=id', 'Drive', {
      name: 'GT2 v0.5.0 · Dummy ' + run.slice(0, 8), mimeType: mime, appProperties: properties(datasetId),
    }) as { id?: string };
    check(typeof result?.id === 'string' && isSpreadsheetId(result.id), 'Drive tidak mengembalikan ID dummy yang sah.');
    const binding = { fileId: result.id, datasetId };
    await this.owner(binding);
    const blank = await this.request(sheets + binding.fileId + queryGrid(false), 'Sheets') as SheetResponse;
    const first = blank?.sheets?.[0];
    const blankId = first?.properties?.sheetId;
    check(blank?.spreadsheetId === binding.fileId && blank.sheets?.length === 1 && Number.isInteger(blankId) &&
      first?.properties?.sheetType === 'GRID' && !blank.developerMetadata?.length && !first.developerMetadata?.length &&
      !first.data?.some(range => range.rowData?.some(row => row.values?.some(cell => cell.userEnteredValue !== undefined)) ||
        range.rowMetadata?.some(item => item.developerMetadata?.length) || range.columnMetadata?.some(item => item.developerMetadata?.length)),
    'Grid baru belum kosong. Bootstrap dihentikan.');
    const entries = await connectedFixture(binding);
    const temp = blankId === 4 ? 5 : 4;
    const requests = [
      { addSheet: { properties: { sheetId: temp, title: 'GT2 Bootstrap', gridProperties: { rowCount: 1, columnCount: 1 } } } },
      { deleteSheet: { sheetId: blankId } },
      ...grids.map(({ sheetId, title, rowCount, columnCount }) => ({ addSheet: { properties: { sheetId, title, gridProperties: { rowCount, columnCount } } } })),
      { deleteSheet: { sheetId: temp } },
      update(tabs.NativeIdentity, reviewIdentity(binding, entries[0])),
      update(tabs.NativeOperations, [row(OP_HEADER)]), update(tabs.NativeFacts, [row(FACT_HEADER)]),
      ...entries.flatMap(entry => reviewBatch(entry).requests),
    ];
    await this.send(binding, requests);
    const committed = await this.inspect(binding);
    const expected = tipOf(entries.at(-1)!);
    check(same(committed.tip, expected), 'Readback bootstrap berbeda dari fixture yang disiapkan.');
    return { binding, proof: { ...binding, ...expected }, target: this.target(binding) };
  }
}
