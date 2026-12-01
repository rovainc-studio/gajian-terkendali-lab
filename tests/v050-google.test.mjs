import { expect, it } from 'vitest';
import { MemoryCheckpointStore } from '../src/native-preview/alpha/incremental/checkpoint';
import { changeFor } from '../src/v050/connected/fixture';
import { verifyConnectedDummy } from '../src/v050/connected/diagnostic';
import { normalizeV050Workbook, V050Google } from '../src/v050/connected/google';
import { ReviewIncremental } from '../src/v050/incremental';
import { decodeReview } from '../src/v050/incremental-format';
import { googleFixture, testToken } from './support/v050-google.mjs';

function setup(token = testToken) {
  const mock = googleFixture();
  const newClient = (access = token) => new V050Google({ token: access, expiresAt: Date.now() + 60000 }, new AbortController().signal, mock.fetcher);
  return { mock, google: newClient(), newClient };
}

it('runs the same five-stage diagnostic through the Google transport with exact Sheets readback', async () => {
  const { google, mock } = setup();
  const passed = [];
  const local = new MemoryCheckpointStore();
  const result = await verifyConnectedDummy(google, index => passed.push(index), () => local);
  expect(passed).toEqual([0, 1, 2, 3, 4]);
  expect(mock.files.size).toBe(1);
  expect(result.opened.status).toBe('verified');
  expect(result.opened.observed).toEqual(local.read()?.accepted);
  const stored = mock.files.get(result.binding.fileId);
  expect(stored.metadata.every(row => row.location.locationType === 'SPREADSHEET')).toBe(true);
  expect(stored.sheets).toHaveLength(3);
  expect(mock.requests.filter(row => row.origin === 'https://sheets.googleapis.com' && row.method === 'GET').length).toBeLessThan(60);
}, 20_000);

it('rejects legacy markers, shared/other account, malformed grid and formulas before a write', async () => {
  const { google, mock, newClient } = setup();
  const { binding, proof, target } = await google.create();
  const client = new ReviewIncremental(target, new MemoryCheckpointStore());
  await client.pair(proof);
  const original = structuredClone(mock.files.get(binding.fileId));
  const counts = () => mock.requests.filter(row => row.origin.includes('sheets') && row.method === 'POST').length;
  const before = counts();
  const cycle = changeFor({ kind: 'cycle', day: 31, estimate: null });
  await expect(newClient('synthetic-other-account').open(binding)).rejects.toThrow(/unik/);
  await expect(google.open({ ...binding, datasetId: 'gt2-connected-' + crypto.randomUUID() })).rejects.toThrow(/Dataset/);
  mock.files.get(binding.fileId).appProperties.gt2Native = 'GT2_NATIVE_ALPHA_DUMMY';
  await expect(client.commit(cycle, proof)).rejects.toThrow(/bukan dummy/);
  mock.files.set(binding.fileId, structuredClone(original));
  mock.files.get(binding.fileId).permissions.push({ type: 'anyone', role: 'reader' });
  await expect(client.commit(cycle, proof)).rejects.toThrow(/privat/);
  mock.files.set(binding.fileId, structuredClone(original));
  mock.files.get(binding.fileId).sheets[1].properties.gridProperties.columnCount++;
  await expect(client.commit(cycle, proof)).rejects.toThrow(/grid/);
  mock.files.set(binding.fileId, structuredClone(original));
  mock.files.get(binding.fileId).sheets[2].rows[1].values[2].userEnteredValue = { formulaValue: '=1+1' };
  await expect(client.commit(cycle, proof)).rejects.toThrow(/Sel formula/);
  expect(counts()).toBe(before);
});

it('accepts only legitimate Spreadsheet guard normalization', async () => {
  const { google, mock } = setup();
  const { binding } = await google.create();
  const record = mock.files.get(binding.fileId);
  const base = { spreadsheetId: binding.fileId, developerMetadata: record.metadata,
    sheets: record.sheets.map(sheet => ({ properties: sheet.properties, data: [{ rowData: sheet.rows }] })) };
  await expect(decodeReview(binding, normalizeV050Workbook(binding, base))).resolves.toBeDefined();
  const head = structuredClone(base);
  head.developerMetadata[0].location = { locationType: 'SPREADSHEET' };
  await expect(decodeReview(binding, normalizeV050Workbook(binding, head))).resolves.toBeDefined();
  head.developerMetadata[0].location = { locationType: 'SPREADSHEET', sheetId: 1 };
  expect(() => normalizeV050Workbook(binding, head)).toThrow(/Guard/);
});

it('checks synthetic choices and detects reload by reading a trusted independent witness', async () => {
  const { google, mock } = setup();
  const { binding, proof, target } = await google.create();
  const initial = structuredClone(mock.files.get(binding.fileId));
  const client = new ReviewIncremental(target, new MemoryCheckpointStore());
  await client.pair(proof);
  const plan = changeFor({ kind: 'cycle', day: 31, estimate: '5800000' });
  await expect(client.commit({ ...plan, action: { kind: 'cycle', day: 31, estimate: '12345' } }, proof)).rejects.toThrow(/sintetis/);
  const opened = await client.commit(plan, proof);
  expect(opened.observed.version).toBe(proof.version + 1);
  mock.files.set(binding.fileId, initial);
  await expect(client.open()).rejects.toThrow(/Rollback/);
});

it('handles two prepared writers atomically and exact retries on both sides of a timeout', async () => {
  const { google, mock } = setup();
  const { target, proof } = await google.create();
  const left = new ReviewIncremental(target, new MemoryCheckpointStore());
  const right = new ReviewIncremental(target, new MemoryCheckpointStore());
  await left.pair(proof);
  await right.pair(proof);
  const a = changeFor({ kind: 'cycle', day: 30, estimate: null });
  const b = changeFor({ kind: 'cycle', day: 31, estimate: null });
  mock.holdNextWrites(2);
  const results = await Promise.allSettled([left.commit(a, proof), right.commit(b, proof)]);
  expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1);
  expect(mock.duplicates()).toBe(1);
  const loser = results[0].status === 'rejected' ? left : right;
  const conflict = await loser.open();
  expect(conflict.status).toBe('conflict-review');
  expect(conflict.workspace.native.version).toBe(proof.version);
  const accepted = await loser.acceptConflict(conflict.observed);
  expect(accepted.status).toBe('verified');
  mock.faults.before = true;
  const rebase = changeFor({ kind: 'cycle', day: 28, estimate: '7000000' });
  await expect(loser.commit(rebase, accepted.observed)).rejects.toThrow(/respons/);
  await expect(loser.commit({ ...rebase, id: 'different' }, accepted.observed)).rejects.toThrow(/Retry/);
  const retried = await loser.commit(rebase, accepted.observed);
  mock.faults.after = true;
  const lost = changeFor({ kind: 'cycle', day: 27, estimate: '5000000' });
  await expect(loser.commit(lost, retried.observed)).rejects.toThrow(/respons/);
  expect((await loser.commit(lost, retried.observed)).observed.version).toBe(retried.observed.version + 1);
  expect(mock.duplicates()).toBe(1);
});
