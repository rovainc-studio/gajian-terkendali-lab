import type { WorkbookTransport } from '../engineering/layout4/client';
import type { Setup } from '../engineering/layout4/finance';
import { MARKER } from '../engineering/layout4/wire';
import type { Proof } from '../engineering/layout4/wire';

export const time = '2026-12-01T10:00:00.000Z';
export const binding = { marker: MARKER, fileId: 'dummy-daily-file', datasetId: 'dummy-daily-ledger', ownerId: 'dummy-daily-owner' } as const;
export const endpoint = '/_layout4_synthetic';

export type SessionCommand = 'setup' | 'read' | 'preflight' | 'atomic' | 'archive' | 'restore';

async function request(command: SessionCommand, payload: unknown = null) {
  if (window.location.hostname !== '127.0.0.1') throw new Error('Workbook latihan persisten memerlukan origin loopback.');
  const response = await fetch(endpoint + '/' + command, {
    method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = response.headers.get('Content-Type')?.startsWith('text/plain') ? await response.text() : '';
    throw new Error(detail || 'Workbook sintetis lokal tidak tersedia.');
  }
  return response.text();
}

export const provision = (setup: Setup) => request('setup', setup);
export const recoverWorkbook = (archive: string, witness: Proof) => request('restore', { archive, witness });

export const sessionWorkbook: WorkbookTransport = {
  binding,
  read: plan => request('read', plan),
  preflight: async (plan, batch) => { await request('preflight', { plan, batch }); },
  atomic: async batch => { await request('atomic', batch); },
  exportRaw: () => request('archive'),
};
