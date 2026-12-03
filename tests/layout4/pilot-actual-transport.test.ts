import { expect, it } from 'vitest';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import { PILOT_ACTUAL_VERSIONS } from '../../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, income, opening } from './fixtures';

it('checks the live candidate profile again after topology and refuses to seed a workbook whose sharing changed', async () => {
  const provider = new SheetsProvider('pilot-actual');
  const send: typeof provider.send = async call => {
    const result = await provider.send(call);
    if (call.channel === 'reads') {
      provider.permissions = { permissions: [{ id: 'fictional-owner-permission', type: 'user', role: 'owner' },
        { id: 'viewer', type: 'anyone', role: 'reader' }] };
    }
    return result;
  };
  await expect(RestProofWorkbook.create(RUN, opening, send, OWNER, undefined, undefined, 'pilot-actual'))
    .rejects.toThrow(/privat/);
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(0);
});

it('keeps the bounded actual profile separate, stops at head 12 and never resends an unconfirmed candidate', async () => {
  const provider = new SheetsProvider('pilot-actual');
  const initial = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, 'pilot-actual');
  expect(initial.workbook.binding.datasetId).toBe('dummy-pilot-actual-' + RUN);
  for (const other of ['proof', 'pilot-fixture'] as const) {
    await expect(RestProofWorkbook.join(initial.invitation, provider.send, OWNER, undefined, other)).rejects.toThrow(/dummy/);
  }
  const client = new Layout4(initial.workbook, new MemoryDevice(), clock);
  await client.pair(initial.invitation.witness);
  const writeCount = () => provider.calls.filter(call => call.channel === 'writes').length;
  const intent = (id: string) => ({ ...client.stamp(id), kind: 'post' as const, payload: income('10') });
  for (let version = 1; version < PILOT_ACTUAL_VERSIONS; version++) await client.commit(intent('pilot-' + version));
  provider.failAck = true;
  await expect(client.commit(intent('last-allowed'))).rejects.toThrow();
  const afterAck = writeCount();
  expect((await client.retry(undefined, false)).projection).toMatchObject({ tracked: '980120', difference: '0' });
  expect(writeCount()).toBe(afterAck);
  await expect(client.commit(intent('over-bound'))).rejects.toThrow(/Batas 12 mutasi/);
  expect(client.device.read().state?.pending).toBeUndefined();
  expect(writeCount()).toBe(afterAck);

  const other = new SheetsProvider('pilot-actual');
  const seed = await RestProofWorkbook.create(RUN, opening, other.send, OWNER, undefined, undefined, 'pilot-actual');
  const replacement = new Layout4(seed.workbook, new MemoryDevice(), clock);
  await replacement.pair(seed.invitation.witness);
  other.refuseBeforeApply = true;
  await expect(replacement.commit({ ...replacement.stamp('never-applied'), kind: 'post', payload: income('10') })).rejects.toThrow();
  const prior = replacement.device.read();
  const previousWrites = other.calls.filter(call => call.channel === 'writes').length;
  await expect(replacement.retry(undefined, false)).rejects.toThrow(/tanpa kirim ulang/);
  expect(other.calls.filter(call => call.channel === 'writes')).toHaveLength(previousWrites);
  expect(replacement.device.read()).toEqual(prior);
});
