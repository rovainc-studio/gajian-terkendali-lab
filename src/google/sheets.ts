import { dummyTransactions } from '../finance/dummy';
import { parseTransaction, summarize, transactionCells } from '../finance/ledger';
import type { Transaction } from '../finance/ledger';
import type { GoogleSession } from './oauth';
import { isSpreadsheetId, parseSpreadsheetReference } from './spreadsheetReference';

const drive = 'https://www.googleapis.com/drive/v3/files';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets';
const mimeType = 'application/vnd.google-apps.spreadsheet';
const marker = 'gt2-m1-dummy-v1';
const tab = 'Transaksi Dummy M1';
const tabId = 20261128;
const header = ['ID', 'Jenis', 'Nominal Rp', 'Rekening', 'Tujuan', 'Biaya Rp'] as const;

export class LabError extends Error {
  constructor(readonly code: 'expired' | 'access' | 'retry' | 'invalid' | 'conflict' | 'api', message: string) {
    super(message);
  }
}

export type TestFile = Readonly<{ id: string; name: string }>;

type DriveFile = {
  id?: string;
  name?: string;
  mimeType?: string;
  ownedByMe?: boolean;
  trashed?: boolean;
  appProperties?: { gtLab?: string; gtRun?: string };
};

const fileFields = 'id,name,mimeType,ownedByMe,trashed,appProperties';
const listFields = 'nextPageToken,incompleteSearch,files(' + fileFields + ')';

type Cell = string | number;

function updateRow(rowIndex: number, cells: readonly Cell[]) {
  return {
    updateCells: {
      start: { sheetId: tabId, rowIndex, columnIndex: 0 },
      rows: [{
        values: cells.map(cell => ({
          userEnteredValue: typeof cell === 'number' ? { numberValue: cell } : { stringValue: cell },
        })),
      }],
      fields: 'userEnteredValue',
    },
  };
}

function compareCells(actual: readonly unknown[], expected: readonly unknown[]) {
  return actual.length === expected.length && actual.every((cell, index) => cell === expected[index]);
}

export class LabSheets {
  private readonly createAttempts = new Set<string>();

  constructor(
    private readonly session: GoogleSession,
    private readonly signal: AbortSignal,
    private readonly request: typeof fetch = (...args) => fetch(...args),
  ) {}

  private async call<T>(url: string, body?: unknown): Promise<T> {
    this.signal.throwIfAborted();
    if (Date.now() >= this.session.expiresAt) {
      throw new LabError('expired', 'Izin telah kedaluwarsa. Hubungkan Google kembali.');
    }
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(15_000)]);
    let response: Response;
    try {
      response = await this.request(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: 'Bearer ' + this.session.token,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal,
      });
    } catch {
      this.signal.throwIfAborted();
      throw new LabError('retry', 'Koneksi ke Google terputus atau melewati batas waktu. Gunakan Coba lagi.');
    }
    if (response.status === 401) {
      throw new LabError('expired', 'Izin tidak berlaku. Hubungkan Google kembali.');
    }
    if (response.status === 429 || response.status >= 500) {
      throw new LabError('retry', 'Google sementara tidak dapat melayani permintaan. Tunggu sebentar, lalu coba lagi.');
    }
    if (response.status === 403) {
      const info = await response.json().catch(() => null) as
        { error?: { errors?: { reason?: string }[]; status?: string } } | null;
      if (info?.error?.status === 'RESOURCE_EXHAUSTED' ||
          info?.error?.errors?.some(item => ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded'].includes(item.reason ?? ''))) {
        throw new LabError('retry', 'Kuota Google sedang membatasi permintaan. Tunggu sebentar, lalu coba lagi.');
      }
    }
    if (response.status === 403 || response.status === 404) {
      throw new LabError('access', 'Google menolak akses atau file tidak ditemukan.');
    }
    if (!response.ok) throw new LabError('api', 'Google menolak permintaan (' + response.status + ').');
    return response.json().catch(() => {
      throw new LabError('retry', 'Respons Google tidak dapat dibaca. Gunakan Coba lagi.');
    }) as Promise<T>;
  }

  private async batch(id: string, requests: object[]) {
    await this.call(sheets + '/' + id + ':batchUpdate', { requests });
  }

  private verifyFile(file: DriveFile): TestFile {
    if (!file.id || !isSpreadsheetId(file.id) || typeof file.name !== 'string' || !file.ownedByMe ||
        file.trashed || file.mimeType !== mimeType || file.appProperties?.gtLab !== marker) {
      throw new LabError('access', 'File harus berupa spreadsheet dummy M1 milik akun Google ini.');
    }
    return { id: file.id, name: file.name };
  }

  async open(reference: string): Promise<TestFile> {
    const id = parseSpreadsheetReference(reference);
    if (!id) throw new LabError('invalid', 'Masukkan ID atau URL Google Sheets yang valid.');
    const file = this.verifyFile(await this.call<DriveFile>(drive + '/' + id + '?fields=' + fileFields));
    await this.ensureTab(file.id);
    return file;
  }

  async create(runId: string): Promise<TestFile> {
    if (!/^[a-f0-9-]{36}$/.test(runId)) throw new LabError('invalid', 'ID pembuatan tidak valid.');
    const query = new URLSearchParams({
      q: "trashed = false and 'me' in owners and appProperties has { key='gtRun' and value='" + runId + "' }",
      fields: listFields,
      pageSize: '2',
    });
    const find = async () => {
      const result = await this.call<{ files?: DriveFile[]; nextPageToken?: string; incompleteSearch?: boolean }>(
        drive + '?' + query,
      );
      if (result.incompleteSearch) throw new LabError('retry', 'Pencarian file Google belum lengkap. Coba lagi.');
      if (result.nextPageToken || (result.files?.length ?? 0) > 1) {
        throw new LabError('conflict', 'Ada lebih dari satu file untuk permintaan ini. Buka file dummy melalui ID.');
      }
      return result.files?.[0];
    };
    let file = await find();
    if (!file) {
      if (this.createAttempts.has(runId)) {
        throw new LabError('retry', 'File belum ditemukan. Tunggu lalu coba lagi, atau periksa Drive sebelum mengulang dari awal.');
      }
      this.createAttempts.add(runId);
      const name = 'GT2 Lab M1 Dummy · ' + runId;
      try {
        file = await this.call<DriveFile>(drive + '?fields=' + fileFields, {
          name,
          mimeType,
          appProperties: { gtLab: marker, gtRun: runId },
        });
      } catch (error) {
        if (error instanceof LabError && error.code !== 'retry') this.createAttempts.delete(runId);
        throw error;
      }
    }
    const verified = this.verifyFile(file);
    await this.ensureTab(verified.id);
    return verified;
  }

  private async getTabs(id: string) {
    const data = await this.call<{ sheets?: { properties?: { sheetId?: number; title?: string } }[] }>(
      sheets + '/' + id + '?fields=sheets(properties(sheetId,title))',
    );
    const byName = data.sheets?.find(sheet => sheet.properties?.title === tab);
    if (byName && byName.properties?.sheetId !== tabId) {
      throw new LabError('conflict', 'Tab dummy memiliki identitas berbeda. Gunakan spreadsheet dummy baru.');
    }
    return Boolean(byName);
  }

  private async ensureTab(id: string) {
    if (await this.getTabs(id)) return;
    try {
      await this.batch(id, [
        { addSheet: { properties: { sheetId: tabId, title: tab, gridProperties: { frozenRowCount: 1 } } } },
        updateRow(0, header),
      ]);
    } catch (error) {
      if (!(error instanceof LabError) || error.code !== 'api' || !await this.getTabs(id)) throw error;
    }
  }

  async read(file: TestFile): Promise<Transaction[]> {
    const range = encodeURIComponent("'" + tab + "'!A:F");
    const data = await this.call<{ values?: unknown[][] }>(
      sheets + '/' + file.id + '/values/' + range + '?valueRenderOption=FORMULA',
    );
    const [first, ...rows] = data.values ?? [];
    if (!Array.isArray(first) || !compareCells(first, header)) {
      throw new LabError('invalid', 'Header transaksi dummy berubah. Periksa file atau buat spreadsheet dummy baru.');
    }
    const transactions: Transaction[] = [];
    const seen = new Set<string>();
    for (const [index, row] of rows.entries()) {
      if (Array.isArray(row) && row.every(cell => cell === '')) continue;
      try {
        const tx = parseTransaction(row);
        if (seen.has(tx.id)) throw new LabError('conflict', 'ID transaksi ganda pada baris ' + (index + 2) + '.');
        if (dummyTransactions[index]?.id !== tx.id) {
          throw new LabError('conflict', 'ID transaksi di luar posisi dummy pada baris ' + (index + 2) + '.');
        }
        seen.add(tx.id);
        transactions.push(tx);
      } catch (error) {
        if (error instanceof LabError) throw error;
        throw new LabError('invalid', 'Format transaksi tidak valid pada baris ' + (index + 2) + '.');
      }
    }
    try {
      summarize(transactions);
    } catch {
      throw new LabError('invalid', 'Jumlah rupiah melampaui rentang integer aman.');
    }
    return transactions;
  }

  async writeDummy(file: TestFile): Promise<{ rows: Transaction[]; inserted: number }> {
    const plan = (rows: Transaction[]) => {
      const existing = new Map(rows.map(row => [row.id, row]));
      return dummyTransactions.flatMap((tx, index) => {
        const old = existing.get(tx.id);
        if (old) {
          if (!compareCells(transactionCells(old), transactionCells(tx))) {
            throw new LabError('conflict', 'ID ' + tx.id + ' sudah ada dengan isi berbeda. Data dipertahankan.');
          }
          return [];
        }
        const rowIndex = index + 1;
        // Named-range uniqueness makes duplicate concurrent writes fail atomically.
        return [
          { addNamedRange: { namedRange: {
            namedRangeId: tx.id,
            name: tx.id,
            range: {
              sheetId: tabId, startRowIndex: rowIndex, endRowIndex: rowIndex + 1,
              startColumnIndex: 0, endColumnIndex: header.length,
            },
          } } },
          updateRow(rowIndex, transactionCells(tx)),
        ];
      });
    };
    const before = await this.read(file);
    const requests = plan(before);
    if (!requests.length) return { rows: before, inserted: 0 };
    try {
      await this.batch(file.id, requests);
    } catch (error) {
      if (!(error instanceof LabError) || error.code !== 'api') throw error;
      const after = await this.read(file);
      if (!plan(after).length) return { rows: after, inserted: 0 };
      throw new LabError('api', 'Batch ditolak dan data dummy belum lengkap. Periksa tab dan penanda transaksi di file.');
    }
    const rows = await this.read(file);
    if (plan(rows).length) throw new LabError('retry', 'Data dummy belum terkonfirmasi. Gunakan Coba lagi.');
    return { rows, inserted: requests.length / 2 };
  }
}
