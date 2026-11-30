import { describe, expect, it, vi } from 'vitest';
import { DRIVE_FILE_SCOPE } from '../../src/google/oauth';
import { NativeSheetsAdapter } from '../../src/native-preview/alpha/sheets/adapter';
import { googleReadPort } from '../../src/native-preview/alpha/sheets/read-port';
import { archiveOf, binding, DummySheets, owner, setup } from './dummy';

const response = (data: unknown) => Response.json(data);
const active = () => ({ token: 'synthetic-opaque', expiresAt: Date.now() + 60_000 });

async function harness(signal = new AbortController().signal) {
  const dummy = new DummySheets();
  const proof = await dummy.seed(archiveOf(setup().controller));
  const fetcher = vi.fn<typeof fetch>()
    .mockImplementation(() => { throw new Error('Unexpected request. Network is disabled in the harness.'); })
    .mockResolvedValueOnce(response(owner()))
    .mockResolvedValueOnce(response(dummy.topology()))
    .mockResolvedValueOnce(response(dummy.workbook()));
  const port = googleReadPort(binding, active(), signal, fetcher);
  return { dummy, proof, fetcher, port, adapter: new NativeSheetsAdapter(binding, port) };
}

describe('Google Sheets read-only preflight', () => {
  it('checks Drive first, then topology, then reads raw cells and project metadata with M1 scope', async () => {
    const { adapter, proof, fetcher } = await harness();
    expect(DRIVE_FILE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');
    await expect(adapter.open(proof)).resolves.toMatchObject({ snapshot: { version: 1 } });
    expect(fetcher).toHaveBeenCalledTimes(3);
    const [drive, topology, workbook] = fetcher.mock.calls.map(([input, init]) => {
      expect(init).toMatchObject({ method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
        headers: { Authorization: 'Bearer synthetic-opaque' } });
      expect(init).not.toHaveProperty('body');
      const url = input as URL;
      expect(url.href).not.toContain('synthetic-opaque');
      expect(url.pathname).not.toContain('batchUpdate');
      return url;
    });
    expect(drive.origin + drive.pathname).toBe('https://www.googleapis.com/drive/v3/files/' + binding.fileId);
    expect(drive.searchParams.get('fields')).toContain('capabilities(canEdit)');
    expect(topology.origin + topology.pathname).toBe('https://sheets.googleapis.com/v4/spreadsheets/' + binding.fileId);
    expect(topology.searchParams.getAll('ranges')).toEqual([]);
    expect(topology.searchParams.get('fields')).not.toContain('rowData');
    expect(workbook.origin + workbook.pathname).toBe(topology.origin + topology.pathname);
    expect(workbook.searchParams.getAll('ranges')).toEqual(['NativeIdentity!A1:B6', 'NativeOperations!A1:F129', 'NativeFacts!A1:C1025']);
    expect(workbook.searchParams.get('fields')).toContain('rowData(values(userEnteredValue))');
    expect(workbook.searchParams.get('fields')).toContain('developerMetadata(metadataId,metadataKey,metadataValue,location,visibility)');
  });

  it.each([
    { ownedByMe: false }, { id: 'other-dummy-target' }, { mimeType: 'text/plain' }, { trashed: true }, { driveId: 'shared-drive' },
    { appProperties: { gt2Native: 'gt2-m1-dummy-v1', gt2Dataset: binding.datasetId } },
    { appProperties: { gt2Native: 'GT2_NATIVE_ALPHA_DUMMY', gt2Dataset: 'other-dataset' } },
    { capabilities: { canEdit: false } },
  ])('rejects a wrong Drive identity or missing permission before reading any cell (%j)', async overrides => {
    const { dummy, proof } = await harness();
    const topology = vi.spyOn(dummy.read, 'topology');
    const workbook = vi.spyOn(dummy.read, 'workbook');
    vi.spyOn(dummy.read, 'drive').mockResolvedValue({ ...owner(), ...overrides });
    await expect(new NativeSheetsAdapter(binding, dummy.read).open(proof)).rejects.toThrow('dummy Drive');
    expect(topology).not.toHaveBeenCalled();
    expect(workbook).not.toHaveBeenCalled();
  });

  it.each(['extra tab', 'missing tab', 'wrong grid', 'wrong title', 'wrong id'] as const)
  ('rejects a non-native topology before reading cell content (%s)', async issue => {
    const { dummy, proof } = await harness();
    const structure = dummy.topology();
    switch (issue) {
      case 'extra tab': structure.sheets.push(structure.sheets[0]); break;
      case 'missing tab': structure.sheets.pop(); break;
      case 'wrong grid': structure.sheets[0].properties.gridProperties.rowCount++; break;
      case 'wrong title': Reflect.set(structure.sheets[0].properties, 'title', 'Legacy'); break;
      case 'wrong id': Reflect.set(structure.sheets[0].properties, 'sheetId', 123); break;
    }
    vi.spyOn(dummy.read, 'topology').mockResolvedValue(structure);
    const workbook = vi.spyOn(dummy.read, 'workbook');
    await expect(new NativeSheetsAdapter(binding, dummy.read).open(proof)).rejects.toThrow('native-only');
    expect(workbook).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429, 503])('fails closed on HTTP %s and leaves retry to the caller', async status => {
    const { dummy, proof } = await harness();
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(owner()))
      .mockResolvedValueOnce(response(dummy.topology()))
      .mockResolvedValueOnce(new Response('opaque error body with synthetic-opaque', { status }));
    const port = googleReadPort(binding, active(), new AbortController().signal, fetcher);
    await expect(new NativeSheetsAdapter(binding, port).open(proof)).rejects.toMatchObject({
      status, message: 'Pembacaan file dummy ditolak (HTTP ' + status + ').',
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('refuses expired, aborted and off-target requests without network access', async () => {
    const signal = new AbortController();
    const { fetcher, port } = await harness(signal.signal);
    await expect(port.drive('another-dummy-id')).rejects.toThrow('luar target');
    signal.abort();
    await expect(port.drive(binding.fileId)).rejects.toMatchObject({ name: 'AbortError' });
    const expired = googleReadPort(binding, { ...active(), expiresAt: 0 }, new AbortController().signal, fetcher);
    await expect(expired.drive(binding.fileId)).rejects.toThrow('tidak aktif');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { userEnteredValue: { formulaValue: '="1"' }, formattedValue: '1' },
    { userEnteredValue: { numberValue: 1 }, formattedValue: '1' },
    { effectiveValue: { stringValue: '1' } },
  ])('rejects type coercion even when the displayed cell is correct (%j)', async cell => {
    const { dummy, proof } = await harness();
    const workbook = dummy.workbook();
    Reflect.set(workbook.sheets[0].data[0].rowData[2].values, 1, cell);
    vi.spyOn(dummy.read, 'workbook').mockResolvedValue(workbook);
    await expect(new NativeSheetsAdapter(binding, dummy.read).open(proof)).rejects.toThrow('Sel');
  });

  it('accepts the API output-only location enum and rejects changes between topology and raw read', async () => {
    const { dummy, proof } = await harness();
    const workbook = dummy.workbook();
    for (const entry of workbook.developerMetadata) Reflect.set(entry.location, 'locationType', 'SPREADSHEET');
    vi.spyOn(dummy.read, 'workbook').mockResolvedValue(workbook);
    const adapter = new NativeSheetsAdapter(binding, dummy.read);
    await expect(adapter.open(proof)).resolves.toBeDefined();
    workbook.sheets[0].properties.gridProperties.columnCount++;
    await expect(adapter.open(proof)).rejects.toThrow('native-only');
  });

  it('bounds even a streaming response without a Content-Length header', async () => {
    const { proof } = await harness();
    const body = new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array(16_000_001));
      controller.close();
    } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body));
    const port = googleReadPort(binding, active(), new AbortController().signal, fetcher);
    await expect(new NativeSheetsAdapter(binding, port).open(proof)).rejects.toThrow('melampaui batas dummy');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
