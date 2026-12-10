import { expect, it } from 'vitest';
import { Layout4, MemoryDevice, verifyArchive } from '../../engineering/layout4/client';
import type { LocalState } from '../../engineering/layout4/client';
import { ProofHttpResponseTooLarge } from '../../engineering/layout4/sheets-proof/http';
import { CAPACITY_FIXTURE_VERSIONS, maxVersion } from '../../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { LIMIT, bytes } from '../../engineering/layout4/wire';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, expense, income, opening, transfer } from './fixtures';

class CapacityDevice extends MemoryDevice {
  async adoptOwnedHead(revision: number, next: LocalState) { return this.compareAndSet(revision, next); }
}

it('proves the isolated write boundary, recovery without resend, and archive integrity above 512', async () => {
  const profile = 'capacity-fixture';
  const provider = new SheetsProvider(profile);
  let largestRead = 0, largestBatch = 0;
  const send: typeof provider.send = async call => {
    if (call.channel === 'writes') {
      const size = bytes(call.body ?? '');
      expect(size).toBeLessThanOrEqual(LIMIT.batchBytes);
      largestBatch = Math.max(largestBatch, size);
    }
    const value = await provider.send(call);
    if (call.channel === 'reads') {
      const size = bytes(JSON.stringify(value));
      largestRead = Math.max(largestRead, size);
      if (size > LIMIT.routineBytes) throw new ProofHttpResponseTooLarge();
    }
    return value;
  };
  const writes = () => provider.calls.filter(call => call.channel === 'writes').length;
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, send, OWNER,
    undefined, undefined, profile);
  expect(workbook.binding.datasetId).toBe('dummy-capacity-fixture-' + RUN);
  expect(maxVersion('hosted-alpha')).toBe(512);
  await expect(RestProofWorkbook.join(invitation, send, OWNER, undefined, 'hosted-alpha')).rejects.toThrow(/dummy/);

  const device = new CapacityDevice();
  const writer = new Layout4(workbook, device, clock);
  await writer.pair(invitation.witness);
  let operating = 900000n, savings = 80000n;
  for (let version = 1; version <= 512; version++) {
    const day = '2026-11-' + String(1 + version % 28).padStart(2, '0');
    const kind = version % 3;
    const payload = kind === 0 ? income('100', day) : kind === 1 ? expense('40', day) : transfer('25', day);
    if (kind === 0) operating += 100n;
    else if (kind === 1) operating -= 63n;
    else { operating -= 38n; savings += 25n; }
    await writer.commit({ ...writer.stamp('capacity-' + version), kind: 'post', payload });
  }
  const head512 = writer.witness();
  expect(head512.head.version).toBe(512);

  provider.failAck = true;
  await expect(writer.commit({ ...writer.stamp('capacity-513'), kind: 'post', payload: income('9') })).rejects.toThrow(/applied/);
  operating += 9n;
  expect(device.read().state?.pending).toBeDefined();
  const afterLostAck = writes();
  const restartedTransport = await RestProofWorkbook.join({ ...invitation, witness: head512 }, send, OWNER, undefined, profile);
  const restarted = new Layout4(restartedTransport, device, clock);
  const recovered = await restarted.retry(undefined, false);
  expect(recovered.proof.head.version).toBe(513);
  expect(recovered.projection).toMatchObject({ tracked: String(operating + savings), difference: '0' });
  expect(writes()).toBe(afterLostAck);

  const deniedTransport = await RestProofWorkbook.join({ ...invitation, witness: recovered.proof }, send, OWNER, undefined, profile);
  const denied = new Layout4(deniedTransport, new CapacityDevice(), clock);
  await denied.pair(recovered.proof);
  provider.refuseBeforeApply = true;
  await expect(denied.commit({ ...denied.stamp('capacity-unapplied'), kind: 'post', payload: income('999') })).rejects.toThrow(/not applied/);
  const pending = denied.device.read();
  const afterRejection = writes();
  await expect(denied.retry(undefined, false)).rejects.toThrow(/tanpa kirim ulang/);
  expect(denied.device.read()).toEqual(pending);
  expect(writes()).toBe(afterRejection);

  // Simulate a competing confirmed head in the fixture. Never retransmit the unresolved batch.
  await restarted.commit({ ...restarted.stamp('capacity-514'), kind: 'post', payload: expense('7') });
  operating -= 30n;
  const proof = restarted.witness();
  expect(proof.head.version).toBe(CAPACITY_FIXTURE_VERSIONS);
  expect(await denied.adoptOwnedWorkbook()).toBe('conflict');
  expect(denied.witness()).toEqual(proof);
  expect(denied.device.read().state?.pending).toBeUndefined();

  const verifiedWrites = writes();
  await expect(restarted.commit({ ...restarted.stamp('capacity-515'), kind: 'post', payload: income('1') })).rejects.toThrow(/514/);
  expect(restarted.device.read().state?.pending).toBeUndefined();
  const cold = new Layout4(deniedTransport, new CapacityDevice(), clock);
  expect(await cold.adoptOwnedWorkbook()).toBe('current');
  const archive = await cold.exportArchive();
  expect(verifyArchive(workbook.binding, archive, proof).projection).toMatchObject({
    accounts: [{ id: 'ops', amount: String(operating) }, { id: 'save', amount: String(savings) }],
    tracked: String(operating + savings), difference: '0',
  });
  expect(writes()).toBe(verifiedWrites);
  provider.guards.delete(515);
  await expect(cold.exportArchive()).rejects.toThrow(/Jumlah guard/);
  console.log(JSON.stringify({ head: 514, operating: String(operating), savings: String(savings), reconciliation: '0',
    largestRead, largestBatch, sentFixtureBatches: verifiedWrites, realProviderCalls: 0 }));
}, 120_000);
