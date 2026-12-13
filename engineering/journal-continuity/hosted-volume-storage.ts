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
const headerRange = 'A1:F1';
const columns = 6;
const rowsPerRead = 20; // Worst-case JSON escaping stays within the bounded Sheets transport.

type Metadata = { metadataId?: number; metadataKey?: string; visibility?: string;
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

/** Only operates on a successor independently verified by the caller.
 * The original logical binding is retained for finance proofs across volumes.
 */
export function hostedVolumeStorage(send: Send, binding: Binding, child: Child, parent: VolumeSeal,
  sheetId: number, verifyFile: () => Promise<void>) {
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
    const fields = includeMetadata ? gridFields + ',developerMetadata(metadataId,metadataKey,visibility,location)' : gridFields;
    const query = new URLSearchParams({ ranges: range, fields });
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
    const { rows, metadata } = await readRows(headerRange, 0, true);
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
    const ids = new Set<number>();
    for (const item of metadata) {
      const id = item.metadataId;
      check(typeof id === 'number' && Number.isInteger(id) && id >= 1 && id <= expected && !ids.has(id) &&
        item.metadataKey === key && item.visibility === 'PROJECT' && item.location?.spreadsheet === true &&
        (item.location.locationType === undefined || item.location.locationType === 'SPREADSHEET'), 'Guard fisik volume tidak sah.');
      ids.add(id);
    }
    return head;
  }

  const update = (rowIndex: number, values: readonly string[]) => ({
    updateCells: { start: { sheetId, rowIndex, columnIndex: 0 }, rows: [stringRow(values)], fields: 'userEnteredValue' },
  });
  const guard = (version: number) => ({
    createDeveloperMetadata: { developerMetadata: {
      metadataId: version - parent.version + 1, metadataKey: key,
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
      return readHeader();
    },
    async seed(head: Head) {
      await verifyFile();
      check(head.proof.head.version === parent.version, 'Seed volume bukan head terminal pendahulu.');
      proveHead(head.proof, head.checkpoint);
      const current = await readHeader();
      if (current) {
        check(encodeEqual(current, head), 'Volume sudah berisi head yang berbeda.');
        return;
      }
      await write([{ updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: maxEntries + 1 } },
        fields: 'gridProperties.rowCount' } }, update(0, [identity, encode(head.proof), ...checkpointParts(head.checkpoint)]),
        guard(parent.version)]);
      check(encodeEqual(await readHeader(), head), 'Seed volume belum terkonfirmasi.');
    },
    async snapshot() {
      await verifyFile();
      const initial = await readHeader();
      check(initial, 'Seed volume belum tersedia.');
      const records: string[] = [], guards: string[] = [], manifests: string[] = [];
      const count = initial.proof.head.version - parent.version;
      for (let offset = 0; offset < count; offset += rowsPerRead) {
        const size = Math.min(rowsPerRead, count - offset);
        const first = offset + 2;
        const { rows } = await readRows('A' + first + ':C' + (first + size - 1), first - 1);
        check(rows.length === size, 'Halaman volume tidak lengkap.');
        for (const [record, storedGuard, manifest] of rows) {
          check(record && storedGuard && bytes(record) <= LIMIT.recordBytes, 'Baris volume tidak lengkap.');
          records.push(record);
          guards.push(storedGuard);
          if (manifest) manifests.push(manifest);
        }
      }
      const final = await readHeader();
      check(final && encodeEqual(final, initial), 'Head bergerak selama membaca volume.');
      await verifyFile();
      return { file: { ...child, seed: parent }, head: final.proof, checkpoint: final.checkpoint, records, guards, manifests };
    },
    async append(previous: Proof, batch: Batch) {
      await verifyFile();
      verifyTrusted(binding, previous);
      const current = await readHeader();
      const next = proveHead(batch.proof, batch.checkpoint);
      const version = next.proof.head.version;
      check(current && encodeEqual(current.proof, previous) && batch.previous === previous.digest &&
        version === previous.head.version + 1 && bytes(batch.record) <= LIMIT.recordBytes &&
        encodeEqual(guardFor(next.proof), batch.guard) && hashEntry(binding, batch.record) === batch.guard.entry,
      'Head sebelumnya atau batch volume berbeda.');
      await write([update(version - parent.version,
        [batch.record, encode(batch.guard), batch.closed ? encode(batch.closed) : '']),
        update(0, [identity, encode(next.proof), ...checkpointParts(next.checkpoint)]), guard(version)]);
      const confirmed = await readHeader();
      check(confirmed && encodeEqual(confirmed, next), 'Simpan volume belum terkonfirmasi.');
      return confirmed;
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
