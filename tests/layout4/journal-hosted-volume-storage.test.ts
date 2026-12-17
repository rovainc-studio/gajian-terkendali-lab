import { expect, it } from 'vitest';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import { prepare, readPlan, verifyView } from '../../engineering/layout4/journal';
import type { Send } from '../../engineering/layout4/sheets-proof/protocol';
import type { State } from '../../engineering/layout4/finance';
import type { RecordEntry } from '../../engineering/layout4/finance';
import type { Archive } from '../../engineering/layout4/mock';
import { decode } from '../../engineering/layout4/wire';
import { openContinuityRollback, sealVolume } from '../../engineering/journal-continuity/archive';
import { mountedHostedVolume } from '../../engineering/journal-continuity/hosted-volume-transport';
import { hostedVolumeStorage } from '../../engineering/journal-continuity/hosted-volume-storage';
import { reserve } from '../../engineering/journal-continuity/transition';
import { binding, clock, expense, opening, post } from './fixtures';
import { activeEntries, expenseCorrectionEntry, historyCsv } from '../../layout4-daily/history-export';
import { reportEvents } from '../../layout4-daily/planning-report';

const id = 'fixture-successor-storage';
const sheetId = 3;
type Row = { values: { userEnteredValue: { stringValue: string } }[] };

it('persists and rereads only the successor delta, reconciles rollback and rejects duplicate physical guards', async () => {
  const parentClient = await Layout4.create(binding, opening, undefined, clock);
  await parentClient.commit(post(parentClient, 'awal', expense('100')));
  const root = { raw: await parentClient.exportArchive(), head: parentClient.witness() };
  const { checkpoint } = decode<Archive>(root.raw);
  const parent = sealVolume(binding.datasetId, binding.fileId, 0, root.head, checkpoint);
  const reservation = reserve(parent);
  const file = { fileId: id, ownerId: parent.ownerId, ordinal: 1, marker: reservation.marker, privateToOwner: true };
  const pointer = { ...reservation, fileId: id, phase: 'active' as const };
  const rows = new Map<number, Row>();
  const guards = new Map<number, { metadataValue?: string }>();
  let appliedBatches = 0;
  const send: Send = async call => {
    const url = new URL(call.url);
    expect(url.pathname).toMatch(new RegExp('/' + id + '(:batchUpdate)?$'));
    if (call.channel === 'reads') {
      const [, firstString, lastString] = /^A(\d+):[CF](\d+)$/.exec(url.searchParams.get('ranges')!)!;
      const first = Number(firstString) - 1;
      const grid = Array.from({ length: Number(lastString) - first }, (_, offset) => rows.get(first + offset));
      const rowData = grid[0] ? grid : [];
      return { spreadsheetId: id, developerMetadata: [...guards.values()],
        sheets: [{ properties: { sheetId }, data: [{ startRow: first, rowData }] }] };
    }
    const { requests } = JSON.parse(call.body!);
    const guard = requests.at(-1).createDeveloperMetadata.developerMetadata;
    if (guards.has(guard.metadataId)) throw Error('duplicate guard');
    for (const request of requests) {
      if (request.updateCells) rows.set(request.updateCells.start.rowIndex, request.updateCells.rows[0]);
    }
    guards.set(guard.metadataId, guard);
    appliedBatches++;
    return { spreadsheetId: id, replies: requests.map(() => ({})) };
  };
  const mount = () => hostedVolumeStorage(send, binding, file, parent, sheetId, async () => {});
  const writer = mount();
  await writer.seed({ proof: root.head, checkpoint });
  await mount().seed({ proof: root.head, checkpoint });
  expect(appliedBatches).toBe(1);

  const intent = post(parentClient, 'penerus', { ...expense('50'), budgetGroup: '' });
  const plan = readPlan(root.head, decode<State>(checkpoint), intent);
  const current = verifyView(binding, root.head, plan, parentClient.workbook.read(plan));
  const batch = prepare(root.head, current.state, current.active, current.cells, current.view.row, intent);
  const results = await Promise.allSettled([writer.append(root.head, batch), mount().append(root.head, batch)]);
  expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(appliedBatches).toBe(2);

  const previousGuard = guards.get(2)!;
  const storedSize = previousGuard.metadataValue;
  expect(Number(storedSize)).toBeGreaterThan(0);
  previousGuard.metadataValue = '12';
  await expect(mount().snapshot()).rejects.toThrow('ukuran guard');
  delete previousGuard.metadataValue;
  const reread = await mount().snapshot();
  expect(reread.records).toEqual([batch.record]);
  const rollback = openContinuityRollback(binding, root, [reread], {
    head: batch.proof, handoffs: [pointer], tail: 'clear',
  });
  expect(rollback.history.map(row => row.intent.id)).toEqual(['awal', 'penerus']);
  expect(reportEvents(rollback.history).metadata.get('penerus')?.expenseGroup).toBe('');
  expect(rollback.projection).toMatchObject({ tracked: '979804', difference: '0' });
  expect(await parentClient.exportArchive()).toBe(root.raw);
  const mountClient = () => new Layout4(mountedHostedVolume(binding, root, [], [pointer], mount(), async () => {}, 1_025),
    new MemoryDevice(), clock);
  const secondDevice = mountClient();
  await secondDevice.pair(batch.proof);
  expect(await secondDevice.review('awal')).toMatchObject({ version: 1 });
  const history: string[] = [];
  for await (const page of secondDevice.historySegments()) history.push(...page.records.map(row => row.intent.id));
  expect(history).toEqual(['awal', 'penerus']);
  await expect(secondDevice.commit({ ...secondDevice.stamp('ack-perangkat-baru'), kind: 'post', payload: expense('100') }, 'after'))
    .rejects.toThrow('Simulasi respons hilang');
  const recovered = await secondDevice.retry(undefined, false);
  expect(recovered.projection.difference).toBe('0');
  expect(appliedBatches).toBe(3);
  const freshDevice = mountClient();
  await freshDevice.pair(recovered.proof);
  expect(await freshDevice.exportArchive()).toBe(await secondDevice.exportArchive());
  const rollbackClient = new Layout4(mountedHostedVolume(binding, root, [], [pointer], mount(), async () => {}, 1_025, true),
    new MemoryDevice(), clock);
  await rollbackClient.pair(recovered.proof);
  await expect(rollbackClient.commit({ ...rollbackClient.stamp('rollback-cannot-write'), kind: 'post', payload: expense('1') }))
    .rejects.toThrow('baca-saja');
  expect(rollbackClient.device.read().state?.pending).toBeUndefined();
  expect(appliedBatches).toBe(3);
  const restore = decode<Archive>(await freshDevice.exportArchive()).records.map(raw => decode<RecordEntry>(raw));
  const entry = activeEntries(restore).find(row => row.id === 'penerus')!;
  const edited = await expenseCorrectionEntry(entry, async () => restore);
  const correction = await freshDevice.commit({ ...freshDevice.stamp('koreksi-kosong'), kind: 'correct', payload: {
    target: await freshDevice.review(entry.id), reason: 'Koreksi di perangkat baru', replacement: { ...edited.draft, amount: '60' },
  } });
  expect(correction.record.transaction?.details.category.budgetGroup).toBe('');
  const exportAfter = await freshDevice.exportArchive();
  const records = decode<Archive>(exportAfter).records.map(raw => decode<RecordEntry>(raw));
  expect(reportEvents(records).metadata.get(correction.record.transaction!.event.id)?.expenseGroup).toBe('');
  expect(historyCsv(activeEntries(records), decode<State>(decode<Archive>(exportAfter).checkpoint), records)).toContain(',60,');
  const synced = mountClient();
  await synced.pair(correction.proof);
  expect(await synced.exportArchive()).toBe(exportAfter);
  let canReachControl = true;
  const protectedClient = new Layout4(mountedHostedVolume(binding, root, [], [pointer], mount(), async () => {
    if (!canReachControl) throw Error('Kontrol jurnal tidak tersedia.');
  }, 1_025), new MemoryDevice(), clock);
  await protectedClient.pair(correction.proof);
  canReachControl = false;
  await expect(protectedClient.commit({ ...protectedClient.stamp('kontrol-hilang'), kind: 'post', payload: expense('1') }))
    .rejects.toThrow('Kontrol jurnal tidak tersedia');
  expect(protectedClient.device.read().state?.pending).toBeUndefined();
  expect(appliedBatches).toBe(4);
  guards.delete(2);
  await expect(mount().snapshot()).rejects.toThrow('guard fisik');
});
