import { LIMIT, bytes, check, hash, validId } from './wire';

export type StoredCell = readonly [key: string, value: string | null];
export type PhysicalCell = readonly [offset: number, value: string | null];

export interface WorkbookGrid {
  get(key: string): string | null;
  prepare(writes: readonly StoredCell[]): { publish(): void; physical?: readonly PhysicalCell[] };
  meterRead?(keys: readonly string[], staged?: readonly PhysicalCell[]): { requestBytes: number; response: string; addressed: number; get(key: string): string | null };
  meterWrite?(writes: readonly PhysicalCell[], preconditions: readonly string[]): { payload: string; addressed: number };
  stats?(): object;
}

export class LogicalGrid implements WorkbookGrid {
  private readonly data = new Map<string, string>();
  get(key: string) { return this.data.get(key) ?? null; }
  prepare(writes: readonly StoredCell[]) {
    return { publish: () => {
      for (const [key, value] of writes) {
        if (value === null) this.data.delete(key);
        else this.data.set(key, value);
      }
    } };
  }

  stats() {
    let cells = 0, cellBytes = 0;
    for (const [key, value] of this.data) {
      if (!/^(ib|ih|t)\//.test(key)) continue;
      cells++;
      cellBytes += bytes(value);
    }
    return { cells, cellBytes };
  }
}

const BUCKETS = 65_536;
const BUCKET_ENTRIES = 8;
const CHUNK = 24_000;
const CELL_CHARACTERS = 50_000;
const INDEX_START = 8;
const JOURNAL_START = INDEX_START + 4096 + 8192;
const GUARD_START = JOURNAL_START + LIMIT.versions - 1;
const ROTATION_START = GUARD_START + LIMIT.versions;
const TIMELINE_START = ROTATION_START + LIMIT.versions;
export const DENSE_COLUMNS = 8;
const COLUMNS = DENSE_COLUMNS;
export const DENSE_ROWS = Math.ceil((TIMELINE_START + BUCKETS) / COLUMNS);

const ROWS = DENSE_ROWS;

function number(part: string, min: number, limit: number) {
  const value = Number(part);
  check(Number.isSafeInteger(value) && String(value) === part && value >= min && value < limit, 'Alamat sel fisik tidak sah.');
  return value;
}

function location(key: string): [offset: number, width: number] {
  if (key === 'access') return [0, 1];
  if (key === 'proof') return [1, 1];
  if (key === 'checkpoint') return [2, 4];
  if (key === 'setup') return [6, 1];
  if (key === 'probe') return [7, 1];
  const [kind, part] = key.split('/');
  if (kind === 't') {
    const [, series, node, extra] = key.split('/');
    check(extra === undefined && typeof series === 'string' && ((series.startsWith('a:') && validId(series.slice(2))) ||
      ['type:operational', 'type:savings', 'tracked'].includes(series)), 'Alamat pohon saldo tidak sah.');
    number(node, 1, 2 ** 23);
    return [TIMELINE_START + Number.parseInt(hash(key).slice(0, 4), 16), 1];
  }
  check(key === kind + '/' + part, 'Alamat sel fisik tidak sah.');
  switch (kind) {
    case 'ib': return [INDEX_START + number(part, 4096, 8192) - 4096, 1];
    case 'ih': return [INDEX_START + 4096 + number(part, 0, 8192), 1];
    case 'record': return [JOURNAL_START + number(part, 1, LIMIT.versions) - 1, 1];
    case 'guard': return [GUARD_START + number(part, 0, LIMIT.versions), 1];
    case 'manifest': return [ROTATION_START + number(part, 0, LIMIT.versions), 1];
    default: throw new Error('Alamat sel fisik tidak dikenal.');
  }
}

function a1(offset: number) {
  return String.fromCharCode(65 + offset % COLUMNS) + (1 + Math.floor(offset / COLUMNS));
}

function bucket(raw: string | null, offset: number): [string, string][] {
  const rows: unknown = raw === null ? [] : JSON.parse(raw);
  check(Array.isArray(rows) && rows.length <= BUCKET_ENTRIES && rows.every((pair, i) =>
    Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && pair[0].startsWith('t/') &&
    typeof pair[1] === 'string' && location(pair[0])[0] === offset && (i === 0 || rows[i - 1][0] < pair[0])),
  'Bucket fisik pohon saldo rusak.');
  return rows;
}

function cellChunks(value: string, width: number) {
  if (width === 1) {
    check(value.length <= CELL_CHARACTERS, 'Isi sel melampaui batas karakter.');
    return [value];
  }
  const parts: string[] = [];
  for (let start = 0, end: number; start < value.length; start = end) {
    end = Math.min(start + CHUNK, value.length);
    if (value.charCodeAt(end - 1) >= 0xd800 && value.charCodeAt(end - 1) <= 0xdbff) end--;
    parts.push(value.slice(start, end));
  }
  check(parts.length <= width, 'Checkpoint tidak muat dalam alokasi fisik.');
  return parts;
}

function runs(offsets: Iterable<number>) {
  const groups: number[][] = [];
  for (const offset of offsets) {
    const last = groups.at(-1);
    if (last && last.at(-1)! + 1 === offset && offset % COLUMNS !== 0) last.push(offset);
    else groups.push([offset]);
  }
  return groups;
}

export function readDenseCell(key: string, get: (offset: number) => string | null) {
  const [offset, width] = location(key);
  if (key.startsWith('t/')) return bucket(get(offset), offset).find(([name]) => name === key)?.[1] ?? null;
  if (width === 1) return get(offset);
  const parts = Array.from({ length: width }, (_, index) => get(offset + index));
  if (parts.every(part => part === null)) return null;
  const firstBlank = parts.indexOf(null);
  check(firstBlank < 0 || (firstBlank > 0 && parts.slice(firstBlank).every(part => part === null)), 'Pecahan checkpoint fisik tidak lengkap.');
  return parts.join('');
}

export function stageDenseWrites(writes: readonly StoredCell[], get: (offset: number) => string | null): PhysicalCell[] {
  const pending = new Map<number, string | null>();
  const buckets = new Map<number, Map<string, string>>();
  for (const [key, value] of writes) {
    const [offset, width] = location(key);
    if (key.startsWith('t/')) {
      const rows = buckets.get(offset) ?? new Map(bucket(get(offset), offset));
      if (value === null) rows.delete(key);
      else rows.set(key, value);
      buckets.set(offset, rows);
    } else {
      const parts = value === null ? [] : cellChunks(value, width);
      for (let i = 0; i < width; i++) pending.set(offset + i, parts[i] ?? null);
    }
  }
  for (const [offset, rows] of buckets) {
    check(rows.size <= BUCKET_ENTRIES, 'Bucket fisik penuh. Penulisan dihentikan.');
    const packed = rows.size ? JSON.stringify([...rows].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : null;
    check(packed === null || packed.length <= CELL_CHARACTERS, 'Isi bucket fisik melampaui batas karakter.');
    pending.set(offset, packed);
  }
  return [...pending].sort(([a], [b]) => a - b);
}

export function denseOffsets(keys: readonly string[]) {
  const offsets = new Set<number>();
  for (const key of keys) {
    const [start, width] = location(key);
    for (let i = 0; i < width; i++) offsets.add(start + i);
  }
  return [...offsets].sort((a, b) => a - b);
}

/** One preallocated dense synthetic sheet. Open-address tables or remote lookups are unnecessary. */
export class DenseSheetsGrid implements WorkbookGrid {
  private readonly grid: (string | null)[] = Array<string | null>(ROWS * COLUMNS).fill(null);

  get(key: string) {
    return readDenseCell(key, offset => this.grid[offset]);
  }

  prepare(writes: readonly StoredCell[]) {
    const physical = stageDenseWrites(writes, offset => this.grid[offset]);
    return { physical, publish: () => { for (const [offset, value] of physical) this.grid[offset] = value; } };
  }

  meterRead(keys: readonly string[], staged?: readonly PhysicalCell[]) {
    const postimage = new Map(staged);
    const offsets = denseOffsets(keys);
    const groups = runs(offsets);
    const valueRanges = groups.map(group => ({
      range: 'Dummy!' + a1(group[0]) + ':' + a1(group.at(-1)!),
      majorDimension: 'ROWS',
      values: [group.map(offset => postimage.has(offset) ? postimage.get(offset)! : this.grid[offset])],
    }));
    const response = JSON.stringify({ spreadsheetId: 'dummy-layout4-grid', valueRanges });
    const received = new Map<number, string | null>();
    const unpacked = JSON.parse(response) as { valueRanges: typeof valueRanges };
    groups.forEach((group, index) => group.forEach((offset, cell) =>
      received.set(offset, unpacked.valueRanges[index].values[0][cell])));
    return { requestBytes: bytes(JSON.stringify({ ranges: valueRanges.map(row => row.range), valueRenderOption: 'UNFORMATTED_VALUE' })),
      response, addressed: offsets.length, get: (key: string) => readDenseCell(key, offset => {
        const value = received.get(offset);
        check(value !== undefined, 'Pembacaan fisik tidak mencakup alamat yang diperlukan.');
        return value;
      }) };
  }

  meterWrite(writes: readonly PhysicalCell[], preconditions: readonly string[]) {
    const conditional = this.meterRead(preconditions);
    const byOffset = new Map(writes);
    const requests = runs(byOffset.keys()).map(group => ({
      updateCells: {
        start: { sheetId: 0, rowIndex: Math.floor(group[0] / COLUMNS), columnIndex: group[0] % COLUMNS },
        rows: [{ values: group.map(offset => {
          const value = byOffset.get(offset);
          return value === null ? {} : { userEnteredValue: { stringValue: value } };
        }) }],
        fields: 'userEnteredValue',
      },
    }));
    return { payload: JSON.stringify({ requests, emulatorReadPreconditions: JSON.parse(conditional.response) }),
      addressed: writes.length + conditional.addressed };
  }

  stats() {
    let cells = 0, characters = 0, serializedBytes = 0, maxCharacters = 0, collisions = 0, maxBucket = 0;
    for (let offset = 0; offset < this.grid.length; offset++) {
      const value = this.grid[offset];
      if (value === null) continue;
      cells++;
      characters += value.length;
      serializedBytes += bytes(JSON.stringify([a1(offset), value])) + 1;
      maxCharacters = Math.max(maxCharacters, value.length);
      if (offset >= TIMELINE_START) {
        const count = bucket(value, offset).length;
        collisions += count - 1;
        maxBucket = Math.max(maxBucket, count);
      }
    }
    return { rows: ROWS, columns: COLUMNS, allocatedCells: ROWS * COLUMNS, cells, characters, serializedBytes,
      maxCharacters, collisions, maxBucket, developerMetadataUsed: 0 };
  }
}
