import { batchCall, topology } from '../layout4/sheets-proof/protocol';
import type { Send } from '../layout4/sheets-proof/protocol';
import type { Batch } from '../layout4/journal';
import { verifyTrusted } from '../layout4/journal';
import { LIMIT, bytes, check, decode, encode, encodeEqual, guardFor, hash, hashEntry } from '../layout4/wire';
import type { Binding, Proof } from '../layout4/wire';
import { reserve } from './transition';
import type { Child, VolumeSeal } from './transition';

const maxEntries = 1_024;
const key = 'gt2VolumeGuard';
export const volumeSeedRange = 'A1:F1';
const columns = 6;
const maximumRowBytes = 45_000;
const pageBudget = 800_000;

type Metadata = { metadataId?: number; metadataKey?: string; metadataValue?: string; visibility?: string;
  location?: { spreadsheet?: boolean; locationType?: string } };
type Grid = { spreadsheetId?: string; developerMetadata?: Metadata[]; sheets?: { properties?: { sheetId?: number };
  data?: { startRow?: number; startColumn?: number;
    rowData?: { values?: { userEnteredValue?: { stringValue?: string } }[] }[] }[] }[] };
type Head = Readonly<{ proof: Proof; checkpoint: string }>;

const receipt = (child: Child, parent: VolumeSeal) => encode({ layout: 'gt2-volume-v1', fileId: child.fileId,
  parent, marker: child.marker });
const stringRow = (cells: readonly string[]) => ({
  values: cells.map(stringValue => ({ userEnteredValue: { stringValue } })),
});

function rowBytes(values: readonly string[]) {
  // Covers Sheets' compact GridData row wrapper plus separators and margin.
  return bytes(JSON.stringify(stringRow(values))) + 128;
}

function checkpointParts(value: string) {
  const parts: string[] = [];
  check(bytes(value) <= LIMIT.checkpointBytes, 'Checkpoint volume terlalu besar.');
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + 24_000, value.length);
    if (value.charCodeAt(end - 1) >= 0xd800 && value.charCodeAt(end - 1) <= 0xdbff) end--;
    parts.push(value.slice(start, end));
    start = end;
  }
  while (parts.length < 4) parts.push('');
  check(parts.length === 4, 'Checkpoint melebihi alokasi fisik volume.');
  return parts;
}

function hostedVolumeReader(send: Send, binding: Binding, child: Child, parent: VolumeSeal, sheetId: number) {
  check(child.privateToOwner && child.ownerId === parent.ownerId && child.ordinal === parent.ordinal + 1 &&
    child.marker === reserve(parent).marker && child.fileId !== parent.fileId &&
    /^[A-Za-z0-9_-]{15,150}$/.test(child.fileId) && binding.ownerId === parent.ownerId && binding.datasetId === parent.journalId && Number.isInteger(sheetId) && sheetId >= 0,
  'Identitas volume tidak terikat ke bukti pendahulu.');
  const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + child.fileId;
  const identity = receipt(child, parent);

  function proveHead(proof: Proof, checkpoint: string): Head {
    verifyTrusted(binding, proof);
    check(proof.head.version >= parent.version && proof.head.version - parent.version <= maxEntries &&
      bytes(checkpoint) <= LIMIT.checkpointBytes && hash(checkpoint) === proof.head.state, 'Head volume di luar batas atau checkpoint berbeda.');
    if (proof.head.version === parent.version) {
      check(proof.digest === parent.proof && proof.head.state === parent.checkpoint, 'Seed tidak sama dengan seal pendahulu.');
    }
    return { proof, checkpoint };
  }

  async function readRows(range: string, rowStart: number, includeMetadata = false) {
    const gridFields = 'spreadsheetId,sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue))))';
    const fields = includeMetadata ? gridFields + ',developerMetadata(metadataId,metadataKey,metadataValue,visibility,location)' : gridFields;
    const query = new URLSearchParams({ ranges: range, fields, prettyPrint: 'false' });
    const data = await send({ channel: 'reads', url: url + '?' + query }) as Grid;
    const sheet = data?.sheets?.[0];
    const grid = sheet?.data?.[0];
    check(data?.spreadsheetId === child.fileId && data.sheets?.length === 1 && sheet?.properties?.sheetId === sheetId &&
      sheet.data?.length === 1 && grid && (grid.startRow ?? 0) === rowStart && (grid.startColumn ?? 0) === 0 &&
      (grid.rowData === undefined || Array.isArray(grid.rowData)), 'Rentang Sheets volume tidak cocok.');
    const rows = (grid.rowData ?? []).map(row => (row.values ?? []).map(cell => {
      const value = cell.userEnteredValue;
      check(value === undefined || typeof value.stringValue === 'string' && Object.keys(value).length === 1,
        'Volume memuat sel yang bukan teks jurnal.');
      return value?.stringValue ?? '';
    }));
    return { rows, metadata: data.developerMetadata ?? [] };
  }

  async function readHeader() {
    const { rows, metadata } = await readRows(volumeSeedRange, 0, true);
    const cells = rows[0];
    if (!cells?.some(Boolean)) {
      check(Array.isArray(metadata) && metadata.length === 0, 'Volume kosong memiliki metadata guard.');
      return undefined;
    }
    check(rows.length === 1 && cells.length <= columns && cells[0] === identity && typeof cells[1] === 'string',
      'Receipt atau head fisik volume berbeda.');
    const head = proveHead(decode<Proof>(cells[1]), cells.slice(2).join(''));
    const expected = head.proof.head.version - parent.version + 1;
    check(Array.isArray(metadata) && metadata.length === expected, 'Jumlah guard fisik volume berbeda.');
    const sizes = new Map<number, number | null>();
    for (const item of metadata) {
      const id = item.metadataId;
      check(typeof id === 'number' && Number.isInteger(id) && id >= 1 && id <= expected && !sizes.has(id) &&
        item.metadataKey === key && item.visibility === 'PROJECT' && item.location?.spreadsheet === true &&
        (item.location.locationType === undefined || item.location.locationType === 'SPREADSHEET'), 'Guard fisik volume tidak sah.');
      const size = item.metadataValue === undefined ? null : Number(item.metadataValue);
      check(size === null || typeof item.metadataValue === 'string' && /^[1-9]\d*$/.test(item.metadataValue) &&
        Number.isSafeInteger(size) && size <= maximumRowBytes && id > 1, 'Ukuran guard fisik tidak sah.');
      sizes.set(id, size);
    }
    return { head, sizes: Array.from({ length: expected - 1 }, (_, offset) => sizes.get(offset + 2) ?? null) };
  }

  return { identity, proveHead, readRows, readHeader };
}

/** Independently read the committed header and PROJECT guard before the first active pointer. */
export async function verifyCommittedHostedSeed(send: Send, binding: Binding, child: Child, parent: VolumeSeal) {
  const sheetId = await hostedVolumeSheetId(send, child.fileId);
  const { readHeader } = hostedVolumeReader(send, binding, child, parent, sheetId);
  const seed = await readHeader();
  check(seed && seed.head.proof.head.version === parent.version, 'Seed terminal pendahulu belum terkonfirmasi.');
}

/** Only operates on a successor independently verified by the caller.
 * The original logical binding is retained for finance proofs across volumes.
 */
export function hostedVolumeStorage(send: Send, binding: Binding, child: Child, parent: VolumeSeal,
  sheetId: number, verifyFile: () => Promise<void>) {
  const { identity, proveHead, readRows, readHeader } = hostedVolumeReader(send, binding, child, parent, sheetId);
  const update = (rowIndex: number, values: readonly string[]) => ({
    updateCells: { start: { sheetId, rowIndex, columnIndex: 0 }, rows: [stringRow(values)], fields: 'userEnteredValue' },
  });
  const guard = (version: number, size?: number) => ({
    createDeveloperMetadata: { developerMetadata: {
      metadataId: version - parent.version + 1, metadataKey: key,
      ...(size !== undefined && { metadataValue: String(size) }),
      visibility: 'PROJECT', location: { spreadsheet: true },
    } },
  });

  async function write(requests: readonly object[]) {
    const call = batchCall(child.fileId, requests);
    check(bytes(call.body!) <= LIMIT.batchBytes, 'Batch fisik volume melampaui batas.');
    const answer = await send(call) as { spreadsheetId?: string; replies?: unknown[] };
    check(answer?.spreadsheetId === child.fileId && answer.replies?.length === requests.length,
      'ACK volume belum pasti. Baca balik sebelum melanjutkan.');
  }

  return {
    async readHead() {
      await verifyFile();
      return (await readHeader())?.head;
    },
    async seed(head: Head) {
      await verifyFile();
      check(head.proof.head.version === parent.version, 'Seed volume bukan head terminal pendahulu.');
      proveHead(head.proof, head.checkpoint);
      const current = await readHeader();
      if (current) {
        check(encodeEqual(current.head, head), 'Volume sudah berisi head yang berbeda.');
        return;
      }
      await write([{ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: maxEntries + 1 } },
        fields: 'gridProperties.rowCount' } }, update(0, [identity, encode(head.proof), ...checkpointParts(head.checkpoint)]),
        guard(parent.version)]);
      check(encodeEqual((await readHeader())?.head ?? null, head), 'Seed volume belum terkonfirmasi.');
    },
    async snapshot() {
      await verifyFile();
      const initial = await readHeader();
      check(initial, 'Seed volume belum tersedia.');
      const records: string[] = [], guards: string[] = [], manifests: string[] = [];
      for (let offset = 0; offset < initial.sizes.length;) {
        let size = 0, pageBytes = 0;
        while (offset + size < initial.sizes.length) {
          const nextBytes = initial.sizes[offset + size] ?? maximumRowBytes;
          if (pageBytes + nextBytes > pageBudget) break;
          pageBytes += nextBytes;
          size++;
        }
        check(size > 0, 'Halaman volume melampaui batas ukuran.');
        const first = offset + 2;
        const { rows } = await readRows('A' + first + ':C' + (first + size - 1), first - 1);
        check(rows.length === size, 'Halaman volume tidak lengkap.');
        for (const [index, [record, storedGuard, manifest]] of rows.entries()) {
          const expected = initial.sizes[offset + index];
          check(record && storedGuard && bytes(record) <= LIMIT.recordBytes &&
            (expected === null || expected === rowBytes([record, storedGuard, manifest ?? ''])),
          'Baris volume atau ukuran guard tidak cocok.');
          records.push(record);
          guards.push(storedGuard);
          if (manifest) manifests.push(manifest);
        }
        offset += size;
      }
      const final = await readHeader();
      check(final && encodeEqual(final, initial), 'Head bergerak selama membaca volume.');
      await verifyFile();
      return { file: { ...child, seed: parent }, head: final.head.proof, checkpoint: final.head.checkpoint, records, guards, manifests };
    },
    async append(previous: Proof, batch: Batch) {
      await verifyFile();
      verifyTrusted(binding, previous);
      const current = await readHeader();
      const next = proveHead(batch.proof, batch.checkpoint);
      const version = next.proof.head.version;
      check(current && encodeEqual(current.head.proof, previous) && batch.previous === previous.digest &&
        version === previous.head.version + 1 && bytes(batch.record) <= LIMIT.recordBytes &&
        encodeEqual(guardFor(next.proof), batch.guard) && hashEntry(binding, batch.record) === batch.guard.entry,
      'Head sebelumnya atau batch volume berbeda.');
      const row = [batch.record, encode(batch.guard), batch.closed ? encode(batch.closed) : ''];
      const size = rowBytes(row);
      check(size <= maximumRowBytes, 'Baris fisik volume melampaui batas.');
      await write([update(version - parent.version, row),
        update(0, [identity, encode(next.proof), ...checkpointParts(next.checkpoint)]), guard(version, size)]);
      const confirmed = await readHeader();
      check(confirmed && encodeEqual(confirmed.head, next), 'Simpan volume belum terkonfirmasi.');
      return confirmed.head;
    },
  };
}

export async function hostedVolumeSheetId(send: Send, id: string) {
  const book = await send(topology(id, 'spreadsheetId,sheets(properties(sheetId,sheetType))')) as {
    spreadsheetId?: string; sheets?: { properties?: { sheetId?: number; sheetType?: string } }[];
  };
  const props = book?.sheets?.[0]?.properties;
  check(book?.spreadsheetId === id && book.sheets?.length === 1 && props?.sheetType === 'GRID' &&
    Number.isInteger(props.sheetId) && props.sheetId! >= 0, 'Topologi volume tidak cocok.');
  return props.sheetId!;
}
