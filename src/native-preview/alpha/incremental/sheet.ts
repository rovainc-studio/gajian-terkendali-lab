import { DEFAULT_BUSINESS_TIME_ZONE } from '../../../../engineering/m3_1-native/business-date';
import { canonicalJson, check } from '../archive';
import { DUMMY_MARKER, checkBinding } from '../sheets/schema';
import type { Binding, Row } from '../sheets/schema';
import { readSheetText, sheetTextCell } from '../sheet-literals';
import {
  LAYOUT, MAX_ARCHIVE_BYTES, MAX_BATCH_BYTES, MAX_GUARDS, bytes, keys, parseCanonical, same, seal, validDigest, validId,
} from './model';
import type { Entry, Intent, Tip } from './model';
import { replay } from './replay';

export const OP_HEADER = ['version', 'operationId', 'previousDigest', 'digest', 'chunks'];
export const FACT_HEADER = ['version', 'ordinal', 'intent'];
export const CHUNK_UNITS = 20_000;
export const MAX_FACT_ROWS = 40_000;
export const tabs = { NativeIdentity: 1, NativeOperations: 2, NativeFacts: 3 } as const;
export type Guard = Readonly<{ metadataId: number; metadataKey: 'g'; visibility: 'PROJECT'; location: { spreadsheet: true } }>;
type Append = Readonly<{ appendCells: { sheetId: number; rows: readonly Row[]; fields: 'userEnteredValue' } }>;
type Head = Readonly<{ updateCells: {
  start: { sheetId: typeof tabs.NativeIdentity; rowIndex: 6; columnIndex: 1 };
  rows: readonly Row[]; fields: 'userEnteredValue';
} }>;
export type Batch = Readonly<{ requests: readonly [Append, Append, Head, { createDeveloperMetadata: { developerMetadata: Guard } }] }>;
export type Workbook = Readonly<{
  spreadsheetId: string;
  sheetIds: typeof tabs;
  identity: readonly Row[];
  operations: readonly Row[];
  facts: readonly Row[];
  metadata: readonly unknown[];
}>;

export const row = (values: readonly string[]): Row => ({ values: values.map(sheetTextCell) });
export const identity = (binding: Binding, tip: Tip): Row[] => [
  ['key', 'value'], ['marker', DUMMY_MARKER], ['layout', String(LAYOUT)], ['datasetId', binding.datasetId],
  ['businessZone', DEFAULT_BUSINESS_TIME_ZONE], ['format', 'sha256-intent-v1'],
  ['headVersion', String(tip.version)], ['headDigest', tip.digest],
].map(row);

export function compactGuard(version: number): Guard {
  check(Number.isInteger(version) && version >= 0 && version < MAX_GUARDS, 'Batas metadata dummy terlampaui.');
  return { metadataId: version + 1, metadataKey: 'g', visibility: 'PROJECT', location: { spreadsheet: true } };
}

function chunks(raw: string) {
  const result: string[] = [];
  for (let from = 0; from < raw.length;) {
    let end = Math.min(from + CHUNK_UNITS, raw.length);
    const tail = raw.charCodeAt(end - 1);
    if (end < raw.length && tail >= 0xd800 && tail <= 0xdbff) end--;
    result.push(raw.slice(from, end));
    from = end;
  }
  return result;
}

export function makeBatch(entry: Entry): Batch {
  const { intent, version, digest, previousDigest } = entry;
  const parts = chunks(canonicalJson(intent));
  const plan = { requests: [
    { appendCells: { sheetId: tabs.NativeOperations, rows: [row([
      String(version), intent.id, previousDigest ?? '-', digest, String(parts.length),
    ])], fields: 'userEnteredValue' } },
    { appendCells: { sheetId: tabs.NativeFacts,
      rows: parts.map((part, ordinal) => row([String(version), String(ordinal), part])), fields: 'userEnteredValue' } },
    { updateCells: { start: { sheetId: tabs.NativeIdentity, rowIndex: 6, columnIndex: 1 },
      rows: [row([String(version)]), row([digest])], fields: 'userEnteredValue' } },
    { createDeveloperMetadata: { developerMetadata: compactGuard(version) } },
  ] } as const;
  check(bytes(JSON.stringify(plan)) <= MAX_BATCH_BYTES, 'Batch incremental terlalu besar.');
  return plan;
}

function cells(raw: Row, count: number) {
  check(Array.isArray(raw?.values) && raw.values.length === count, 'Lebar baris layout 2 tidak sah.');
  return raw.values.map(readSheetText);
}

function checkGuards(metadata: readonly unknown[], count: number) {
  check(Array.isArray(metadata) && metadata.length === count && count <= MAX_GUARDS, 'Guard hilang, berlebih, atau melewati kuota.');
  const seen = new Set<number>();
  for (const item of metadata) {
    const guard = item as Guard & { location: Guard['location'] & { locationType?: string } };
    const { locationType, ...location } = guard?.location ?? {};
    check(Number.isInteger(guard?.metadataId) && guard.metadataId > 0 && guard.metadataId <= count &&
      !seen.has(guard.metadataId) && (locationType === undefined || locationType === 'SPREADSHEET') &&
      same({ ...guard, location }, compactGuard(guard.metadataId - 1)), 'Guard bukan rangkaian PROJECT yang utuh.');
    seen.add(guard.metadataId);
  }
}

export async function verifyChain(binding: Binding, entries: readonly Entry[]) {
  checkBinding(binding);
  check(Array.isArray(entries) && entries.length > 0 && entries.length <= MAX_GUARDS, 'Jumlah versi incremental tidak sah.');
  let size = bytes(canonicalJson({ layout: LAYOUT, ...binding, entries: [] }));
  for (let start = 0; start < entries.length; start += 128) {
    await Promise.all(entries.slice(start, start + 128).map(async (entry, offset) => {
      const version = start + offset;
      const previous = entries[version - 1];
      check(keys(entry, ['version', 'intent', 'previousDigest', 'digest']) && entry.version === version &&
        entry.previousDigest === (previous?.digest ?? null) && validDigest(entry.digest),
      'Tautan digest atau urutan versi terputus.');
      size += bytes(canonicalJson(entry)) + (version === 0 ? 0 : 1);
      check(size <= MAX_ARCHIVE_BYTES, 'Arsip incremental melampaui batas.');
      const expected = await seal(binding.datasetId, previous ?? null, entry.intent);
      check(entry.digest === expected.digest, 'Digest fakta berbeda dari operasi.');
    }));
  }
  return { ...replay(entries), entries, size, tip: tipOf(entries.at(-1)!) };
}

export const tipOf = ({ version, digest }: Entry): Tip => ({ version, digest });

export async function decodeBook(binding: Binding, book: Workbook) {
  check(book?.spreadsheetId === binding.fileId && same(book.sheetIds, tabs) &&
    Array.isArray(book.operations) && book.operations.length >= 2 && book.operations.length <= MAX_GUARDS + 1 &&
    Array.isArray(book.facts) && book.facts.length <= MAX_FACT_ROWS + 1 &&
    same(cells(book.operations[0], OP_HEADER.length), OP_HEADER) && same(cells(book.facts[0], FACT_HEADER.length), FACT_HEADER),
  'Workbook native-only atau header layout 2 tidak sah.');
  checkGuards(book.metadata, book.operations.length - 1);
  const entries: Entry[] = [];
  let fact = 1;
  let size = 0;
  for (let version = 0; version < book.operations.length - 1; version++) {
    const [sequence, id, previous, digest, count] = cells(book.operations[version + 1], OP_HEADER.length);
    const total = Number(count);
    check(sequence === String(version) && validId(id) && validDigest(digest) &&
      (previous === '-' ? version === 0 : validDigest(previous)) && Number.isInteger(total) &&
      total > 0 && String(total) === count && total <= book.facts.length - fact, 'Baris operasi tidak sah.');
    const parts = [];
    for (let ordinal = 0; ordinal < total; ordinal++) {
      const [factVersion, part, text] = cells(book.facts[fact++], FACT_HEADER.length);
      check(factVersion === sequence && part === String(ordinal) && text.length > 0 && text.length <= CHUNK_UNITS,
        'Bagian fakta hilang atau tidak berurutan.');
      parts.push(text);
    }
    const raw = parts.join('');
    size += bytes(raw);
    check(size <= MAX_ARCHIVE_BYTES && same(parts, chunks(raw)), 'Ukuran arsip atau pembagian sel tidak sah.');
    const intent = parseCanonical(raw) as Intent;
    check(intent?.id === id, 'ID fakta berbeda dari operasi.');
    entries.push({ version, previousDigest: previous === '-' ? null : previous, intent, digest });
  }
  check(fact === book.facts.length && Array.isArray(book.identity) && book.identity.length === 8 &&
    same(book.identity.map(item => cells(item, 2)), identity(binding, entries.at(-1)!).map(item => cells(item, 2))),
  'Head, binding atau jumlah fakta berbeda dari histori.');
  return { ...await verifyChain(binding, entries), factRows: fact - 1 };
}
