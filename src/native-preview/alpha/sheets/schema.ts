import { DEFAULT_BUSINESS_TIME_ZONE } from '../../../../engineering/m3_1-native/business-date';
import { isOpaqueId } from '../../../../engineering/m3_1-native/finance-validation';
import { isSpreadsheetId } from '../../../google/spreadsheetReference';
import { canonicalJson, check, SCHEMA, verifyArchive } from '../archive';
import type { Archive, Revision, Witness } from '../archive';
import { readSheetText, sheetTextCell } from '../sheet-literals';
import type { SheetTextCell } from '../sheet-literals';

export const DUMMY_MARKER = 'GT2_NATIVE_ALPHA_DUMMY';
const layout = '1';
const guardKey = 'gt2.native.alpha.version';
export const limits = {
  versions: 128, factRows: 1024, chunkUnits: 20_000,
  batchBytes: 2_000_000, archiveBytes: 8_000_000, guardUnits: 30_000,
} as const;
export const nativeTabs = {
  NativeIdentity: { id: 1, columns: 2, rows: 6 },
  NativeOperations: { id: 2, columns: 6, rows: limits.versions + 1 },
  NativeFacts: { id: 3, columns: 3, rows: limits.factRows + 1 },
} as const;
type NativeTab = keyof typeof nativeTabs;
export const tabNames = Object.keys(nativeTabs) as NativeTab[];
export const operationsHeader = ['version', 'previous', 'operationId', 'kind', 'hash', 'chunks'];
export const factsHeader = ['version', 'ordinal', 'revisionJson'];
export type Binding = Readonly<{ fileId: string; datasetId: string }>;
export type BoundWitness = Readonly<{ fileId: string; witness: Witness }>;
export type Row = Readonly<{ values: readonly SheetTextCell[] }>;
export type Guard = Readonly<{
  metadataId: number; metadataKey: string; metadataValue: string;
  visibility: 'PROJECT'; location: { spreadsheet: true };
}>;
type Append = Readonly<{ appendCells: { sheetId: number; rows: readonly Row[]; fields: 'userEnteredValue' } }>;
export type Batch = Readonly<{ requests: readonly [Append, Append, { createDeveloperMetadata: { developerMetadata: Guard } }] }>;

export function checkBinding(binding: Binding) {
  check(isSpreadsheetId(binding.fileId) && isOpaqueId(binding.datasetId) && binding.datasetId.length <= 100,
    'Identitas target dummy tidak sah.');
}

export function checkWitness(binding: Binding, proof: BoundWitness | undefined): asserts proof is BoundWitness {
  check(proof?.fileId === binding.fileId && proof.witness?.datasetId === binding.datasetId,
    'Bukti independen untuk file dan dataset ini wajib tersedia.');
}

export function checkOwner(binding: Binding, response: unknown) {
  const file = response as {
    id?: string; mimeType?: string; ownedByMe?: boolean; trashed?: boolean; driveId?: string;
    appProperties?: Record<string, string>; capabilities?: { canEdit?: boolean };
  } | null;
  check(file?.id === binding.fileId && file.mimeType === 'application/vnd.google-apps.spreadsheet' &&
    file.ownedByMe === true && file.trashed === false && file.driveId === undefined &&
    file.capabilities?.canEdit === true && file.appProperties?.gt2Native === DUMMY_MARKER &&
    file.appProperties?.gt2Dataset === binding.datasetId, 'Kepemilikan, kemampuan edit, atau penanda dummy Drive tidak sah.');
}

type Sheet = {
  developerMetadata?: unknown[];
  properties?: { title?: string; sheetId?: number; sheetType?: string; gridProperties?: { rowCount?: number; columnCount?: number } };
  data?: { startRow?: number; startColumn?: number; rowData?: { values?: unknown[] }[] }[];
};

type Workbook = { spreadsheetId?: string; sheets?: Sheet[]; developerMetadata?: unknown[] };
const encoder = new TextEncoder();
export const utf8Bytes = (text: string) => encoder.encode(text).byteLength;
const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

export function checkTopology(binding: Binding, response: unknown) {
  const book = response as Workbook | null;
  check(book?.spreadsheetId === binding.fileId && Array.isArray(book.sheets) &&
    book.sheets.length === tabNames.length, 'File atau tab native-only tidak sah.');
  const sheets = book.sheets;
  for (const name of tabNames) {
    const spec = nativeTabs[name];
    const sheet = sheets.find(entry => entry?.properties?.title === name);
    const grid = sheet?.properties?.gridProperties;
    check(sheet?.properties?.sheetId === spec.id && sheet.properties.sheetType === 'GRID' &&
      grid?.rowCount === spec.rows && grid.columnCount === spec.columns, 'Layout grid native-only tidak sah.');
  }
  return sheets;
}

export function identityRows(binding: Binding) {
  return [['key', 'value'], ['marker', DUMMY_MARKER], ['layout', layout], ['archiveSchema', String(SCHEMA)],
    ['datasetId', binding.datasetId], ['businessZone', DEFAULT_BUSINESS_TIME_ZONE]];
}

function guard(binding: Binding, row: Revision, digest: string): Guard {
  check(Number.isInteger(row.version) && row.version >= 0 && row.version < limits.versions, 'Batas versi dummy terlampaui.');
  return {
    metadataId: row.version + 1, metadataKey: guardKey, visibility: 'PROJECT', location: { spreadsheet: true },
    metadataValue: canonicalJson([layout, binding.datasetId, row.version, row.id, digest]),
  };
}

function revisionChunks(raw: string) {
  const chunks: string[] = [];
  for (let start = 0; start < raw.length;) {
    let end = Math.min(start + limits.chunkUnits, raw.length);
    const boundary = raw.charCodeAt(end - 1);
    if (end < raw.length && boundary >= 0xd800 && boundary <= 0xdbff) end--;
    chunks.push(raw.slice(start, end));
    start = end;
  }
  return chunks;
}

export function guardUnits(entry: Guard) {
  // Quota counts characters in keys and values. UTF-16 units are a conservative bound.
  return entry.metadataKey.length + entry.metadataValue.length;
}

export function makeRevisionBatch(binding: Binding, row: Revision, digest: string): Batch {
  const chunks = revisionChunks(canonicalJson(row));
  const operation = [String(row.version), row.previous === null ? '-' : String(row.previous),
    row.id, row.kind, digest, String(chunks.length)];
  const facts = chunks.map((chunk, index) => [String(row.version), String(index), chunk]);
  const append = (name: NativeTab, rows: string[][]): Append => ({
    appendCells: { sheetId: nativeTabs[name].id, fields: 'userEnteredValue',
      rows: rows.map(values => ({ values: values.map(sheetTextCell) })) },
  });
  const batch = { requests: [append('NativeOperations', [operation]), append('NativeFacts', facts),
    { createDeveloperMetadata: { developerMetadata: guard(binding, row, digest) } }] } as const;
  check(facts.length <= limits.factRows && utf8Bytes(JSON.stringify(batch)) <= limits.batchBytes, 'Batch dummy melampaui batas kapasitas.');
  return batch;
}

function readRows(sheet: Sheet, name: NativeTab) {
  const spec = nativeTabs[name];
  const block = sheet.data?.[0];
  check(sheet.data?.length === 1 && block && (block.startRow ?? 0) === 0 &&
    (block.startColumn ?? 0) === 0 && Array.isArray(block.rowData) && block.rowData.length <= spec.rows,
  'Rentang grid native-only tidak lengkap.');
  const rows = [...block.rowData];
  // Sheets omits trailing empty cells and rows. Empty rows inside the history remain invalid.
  while (rows.length > 0 && !rows.at(-1)?.values?.some(cell => (cell as { userEnteredValue?: unknown } | null)?.userEnteredValue !== undefined)) rows.pop();
  return rows.map(row => {
    check(Array.isArray(row?.values) && row.values.length === spec.columns, 'Lebar baris native-only tidak sah.');
    return row.values.map(readSheetText);
  });
}

export async function decodeWorkbook(binding: Binding, response: unknown, proof: BoundWitness) {
  checkWitness(binding, proof);
  const sheets = checkTopology(binding, response);
  check(sheets.every(sheet => sheet.developerMetadata === undefined ||
    (Array.isArray(sheet.developerMetadata) && sheet.developerMetadata.length === 0)), 'Metadata di luar tingkat spreadsheet.');
  const rows = (name: NativeTab) => readRows(sheets.find(sheet => sheet.properties?.title === name)!, name);
  const identity = rows('NativeIdentity');
  const [operationHeader, ...operations] = rows('NativeOperations');
  const [factHeader, ...facts] = rows('NativeFacts');
  check(operationHeader && factHeader && same(identity, identityRows(binding)) &&
    same(operationHeader, operationsHeader) && same(factHeader, factsHeader), 'Skema atau identitas native-only tidak sah.');

  const metadata = (response as Workbook).developerMetadata;
  const expected = proof.witness.revisions;
  check(Array.isArray(expected) && operations.length > 0 && operations.length === expected.length &&
    Array.isArray(metadata) && metadata.length === operations.length, 'Kepala atau guard tidak cocok dengan bukti independen.');
  const guards = new Map<number, unknown>();
  for (const entry of metadata as Guard[]) {
    check(entry && Number.isSafeInteger(entry.metadataId) && !guards.has(entry.metadataId), 'ID guard ganda atau tidak sah.');
    guards.set(entry.metadataId, entry);
  }
  let factIndex = 0;
  let revisionBytes = 0;
  let metadataUnits = 0;
  const revisions = operations.map(([version, previous, id, kind, digest, count], index) => {
    const witnessRow = expected[index];
    check(version === String(index) && previous === (index === 0 ? '-' : String(index - 1)) &&
      witnessRow?.version === index && id === witnessRow.id && digest === witnessRow.hash,
    'Operasi berbeda dari bukti independen.');
    const chunkCount = Number(count);
    check(Number.isSafeInteger(chunkCount) && chunkCount > 0 && String(chunkCount) === count &&
      chunkCount <= facts.length - factIndex, 'Jumlah bagian fakta tidak sah.');
    const chunks: string[] = [];
    for (let part = 0; part < chunkCount; part++) {
      const fact = facts[factIndex++];
      check(fact[0] === version && fact[1] === String(part) && fact[2].length > 0 &&
        fact[2].length <= limits.chunkUnits, 'Urutan atau ukuran bagian fakta tidak sah.');
      chunks.push(fact[2]);
    }
    const raw = chunks.join('');
    revisionBytes += utf8Bytes(raw);
    check(revisionBytes <= limits.archiveBytes, 'Arsip dummy melampaui batas kapasitas.');
    const row: Revision = JSON.parse(raw);
    check(row && row.version === index && row.id === id && row.kind === kind &&
      canonicalJson(row) === raw && same(revisionChunks(raw), chunks),
    'Fakta revisi berbeda dari operasi.');
    const expectedGuard = guard(binding, row, digest);
    metadataUnits += guardUnits(expectedGuard);
    check(metadataUnits <= limits.guardUnits, 'Batas metadata dummy terlampaui.');
    const observed = guards.get(expectedGuard.metadataId) as (Omit<Guard, 'location'> & {
      location?: Guard['location'] & { locationType?: string };
    }) | undefined;
    const { locationType, ...location } = observed?.location ?? {};
    check(observed && (locationType === undefined || locationType === 'SPREADSHEET') &&
      same({ ...observed, location }, expectedGuard), 'Guard hilang atau telah diubah.');
    return row;
  });
  check(factIndex === facts.length, 'Ada fakta di luar histori operasi.');
  const raw = canonicalJson({ schema: SCHEMA, datasetId: binding.datasetId, revisions } satisfies Archive);
  check(utf8Bytes(raw) <= limits.archiveBytes, 'Arsip dummy melampaui batas kapasitas.');
  return { ...await verifyArchive(raw, proof.witness), raw, factRows: facts.length, metadataUnits };
}
