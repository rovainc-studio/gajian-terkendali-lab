import { isSpreadsheetId } from '../../../src/google/spreadsheetReference';
import { compactGuard } from '../../../src/native-preview/alpha/incremental/sheet';
import { readSheetText, sheetTextCell } from '../../../src/native-preview/alpha/sheet-literals';
import { checkOwner, DUMMY_MARKER } from '../../../src/native-preview/alpha/sheets/schema';
import { DENSE_COLUMNS, DENSE_ROWS, denseOffsets } from '../sheets-grid';
import type { PhysicalCell } from '../sheets-grid';
import { MARKER, check, encodeEqual, hash, keys } from '../wire';

export const CAP = { versions: 64, minutes: 60, reads: 120, writes: 45, drive: 15 } as const;
export const PILOT_VERSIONS = 512;
export const PILOT_ACTUAL_VERSIONS = 12;
export const CAPACITY_FIXTURE_VERSIONS = 514;
const HOSTED_VERSIONS = 1024;
export type WorkbookProfile = 'proof' | 'pilot-fixture' | 'pilot-actual' | 'hosted-alpha' | 'capacity-fixture';
export const maxVersion = (profile: WorkbookProfile) =>
  profile === 'proof' ? CAP.versions : profile === 'pilot-actual' ? PILOT_ACTUAL_VERSIONS :
    profile === 'capacity-fixture' ? CAPACITY_FIXTURE_VERSIONS : profile === 'hosted-alpha' ? HOSTED_VERSIONS : PILOT_VERSIONS;
const profileMarkers = {
  proof: ['GT2_LAYOUT4_SHEETS_PROOF_V1', 'dummy-sheets-'],
  'pilot-fixture': ['GT2_LAYOUT4_PILOT_FIXTURE_V1', 'dummy-pilot-'],
  'pilot-actual': ['GT2_LAYOUT4_PILOT_ACTUAL_V1', 'dummy-pilot-actual-'],
  'hosted-alpha': ['GT2_LAYOUT4_HOSTED_ALPHA_V1', 'dummy-pilot-actual-hosted-'],
  'capacity-fixture': ['GT2_LAYOUT4_CAPACITY_FIXTURE_V1', 'dummy-capacity-fixture-'],
} as const;
export const TITLE = 'GT2 Layout 4 dummy';
export const MIME = 'application/vnd.google-apps.spreadsheet';
const drive = 'https://www.googleapis.com/drive/v3/';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const fileFields = 'id,mimeType,ownedByMe,trashed,driveId,isAppAuthorized,appProperties,capabilities(canEdit)';
export const gridFields = 'spreadsheetId,developerMetadata(metadataId,metadataKey,metadataValue,visibility,location),' +
  'sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))';
export const archivePageFields = gridFields.replace('developerMetadata(metadataId,metadataKey,metadataValue,visibility,location),', '');
export const topologyFields = 'spreadsheetId,developerMetadata(metadataId),sheets(properties(sheetId,sheetType))';
export const hostedTopologyFields = 'spreadsheetId,sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)))';

export const hostedDiagnosticsFields = hostedTopologyFields +
  ',developerMetadata(metadataId,metadataKey,visibility,location)';

export class SheetsWorkbookError extends Error {
  constructor(readonly code: 'GT2-BOOK' | 'GT2-TAB' | 'GT2-SIZE' | 'GT2-GUARD' | 'GT2-RANGE' | 'GT2-SEARCH' | 'GT2-DUPLICATE',
    message: string, readonly detail?: string) { super(message); }
}

type HostedTopology = {
  title?: string;
  tabCount: number;
  rows?: number;
  columns?: number;
  type?: string;
  guards: 'unavailable' | 'absent' | 'expected-shape' | 'unexpected';
};

export class HostedWorkbookError extends SheetsWorkbookError {
  constructor(error: SheetsWorkbookError, fileId: string, readonly topology?: HostedTopology) {
    super(error.code, error.message, error.detail);
    this.workbookUrl = 'https://docs.google.com/spreadsheets/d/' + checkedFileId(fileId) + '/edit';
  }

  readonly workbookUrl: string;
}

export type Channel = 'drive' | 'reads' | 'writes';
export type Call = Readonly<{ channel: Channel; url: string; body?: string }>;
export type Send = (call: Call) => Promise<unknown>;

export function validRun(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

export const appProperties = (run: string, profile: WorkbookProfile = 'proof'): {
  gt2Native: string; gt2Harness: string; gt2Dataset: string;
} => ({
  gt2Native: MARKER, gt2Harness: profileMarkers[profile][0], gt2Dataset: profileMarkers[profile][1] + run,
});

export const fileCreate = (run: string, profile: WorkbookProfile = 'proof'): Call => {
  check(validRun(run), 'ID run dummy tidak sah.');
  return { channel: 'drive', url: drive + 'files?fields=id',
    body: JSON.stringify({ name: profile === 'hosted-alpha' ? 'Gajian Terkendali Alpha' : TITLE, mimeType: MIME, appProperties: appProperties(run, profile) }) };
};

export function checkedFileId(value: unknown): string {
  check(typeof value === 'string' && isSpreadsheetId(value), 'ID workbook dummy tidak sah.');
  return value;
}

export async function googleOwner(send: Send) {
  const own = await send({ channel: 'drive', url: drive + 'about?fields=user(permissionId,emailAddress)' }) as
    { user?: { permissionId?: unknown; emailAddress?: unknown } };
  const ownerId = own?.user?.permissionId, email = own?.user?.emailAddress;
  check(typeof ownerId === 'string' && ownerId.length > 0 && ownerId.length <= 256 &&
    typeof email === 'string' && email.trim().length > 0, 'Identitas akun Google tidak dapat diverifikasi.');
  return { ownerId, account: hash(email.trim().toLowerCase()), email: email.trim() };
}

export async function verifiedOwner(send: Send, approvedOwner: string) {
  const { ownerId, account } = await googleOwner(send);
  check(account === approvedOwner, 'Akun Google berbeda dari akun uji yang disetujui.');
  return ownerId;
}

export async function findHostedWorkbook(send: Send, run: string) {
  check(validRun(run), 'ID workbook tidak sah.');
  const properties = appProperties(run, 'hosted-alpha');
  const query = new URLSearchParams({
    q: "trashed = false and 'me' in owners and mimeType = '" + MIME + "' and " +
      Object.entries(properties).map(([key, value]) => "appProperties has { key='" + key + "' and value='" + value + "' }").join(' and '),
    fields: 'nextPageToken,incompleteSearch,files(id)', pageSize: '2', corpora: 'user', spaces: 'drive',
  });
  const result = await send({ channel: 'drive', url: drive + 'files?' + query }) as
    { files?: { id?: string }[]; nextPageToken?: string; incompleteSearch?: boolean };
  if (result?.incompleteSearch === true || result?.nextPageToken || !Array.isArray(result?.files)) {
    throw new SheetsWorkbookError('GT2-SEARCH', 'Pencarian workbook belum lengkap.');
  }
  if (result.files.length > 1) throw new SheetsWorkbookError('GT2-DUPLICATE', 'Ditemukan lebih dari satu workbook GT2.');
  return result.files.length === 1 ? checkedFileId(result.files[0]?.id) : undefined;
}

export async function ownerBinding(send: Send, fileId: string, run: string, approvedOwner: string, profile: WorkbookProfile = 'proof',
  authenticated?: Awaited<ReturnType<typeof googleOwner>>) {
  check(validRun(run), 'ID run dummy tidak sah.');
  const path = drive + 'files/' + checkedFileId(fileId);
  const { ownerId, account } = authenticated ?? await googleOwner(send);
  check(account === approvedOwner, 'Akun Google berbeda dari akun uji yang disetujui.');
  const file = await send({ channel: 'drive', url: path + '?fields=' + encodeURIComponent(fileFields) }) as
    { appProperties?: Record<string, string>; isAppAuthorized?: boolean };
  const properties = appProperties(run, profile);
  check(file?.isAppAuthorized === true && encodeEqual(file.appProperties ?? null, properties), 'Workbook bukan dummy yang diotorisasi aplikasi ini.');
  checkOwner({ fileId, datasetId: properties.gt2Dataset }, { ...file, appProperties: { ...properties, gt2Native: DUMMY_MARKER } });
  await verifyPrivateOwner(send, fileId, id => id === ownerId);
  return Object.freeze({ marker: MARKER, fileId: 'dummy-file-' + hash(fileId), datasetId: properties.gt2Dataset,
    ownerId: 'dummy-owner-' + hash(ownerId) });
}


export async function verifyPrivateOwner(send: Send, fileId: string, matches: (ownerId: string) => boolean) {
  const path = drive + 'files/' + checkedFileId(fileId);
  const page = await send({ channel: 'drive', url: path + '/permissions?' + new URLSearchParams({
    pageSize: '2', includePermissionsForView: 'published', fields: 'nextPageToken,permissions(id,type,role,view,deleted)',
  }) }) as { nextPageToken?: string; permissions?: { id?: string; role?: string; type?: string; view?: string; deleted?: boolean }[] };
  const permissions = page?.permissions;
  check(!page?.nextPageToken && Array.isArray(permissions) && permissions.length === 1 && typeof permissions[0]?.id === 'string' && matches(permissions[0].id) &&
    permissions[0].type === 'user' && permissions[0].role === 'owner' && permissions[0].view === undefined &&
    permissions[0].deleted !== true, 'Workbook dummy harus privat dengan satu pemilik yang sama.');
}

export function topology(fileId: string, fields = topologyFields): Call {
  return { channel: 'reads', url: sheets + checkedFileId(fileId) + '?fields=' + encodeURIComponent(fields) };
}

export function seedSheet(fileId: string, result: unknown): number {
  const book = result as { spreadsheetId?: string; developerMetadata?: unknown[]; sheets?: { properties?: { sheetId?: number; sheetType?: string } }[] };
  const props = book?.sheets?.[0]?.properties;
  check(book?.spreadsheetId === fileId && Array.isArray(book.sheets) && book.sheets.length === 1 &&
    (book.developerMetadata === undefined || Array.isArray(book.developerMetadata) && book.developerMetadata.length === 0) &&
    props?.sheetType === 'GRID' && Number.isSafeInteger(props.sheetId) && props.sheetId! >= 0,
  'Workbook baru belum memiliki topologi dummy yang diharapkan.');
  return props.sheetId!;
}

type GridRange = Readonly<{ sheetId: number; startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number }>;

function rowRuns(offsets: readonly number[]) {
  const runs: number[][] = [];
  for (const offset of offsets) {
    const last = runs.at(-1);
    if (last && offset === last.at(-1)! + 1 && offset % DENSE_COLUMNS !== 0) last.push(offset);
    else runs.push([offset]);
  }
  return runs;
}

export function readRequest(fileId: string, sheetId: number, addresses: readonly string[], includeMetadata = true) {
  const ranges: GridRange[] = rowRuns(denseOffsets(addresses)).map(run => ({
    sheetId, startRowIndex: Math.floor(run[0] / DENSE_COLUMNS), endRowIndex: Math.floor(run[0] / DENSE_COLUMNS) + 1,
    startColumnIndex: run[0] % DENSE_COLUMNS, endColumnIndex: run.at(-1)! % DENSE_COLUMNS + 1,
  }));
  check(ranges.length > 0 && ranges.length <= 2048, 'Jumlah rentang dummy melampaui batas.');
  const call: Call = { channel: 'reads', url: sheets + checkedFileId(fileId) + ':getByDataFilter?fields=' + encodeURIComponent(includeMetadata ? gridFields : archivePageFields),
    body: JSON.stringify({ dataFilters: ranges.map(gridRange => ({ gridRange })) }) };
  return { ranges, call };
}

type GridBlock = { startRow?: number; startColumn?: number; rowData?: { values?: unknown[] }[] };
type SheetData = { properties?: { sheetId?: number; title?: string; sheetType?: string; gridProperties?: { rowCount?: number; columnCount?: number } }; data?: GridBlock[] };
type Book = { spreadsheetId?: string; sheets?: SheetData[]; developerMetadata?: unknown[] };

export function diagnoseHostedTopology(fileId: string, raw: unknown, metadataRead = false): HostedTopology | undefined {
  const book = raw as Book;
  if (book?.spreadsheetId !== fileId || !Array.isArray(book.sheets)) return;
  const props = book.sheets.length === 1 ? book.sheets[0]?.properties : undefined;
  const metadata = book.developerMetadata;
  let guards: HostedTopology['guards'] = 'unavailable';
  if (metadataRead) {
    if (metadata === undefined || Array.isArray(metadata) && metadata.length === 0) {
      guards = 'absent';
    } else if (Array.isArray(metadata)) {
      try {
        // The count checks only metadata shape. No head or journal has been read here.
        verifyGuards(metadata, metadata.length - 1, 'hosted-alpha');
        guards = 'expected-shape';
      } catch {
        guards = 'unexpected';
      }
    } else {
      guards = 'unexpected';
    }
  }
  return {
    tabCount: book.sheets.length,
    title: typeof props?.title === 'string' ? props.title.slice(0, 100) : undefined,
    rows: Number.isSafeInteger(props?.gridProperties?.rowCount) ? props?.gridProperties?.rowCount : undefined,
    columns: Number.isSafeInteger(props?.gridProperties?.columnCount) ? props?.gridProperties?.columnCount : undefined,
    type: props?.sheetType === 'GRID' || props?.sheetType === 'OBJECT' || props?.sheetType === 'DATA_SOURCE'
      ? props.sheetType : undefined,
    guards,
  };
}

export function workbookGrid(fileId: string, raw: unknown, sheetId?: number) {
  const book = raw as Book;
  if (book?.spreadsheetId !== fileId) throw new SheetsWorkbookError('GT2-BOOK', 'ID spreadsheet hasil Sheets berbeda.');
  if (!Array.isArray(book.sheets) || book.sheets.length !== 1) {
    throw new SheetsWorkbookError('GT2-TAB', 'Jumlah tab hasil Sheets berbeda.', 'JUMLAH');
  }
  const sheet = book.sheets[0];
  const props = sheet?.properties;
  if (typeof props?.sheetId !== 'number' || !Number.isSafeInteger(props.sheetId) || props.sheetId < 0 ||
    (sheetId !== undefined && props.sheetId !== sheetId)) {
    throw new SheetsWorkbookError('GT2-TAB', 'ID tab hasil Sheets berbeda.', 'ID');
  }
  if (props.title !== TITLE) throw new SheetsWorkbookError('GT2-TAB', 'Nama tab hasil Sheets berbeda.', 'NAMA');
  if (props.sheetType !== 'GRID') throw new SheetsWorkbookError('GT2-TAB', 'Tipe tab hasil Sheets berbeda.', 'TIPE');
  if (props.gridProperties?.rowCount !== DENSE_ROWS) {
    throw new SheetsWorkbookError('GT2-SIZE', 'Jumlah baris hasil Sheets berbeda.', 'BARIS');
  }
  if (props.gridProperties.columnCount !== DENSE_COLUMNS) {
    throw new SheetsWorkbookError('GT2-SIZE', 'Jumlah kolom hasil Sheets berbeda.', 'KOLOM');
  }
  return { book, data: sheet.data, sheetId: props.sheetId };
}

export function decodeGrid(fileId: string, sheetId: number, ranges: readonly GridRange[], raw: unknown, includeMetadata = true) {
  const { book, data: blocks } = workbookGrid(fileId, raw, sheetId);
  if (includeMetadata ? !Array.isArray(book.developerMetadata) : book.developerMetadata !== undefined) {
    throw new SheetsWorkbookError('GT2-GUARD', 'Metadata hasil Sheets tidak sesuai permintaan.', 'RESPONS');
  }
  if (!Array.isArray(blocks) || blocks.length !== ranges.length) {
    throw new SheetsWorkbookError('GT2-RANGE', 'Jumlah rentang hasil Sheets berbeda dari permintaan.', 'JUMLAH');
  }
  const pending = new Map(ranges.map(range => [range.startRowIndex * DENSE_COLUMNS + range.startColumnIndex, range]));
  const cells = new Map<number, string | null>();
  for (const block of blocks) {
    const row = block?.startRow === undefined ? 0 : block.startRow;
    const col = block?.startColumn === undefined ? 0 : block.startColumn;
    const offset = row * DENSE_COLUMNS + col;
    const range = pending.get(offset);
    if (!block || !Number.isSafeInteger(row) || !Number.isSafeInteger(col) || !range || row !== range.startRowIndex ||
      col !== range.startColumnIndex) throw new SheetsWorkbookError('GT2-RANGE', 'Offset rentang Sheets tidak cocok atau muncul dua kali.', 'POSISI');
    pending.delete(offset);
    const data = block.rowData === undefined ? [] : block.rowData;
    if (!Array.isArray(data) || data.length > 1 || (data.length && (!data[0] || typeof data[0] !== 'object'))) {
      throw new SheetsWorkbookError('GT2-RANGE', 'Baris rentang Sheets tidak sesuai permintaan.', 'BARIS');
    }
    const values = data[0]?.values === undefined ? [] : data[0].values;
    const width = range.endColumnIndex - range.startColumnIndex;
    if (!Array.isArray(values) || values.length > width) {
      throw new SheetsWorkbookError('GT2-RANGE', 'Kolom rentang Sheets tidak sesuai permintaan.', 'KOLOM');
    }
    for (let i = 0; i < width; i++) {
      const cell = values[i];
      cells.set(offset + i, i >= values.length || keys(cell, []) ? null : readSheetText(cell));
    }
  }
  if (pending.size !== 0) throw new SheetsWorkbookError('GT2-RANGE', 'Rentang Sheets hilang.', 'HILANG');
  return { cells, metadata: book.developerMetadata ?? [] };
}

export function metadataGuard(version: number, profile: WorkbookProfile = 'proof') {
  check(Number.isInteger(version) && version >= 0 && version <= maxVersion(profile), 'Batas ' + maxVersion(profile) + ' mutasi dummy tercapai.');
  return { createDeveloperMetadata: { developerMetadata: compactGuard(version) } };
}

export function verifyGuards(metadata: unknown[], version: number, profile: WorkbookProfile = 'proof') {
  if (!Number.isInteger(version) || version < 0 || version > maxVersion(profile) || metadata.length !== version + 1) {
    throw new SheetsWorkbookError('GT2-GUARD', 'Jumlah guard Sheet berbeda dari head.', 'JUMLAH');
  }
  const seen = new Set<number>();
  for (const item of metadata) {
    const guard = item as { metadataId?: number; metadataKey?: string; visibility?: string; location?: { spreadsheet?: boolean; locationType?: string } };
    const location = guard?.location;
    if (!(keys(guard, ['metadataId', 'metadataKey', 'visibility', 'location']) &&
      Number.isInteger(guard.metadataId) && guard.metadataId! >= 1 && guard.metadataId! <= version + 1 &&
      !seen.has(guard.metadataId!) && guard.metadataKey === 'g' && guard.visibility === 'PROJECT' && location &&
      (keys(location, ['spreadsheet']) || keys(location, ['locationType']) || keys(location, ['spreadsheet', 'locationType'])) &&
      (location.locationType === undefined || location.locationType === 'SPREADSHEET') &&
      (location.spreadsheet === true || location.spreadsheet === undefined && location.locationType === 'SPREADSHEET'))) {
      throw new SheetsWorkbookError('GT2-GUARD', 'Guard metadata bukan guard PROJECT unik di tingkat spreadsheet.', 'ISI');
    }
    seen.add(guard.metadataId!);
  }
}

export function updateCells(sheetId: number, cells: readonly PhysicalCell[]) {
  const offsets = new Map(cells);
  check(offsets.size === cells.length, 'Batch menulis offset fisik ganda.');
  return rowRuns([...offsets.keys()].sort((a, b) => a - b)).map(run => ({
    updateCells: { start: { sheetId, rowIndex: Math.floor(run[0] / DENSE_COLUMNS), columnIndex: run[0] % DENSE_COLUMNS },
      rows: [{ values: run.map(offset => {
        const value = offsets.get(offset);
        return value === null ? {} : sheetTextCell(value!);
      }) }], fields: 'userEnteredValue' },
  }));
}

export function batchCall(fileId: string, requests: readonly object[]): Call {
  return { channel: 'writes', url: sheets + checkedFileId(fileId) + ':batchUpdate', body: JSON.stringify({ requests }) };
}
