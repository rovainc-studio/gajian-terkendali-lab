import { expect, it } from 'vitest';
import { openContinuityRollback, openFixtureSuccessor, sealVolume } from '../../engineering/journal-continuity/archive';
import { reserve } from '../../engineering/journal-continuity/transition';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import type { LocalState } from '../../engineering/layout4/client';
import type { Archive } from '../../engineering/layout4/mock';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { decode } from '../../engineering/layout4/wire';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, expense, income, opening } from './fixtures';
import { reportEvents } from '../../layout4-daily/planning-report';

class LegacyDevice extends MemoryDevice {
  async adoptOwnedHead(revision: number, next: LocalState) { return this.compareAndSet(revision, next); }
}

it('leaves the Hosted predecessor at its terminal head and preserves rollback after the first successor transaction', async () => {
  const terminalVersion = 1_024;
  const provider = new SheetsProvider('hosted-alpha');
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER,
    undefined, undefined, 'hosted-alpha');
  const first = new Layout4(workbook, new LegacyDevice(), clock);
  await first.pair(invitation.witness);
  for (let version = 1; version <= terminalVersion; version++) {
    await first.commit({ ...first.stamp('terminal-fixture-' + version), kind: 'post', payload: income('1', '2026-11-15') });
  }

  const reopened = await RestProofWorkbook.join({ ...invitation, witness: first.witness() },
    provider.send, OWNER, undefined, 'hosted-alpha');
  const legacy = new Layout4(reopened, new LegacyDevice(), clock);
  await legacy.adoptOwnedWorkbook();
  const root = { raw: await legacy.exportArchive(), head: legacy.witness() };
  const { binding } = reopened;
  const seal = sealVolume(binding.datasetId, binding.fileId, 0, root.head, decode<Archive>(root.raw).checkpoint);
  const reservation = reserve(seal);
  const file = { fileId: 'fixture-successor-1024', ownerId: seal.ownerId, privateToOwner: true, ordinal: 1,
    marker: reservation.marker, seed: seal };
  const pointer = { ...reservation, phase: 'active' as const, fileId: file.fileId };
  expect(seal.version).toBe(terminalVersion);
  const successor = openFixtureSuccessor(binding, root, [], root.head, pointer, file, clock, []);
  const next = await successor.client.commit({ ...successor.client.stamp('successor-1025'),
    kind: 'post', payload: { ...expense('7', '2026-11-15'), fee: '0', budgetGroup: '' } });
  const volume = await successor.exportVolume();

  const writes = provider.calls.filter(call => call.channel === 'writes').length;
  await expect(legacy.commit({ ...legacy.stamp('legacy-1025'), kind: 'post', payload: income('4', '2026-11-15') }))
    .rejects.toThrow(/1024/);
  expect(legacy.device.read().state?.pending).toBeUndefined();
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(writes);
  expect(await legacy.exportArchive()).toBe(root.raw);

  const rolledBack = openContinuityRollback(binding, root, [volume], { head: next.proof, handoffs: [pointer], tail: 'clear' });
  expect(rolledBack.access).toBe('read-only');
  expect(rolledBack.history).toHaveLength(terminalVersion + 1);
  expect(new Set(rolledBack.history.map(entry => entry.intent.id)).size).toBe(terminalVersion + 1);
  expect(rolledBack.projection).toMatchObject({ tracked: '981017', expenses: '7', difference: '0' });
  expect(reportEvents(rolledBack.history).metadata.get('successor-1025')?.expenseGroup).toBe('');
  expect(() => openContinuityRollback(binding, root, [], { head: next.proof, handoffs: [pointer], tail: 'clear' }))
    .toThrow('Rantai pointer tidak lengkap');
}, 180_000);
