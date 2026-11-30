import type { GoogleSession } from '../../../google/oauth';
import { check } from '../archive';
import { checkBinding, checkOwner, checkTopology, nativeTabs, tabNames } from './schema';
import type { Binding } from './schema';

export interface ReadPort {
  drive(fileId: string): Promise<unknown>;
  topology(fileId: string): Promise<unknown>;
  workbook(fileId: string): Promise<unknown>;
}

const sheetProperties = 'properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount))';
const topologyFields = 'spreadsheetId,sheets(' + sheetProperties + ')';
const readFields = 'spreadsheetId,sheets(' + sheetProperties +
  ',data(startRow,startColumn,rowData(values(userEnteredValue))),developerMetadata(metadataId))' +
  ',developerMetadata(metadataId,metadataKey,metadataValue,location,visibility)';
const driveFields = 'id,mimeType,ownedByMe,trashed,driveId,appProperties,capabilities(canEdit)';
const maxResponseBytes = 16_000_000;

export class SheetsReadError extends Error {
  constructor(readonly status: number) {
    super('Pembacaan file dummy ditolak (HTTP ' + status + ').');
  }
}

async function json(response: Response): Promise<unknown> {
  check(response.body, 'Respons pembacaan tidak lengkap.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      check(bytes <= maxResponseBytes, 'Respons pembacaan melampaui batas dummy.');
      parts.push(decoder.decode(value, { stream: true }));
    }
    return JSON.parse(parts.join('') + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Use only an existing M1 session. This transport exposes GET exclusively and requires an injected fetch. */
export function googleReadPort(binding: Binding, session: GoogleSession, signal: AbortSignal, fetcher: typeof fetch): ReadPort {
  checkBinding(binding);
  const { fileId, datasetId } = binding;
  const pinned = { fileId, datasetId };
  const spreadsheet = 'https://sheets.googleapis.com/v4/spreadsheets/' + fileId;
  const allowed = (requestedId: string) => check(requestedId === fileId, 'File di luar target dummy.');
  const get = async (url: URL) => {
    signal.throwIfAborted();
    check(session.token && Date.now() < session.expiresAt, 'Sesi OAuth M1 tidak aktif.');
    const response = await fetcher(url, {
      method: 'GET', headers: { Authorization: 'Bearer ' + session.token },
      cache: 'no-store', credentials: 'omit', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!response.ok) throw new SheetsReadError(response.status);
    return json(response);
  };
  const readDrive = async () => {
    const url = new URL('https://www.googleapis.com/drive/v3/files/' + fileId);
    url.searchParams.set('fields', driveFields);
    const file = await get(url);
    checkOwner(pinned, file);
    return file;
  };

  return {
    async drive(requestedId) {
      allowed(requestedId);
      return readDrive();
    },
    async topology(requestedId) {
      allowed(requestedId);
      const url = new URL(spreadsheet);
      url.searchParams.set('fields', topologyFields);
      const book = await get(url);
      checkTopology(pinned, book);
      return book;
    },
    async workbook(requestedId) {
      allowed(requestedId);
      const url = new URL(spreadsheet);
      // Grid data must be explicitly selected when a field mask is present.
      url.searchParams.set('fields', readFields);
      for (const name of tabNames) {
        const { columns, rows } = nativeTabs[name];
        url.searchParams.append('ranges', name + '!A1:' + String.fromCharCode(64 + columns) + rows);
      }
      return get(url);
    },
  };
}

export async function preflight(binding: Binding, port: ReadPort) {
  checkBinding(binding);
  checkOwner(binding, await port.drive(binding.fileId));
  checkTopology(binding, await port.topology(binding.fileId));
  return port.workbook(binding.fileId);
}
