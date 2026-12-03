import { expect, it } from 'vitest';
import { Layout4, MemoryDevice, verifyArchive } from '../../engineering/layout4/client';
import type { Draft, Intent } from '../../engineering/layout4/finance';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { archivePageFields, gridFields } from '../../engineering/layout4/sheets-proof/protocol';
import { LIMIT, bytes } from '../../engineering/layout4/wire';
import { canonicalOperation } from '../../engineering/m3_1-native/operation-audit';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, expense, income, opening, transfer } from './fixtures';

it('keeps the mixed pilot workload within physical limits and audits corrections across closed segments', async () => {
  const provider = new SheetsProvider('pilot-fixture');
  let bytesRead = 0;
  let maximumBatch = 0;
  const send: typeof provider.send = async call => {
    const response = await provider.send(call);
    if (call.channel === 'reads') bytesRead += bytes(JSON.stringify(response));
    if (call.channel === 'writes') maximumBatch = Math.max(maximumBatch, bytes(call.body!));
    return response;
  };
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, send, OWNER,
    undefined, undefined, 'pilot-fixture');
  const writer = new Layout4(workbook, new MemoryDevice(), clock);
  await writer.pair(invitation.witness);

  const balances = { ops: 900000n, save: 80000n };
  const effective = new Map<string, Draft>();
  const accumulate = (transaction: Draft, sign: bigint) => {
    const amount = BigInt(transaction.amount);
    const fee = BigInt(transaction.fee ?? '0');
    if (transaction.kind === 'income') balances.ops += sign * amount;
    else {
      balances.ops -= sign * (amount + fee);
      if (transaction.kind === 'transfer') balances.save += sign * BigInt(transaction.received ?? transaction.amount);
    }
  };
  const commit = async (intent: Intent) => {
    const before = provider.calls.length;
    const beforeBytes = bytesRead;
    await writer.commit(intent);
    expect(provider.calls.slice(before).map(call => call.channel)).toEqual(['reads', 'writes', 'reads']);
    expect(bytesRead - beforeBytes).toBeLessThanOrEqual(LIMIT.routineBytes);
  };

  for (let version = 1; version <= 512; version++) {
    const id = 'mixed-' + version;
    const date = '2026-11-' + String(version % 27 + 1).padStart(2, '0');
    const amount = String(version % 97 + 20);
    const stamp = writer.stamp(id);
    if (version === 301 || version === 401) {
      const original = version === 301 ? 'mixed-2' : 'mixed-5';
      const target = await writer.review(original);
      expect(target.version).toBe(version === 301 ? 2 : 5);
      expect(writer.witness().head.active.first).toBeGreaterThan(target.version);
      expect(canonicalOperation({ operationId: stamp.id, actorId: stamp.actorId, recordedAt: stamp.recordedAt,
        expectedVersion: stamp.expectedVersion, reason: 'Pemeriksaan kontrak lama',
        payload: { kind: 'cancel_transaction', target: { event: target.event, originalId: target.originalId } },
      })).toMatchObject({ ok: false, error: { code: 'invalid_reference' } });
      const old = effective.get(original)!;
      effective.delete(original);
      accumulate(old, -1n);
      if (version === 301) {
        const replacement = { ...transfer('120', date), received: '114', fee: '4' };
        await commit({ ...stamp, kind: 'correct', payload: { target, replacement, reason: 'Koreksi struk lama' } });
        effective.set(id, replacement);
        accumulate(replacement, 1n);
      } else {
        await commit({ ...stamp, kind: 'cancel', payload: { target, reason: 'Batalkan pencatatan ganda' } });
      }
      continue;
    }
    const note = ('Catatan ' + version + ' · kopi, biaya & struk 🧾 ').repeat(2).trim();
    const payload = version % 3 === 0 ? { ...income(amount, date), note } :
      version % 3 === 1 ? { ...expense(amount, date), note, fee: '2' } :
        { ...transfer(amount, date), note, received: String(Number(amount) - 1), fee: '2' };
    await commit({ ...stamp, kind: 'post', payload });
    effective.set(id, payload);
    accumulate(payload, 1n);
  }

  const witness = writer.witness();
  expect(witness.head.version).toBe(512);
  expect(witness.head.active.segment).toBeGreaterThanOrEqual(2);
  const connected = await RestProofWorkbook.join({ ...invitation, witness }, send, OWNER, undefined, 'pilot-fixture');
  const replacement = new Layout4(connected, new MemoryDevice(), clock);
  const expected = { tracked: String(balances.ops + balances.save), count: effective.size, difference: '0',
    accounts: [{ id: 'ops', amount: String(balances.ops) }, { id: 'save', amount: String(balances.save) }] };
  expect(await replacement.pair(witness)).toMatchObject(expected);
  let auditRows = 0;
  for await (const page of replacement.historySegments()) {
    expect(page.proofDigest).toBe(witness.digest);
    auditRows += page.records.filter(row => row.audit !== null).length;
  }
  expect(auditRows).toBe(2);
  const beforeExport = provider.calls.length;
  expect(verifyArchive(connected.binding, await replacement.exportArchive(), witness).projection).toMatchObject(expected);
  const archiveFields = provider.calls.slice(beforeExport).filter(call => call.channel === 'reads')
    .map(call => new URL(call.url).searchParams.get('fields'));
  expect(archiveFields).toEqual([gridFields, ...Array(65).fill(archivePageFields), gridFields]);
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(513);
  expect(maximumBatch).toBeLessThanOrEqual(LIMIT.batchBytes);
}, 60000);
