import type { GoogleSession } from '../../../google/oauth';
import { isSpreadsheetId } from '../../../google/spreadsheetReference';
import { check } from '../archive';
import { DUMMY_MARKER, checkBinding, checkOwner } from '../sheets/schema';
import type { Binding, Row } from '../sheets/schema';
import { readSheetText } from '../sheet-literals';
import type { Entry, Intent } from '../incremental/model';
import { bytes, MAX_BATCH_BYTES, parseCanonical, same, seal, validDigest } from '../incremental/model';
import { decodeBook, FACT_HEADER, identity, makeBatch, OP_HEADER, row, tabs } from '../incremental/sheet';
import type { Batch, Workbook } from '../incremental/sheet';
import { replay } from '../incremental/replay';
import type { IncrementalTarget } from '../incremental/adapter';

const drive = 'https://www.googleapis.com/drive/v3/';
const sheetsApi = 'https://sheets.googleapis.com/v4/spreadsheets/';
const mime = 'application/vnd.google-apps.spreadsheet';
const harness = 'GT2_CONNECTED_DUMMY_V1';
export const connectedVersionLimit = 64;
const grids = { NativeIdentity: [8, 2], NativeOperations: [connectedVersionLimit + 1, 5], NativeFacts: [257, 3] } as const;
type Tab = keyof typeof grids;
const names = Object.keys(grids) as Tab[];
const fileFields = 'id,mimeType,ownedByMe,trashed,driveId,isAppAuthorized,appProperties,capabilities(canEdit)';
const gridFields = 'spreadsheetId,developerMetadata(metadataId,metadataKey,metadataValue,location,visibility),' +
  'sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)),developerMetadata(metadataId),' +
  'data(startRow,startColumn,rowData(values(userEnteredValue)),rowMetadata(developerMetadata(metadataId)),columnMetadata(developerMetadata(metadataId))))';
const maxResponse = 4_000_000;
const properties = (datasetId: string) => ({ gt2Native: DUMMY_MARKER, gt2Harness: harness, gt2Dataset: datasetId });

type Sheet = {
  properties?: { sheetId?: number; title?: string; sheetType?: string; gridProperties?: { rowCount?: number; columnCount?: number } };
  developerMetadata?: unknown[];
  data?: { startRow?: number; startColumn?: number; rowData?: Row[];
    rowMetadata?: { developerMetadata?: unknown[] }[]; columnMetadata?: { developerMetadata?: unknown[] }[] }[];
};
type SheetResponse = { spreadsheetId?: string; sheets?: Sheet[]; developerMetadata?: unknown[] };
type PermissionPage = { nextPageToken?: string; permissions?: { role?: string; type?: string }[] };

export class DummyApiError extends Error {
  constructor(readonly service: 'Drive' | 'Sheets', readonly status: number, readonly method: 'GET' | 'POST') {
    super(service + ' menolak ' + method + ' (HTTP ' + status + '). Buka kembali dummy sebelum melanjutkan.');
  }
}

export function connectedBinding(binding: Binding) {
  checkBinding(binding);
  check(/^gt2-connected-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(binding.datasetId),
    'Dataset bukan dummy Connected dari harness ini.');
}

function written(row: Row | undefined) {
  return !!row?.values?.some(cell => cell.userEnteredValue !== undefined);
}

export function normalizeWorkbook(binding: Binding, result: SheetResponse): Workbook {
  check(result?.spreadsheetId === binding.fileId && Array.isArray(result.sheets) && result.sheets.length === names.length,
    'Target atau jumlah tab layout 2 salah.');
  const rows = (name: Tab) => {
    const sheet = result.sheets!.find(item => item?.properties?.title === name);
    const props = sheet?.properties;
    const range = sheet?.data?.[0];
    const [rowCount, columnCount] = grids[name];
    check(props?.sheetId === tabs[name] && props.sheetType === 'GRID' && props.gridProperties?.rowCount === rowCount &&
      props.gridProperties.columnCount === columnCount && !sheet!.developerMetadata?.length && sheet!.data?.length === 1 &&
      range && (range.startRow ?? 0) === 0 && (range.startColumn ?? 0) === 0 &&
      !range.rowMetadata?.some(item => item.developerMetadata?.length) &&
      !range.columnMetadata?.some(item => item.developerMetadata?.length),
    'Skema grid atau metadata layout 2 salah.');
    const data = [...(range.rowData ?? [])];
    check(data.length <= rowCount, 'Baris melebihi grid dummy.');
    while (data.length && !written(data.at(-1))) data.pop();
    return data;
  };
  return { spreadsheetId: binding.fileId, sheetIds: tabs, identity: rows('NativeIdentity'),
    operations: rows('NativeOperations'), facts: rows('NativeFacts'), metadata: result.developerMetadata ?? [] };
}

async function json(response: Response) {
  const reader = response.body?.getReader();
  check(reader, 'Respons Google tidak lengkap.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  const parts: string[] = [];
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      total += item.value.byteLength;
      check(total <= maxResponse, 'Respons Google melampaui batas harness.');
      parts.push(decoder.decode(item.value, { stream: true }));
    }
    return JSON.parse(parts.join('') + decoder.decode()) as unknown;
  } catch {
    void reader.cancel().catch(() => undefined);
    throw new Error('Respons Google tidak dapat diverifikasi.');
  } finally {
    reader.releaseLock();
  }
}

function update(sheetId: number, rows: readonly Row[]) {
  return { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows, fields: 'userEnteredValue' } };
}

function gridQuery(ranges: boolean) {
  const query = new URLSearchParams({ fields: gridFields });
  if (ranges) {
    for (const name of names) {
      const [rows, columns] = grids[name];
      query.append('ranges', name + '!A1:' + String.fromCharCode(64 + columns) + rows);
    }
  }
  return '?' + query;
}

/** Only this client can create disposable files. Reopen checks a unique app-private run before looking up its ID. */
export class ConnectedGoogle {
  readonly stats = { driveReads: 0, driveWrites: 0, sheetsReads: 0, sheetsWrites: 0, lastMs: 0, slowestMs: 0 };

  constructor(private readonly session: GoogleSession, private readonly signal: AbortSignal,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}

  private async request(url: string, service: 'Drive' | 'Sheets', body?: object) {
    check(this.session.token && Date.now() < this.session.expiresAt && !this.signal.aborted, 'Sesi OAuth M1 tidak aktif.');
    const method = body ? 'POST' : 'GET';
    const bucket = service === 'Drive' ? (body ? 'driveWrites' : 'driveReads') : (body ? 'sheetsWrites' : 'sheetsReads');
    this.stats[bucket]++;
    const started = performance.now();
    try {
      let response: Response;
      try {
        response = await this.fetcher(url, {
          method, headers: { Authorization: 'Bearer ' + this.session.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined, cache: 'no-store', credentials: 'omit', redirect: 'error',
          referrerPolicy: 'no-referrer', signal: AbortSignal.any([this.signal, AbortSignal.timeout(20_000)]),
        });
      } catch {
        throw new Error(service + ' tidak memberikan respons. Status kirim mungkin belum pasti.');
      }
      if (!response.ok) {
        // Google error bodies can include a spreadsheet ID or raw request values.
        void response.body?.cancel().catch(() => undefined);
        throw new DummyApiError(service, response.status, method);
      }
      return await json(response);
    } finally {
      this.stats.lastMs = Math.round(performance.now() - started);
      this.stats.slowestMs = Math.max(this.stats.slowestMs, this.stats.lastMs);
    }
  }

  private async owner(binding: Binding) {
    const path = drive + 'files/' + binding.fileId;
    const data = await this.request(path + '?fields=' + encodeURIComponent(fileFields), 'Drive');
    checkOwner(binding, data);
    const own = data as { isAppAuthorized?: boolean; appProperties?: Record<string, string> };
    check(own.isAppAuthorized === true && own.appProperties?.gt2Harness === harness, 'File tidak dibuat oleh harness Connected.');
    const page = await this.request(path + '/permissions?pageSize=2&fields=nextPageToken%2Cpermissions(type%2Crole)', 'Drive') as PermissionPage;
    check(!page?.nextPageToken && page?.permissions?.length === 1 && page.permissions[0]?.type === 'user' &&
      page.permissions[0].role === 'owner', 'File dummy harus privat dan hanya memiliki satu pemilik.');
  }

  private async verifyDiscovery(binding: Binding) {
    connectedBinding(binding);
    const query = new URLSearchParams({
      q: "trashed = false and 'me' in owners and mimeType = '" + mime +
        "' and appProperties has { key='gt2Harness' and value='" + harness +
        "' } and appProperties has { key='gt2Dataset' and value='" + binding.datasetId + "' }",
      fields: 'nextPageToken,files(id)', spaces: 'drive', pageSize: '2',
    });
    const result = await this.request(drive + 'files?' + query, 'Drive') as { nextPageToken?: string; files?: { id?: string }[] };
    check(!result?.nextPageToken && result?.files?.length === 1 && result.files[0].id === binding.fileId,
      'File dummy unik tidak ditemukan untuk akun ini. Periksa akun dan bukti.');
  }

  private async read(binding: Binding) {
    await this.owner(binding);
    const result = await this.request(sheetsApi + binding.fileId + gridQuery(true), 'Sheets') as SheetResponse;
    return normalizeWorkbook(binding, result);
  }

  private async send(binding: Binding, batch: object, count: number) {
    check(bytes(JSON.stringify(batch)) <= MAX_BATCH_BYTES, 'Batch dummy terlalu besar.');
    const response = await this.request(sheetsApi + binding.fileId + ':batchUpdate', 'Sheets', batch) as
      { spreadsheetId?: string; replies?: unknown[] };
    check(response?.spreadsheetId === binding.fileId && Array.isArray(response.replies) && response.replies.length === count,
      'Respons batch tidak lengkap. Buka kembali dan verifikasi pending.');
  }

  private target(binding: Binding) {
    const pinned = { ...binding };
    const preflight = async (batch: Batch) => {
      const candidate = await this.validateBatch(pinned, batch);
      const observed = await decodeBook(pinned, await this.read(pinned));
      check(observed.entries[candidate.version - 1]?.digest === candidate.previousDigest,
        'Prefix persiapan berubah atau file telah mundur. Batch dihentikan.');
      if (candidate.version === observed.tip.version + 1) replay([...observed.entries, candidate]);
      return candidate;
    };
    const send = (batch: Batch) => this.send(pinned, batch, batch.requests.length);
    return {
      read: requested => {
        check(same(requested, pinned), 'Target file dummy tidak cocok.');
        return this.read(pinned);
      },
      apply: async batch => {
        await preflight(batch);
        await send(batch);
      },
      race: async (left: Batch, right: Batch) => {
        const [a, b] = await Promise.all([preflight(left), preflight(right)]);
        check(a.version === b.version && a.previousDigest === b.previousDigest && a.digest !== b.digest,
          'Uji konflik memerlukan head sama dan payload berbeda.');
        return Promise.allSettled([send(left), send(right)]);
      },
    } satisfies IncrementalTarget & { race(left: Batch, right: Batch): Promise<PromiseSettledResult<void>[]> };
  }

  private async validateBatch(binding: Binding, batch: Batch) {
    const [operation, facts] = batch.requests;
    const [versionText, id, previous, digest] = operation.appendCells.rows[0].values.map(readSheetText);
    const version = Number(versionText);
    check(Number.isInteger(version) && version >= 1 && version < connectedVersionLimit && validDigest(previous) && validDigest(digest),
      'Versi di luar cakupan dummy Connected.');
    const intent = parseCanonical(facts.appendCells.rows.map(part => readSheetText(part.values[2])).join('')) as Intent;
    const entry = await seal(binding.datasetId, { version: version - 1, digest: previous }, intent);
    check(intent.id === id && entry.digest === digest && same(makeBatch(entry), batch), 'Batch bukan satu append layout 2 yang sah.');
    return entry;
  }

  async open(binding: Binding) {
    const pinned = { ...binding };
    await this.verifyDiscovery(pinned);
    await this.owner(pinned);
    return this.target(pinned);
  }

  async create(seed: readonly [Intent] | readonly [Intent, Intent], scratch = false) {
    const run = crypto.randomUUID();
    const datasetId = 'gt2-connected-' + run;
    const created = await this.request(drive + 'files?fields=id', 'Drive', {
      name: 'GT2 Connected dummy ' + run.slice(0, 8), mimeType: mime, appProperties: properties(datasetId),
    }) as { id?: string };
    check(typeof created?.id === 'string' && isSpreadsheetId(created.id), 'Google tidak mengembalikan ID dummy yang sah.');
    const binding = { fileId: created.id, datasetId };
    await this.owner(binding);
    const blank = await this.request(sheetsApi + binding.fileId + gridQuery(false), 'Sheets') as SheetResponse;
    const tab = blank?.sheets?.[0];
    const blankId = tab?.properties?.sheetId;
    check(blank?.spreadsheetId === binding.fileId && blank.sheets?.length === 1 && Number.isInteger(blankId) &&
      tab?.properties?.sheetType === 'GRID' && !blank.developerMetadata?.length && !tab.developerMetadata?.length &&
      !tab?.data?.some(range => range.rowData?.some(written)), 'File baru belum kosong. Bootstrap dihentikan.');
    const genesis = await seal(datasetId, null, seed[0]);
    const baseline = seed[1] ? await seal(datasetId, genesis, seed[1]) : undefined;
    const entries = baseline ? [genesis, baseline] : [genesis];
    check(genesis.intent.kind === 'genesis' && (!baseline || baseline.intent.kind === 'baseline') &&
      (!scratch || baseline), 'Fixture bootstrap tidak sah.');
    replay(entries);
    const expected = baseline ?? genesis;
    const initial = identity(binding, genesis);
    const addSheet = (sheetId: number, title: string, rowCount: number, columnCount: number) =>
      ({ addSheet: { properties: { sheetId, title, gridProperties: { rowCount, columnCount } } } });
    const temp = blankId === 4 ? 5 : 4;
    const requests = [
      addSheet(temp, 'GT2 Bootstrap', 1, 1), { deleteSheet: { sheetId: blankId } },
      ...names.map(name => addSheet(tabs[name], name, grids[name][0], grids[name][1])),
      { deleteSheet: { sheetId: temp } }, update(tabs.NativeIdentity, initial),
      update(tabs.NativeOperations, [row(OP_HEADER)]), update(tabs.NativeFacts, [row(FACT_HEADER)]),
      ...entries.flatMap(entry => makeBatch(entry).requests),
    ];
    await this.send(binding, { requests }, requests.length);
    const committed = await decodeBook(binding, await this.read(binding));
    check(committed.tip.digest === expected.digest && committed.tip.version === expected.version,
      'Bootstrap tidak cocok dengan fixture yang disiapkan.');
    const proof = { ...binding, ...committed.tip };
    // Destructive fault simulation is granted only by this freshly created disposable instance.
    const rollbackScratch = scratch && baseline ? (entry: Entry) => this.rollbackScratch(binding, baseline, entry) : undefined;
    return { binding, proof, target: this.target(binding), rollbackScratch };
  }

  private async rollbackScratch(binding: Binding, baseline: Entry, sacrificial: Entry) {
    const observed = await decodeBook(binding, await this.read(binding));
    check(observed.tip.version === 2 && observed.tip.digest === sacrificial.digest && observed.entries[1].digest === baseline.digest &&
      observed.factRows === 3 && same(observed.entries[2], sacrificial) && sacrificial.intent.id === 'rollback-sentinel', 'Rollback hanya diizinkan pada fixture korban yang baru dibuat.');
    const clear = (sheetId: number, endColumnIndex: number) => ({ updateCells: {
      range: { sheetId, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 0, endColumnIndex }, rows: [], fields: 'userEnteredValue',
    } });
    const requests = [
      clear(tabs.NativeOperations, 5), clear(tabs.NativeFacts, 3),
      { updateCells: { start: { sheetId: tabs.NativeIdentity, rowIndex: 6, columnIndex: 1 },
        rows: identity(binding, baseline).slice(6).map(item => ({ values: [item.values[1]] })), fields: 'userEnteredValue' } },
      { deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: { metadataId: 3 } } } },
    ];
    await this.send(binding, { requests }, requests.length);
  }
}
