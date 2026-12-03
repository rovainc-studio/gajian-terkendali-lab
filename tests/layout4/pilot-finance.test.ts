import { expect, it } from 'vitest';
import { Layout4, MemoryDevice, verifyArchive } from '../../engineering/layout4/client';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { denseOffsets } from '../../engineering/layout4/sheets-grid';
import { decode } from '../../engineering/layout4/wire';
import type { Intent, State } from '../../engineering/layout4/finance';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, income, opening, transfer } from './fixtures';

it('reconciles pilot account adjustment, transfer, budget and one-debit installment through verified REST history', async () => {
  const provider = new SheetsProvider('pilot-fixture');
  const { invitation, workbook } = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, 'pilot-fixture');
  const client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(invitation.witness);
  const at = '2026-12-01';
  const split = { principal: '80', interest: '15', admin: '5', penalty: '0' };
  const state = () => decode<State>(client.device.read().state!.checkpoint);
  const writes = () => provider.calls.filter(call => call.channel === 'writes').length;
  const add = async (intent: Intent, cash: string) => {
    const saved = await client.commit(intent);
    expect(saved.projection).toMatchObject({ tracked: cash, difference: '0' });
  };

  await add({ ...client.stamp('open-loan'), kind: 'debt-open', payload: { label: 'Cicilan uji', obligation: '400', dueOn: at } }, '980000');
  await add({ ...client.stamp('disburse-loan'), kind: 'debt-disburse', payload: {
    debtId: 'open-loan', account: 'ops', date: at, net: '390', fee: '10',
  } }, '980390');
  await add({ ...client.stamp('adjust-cash'), kind: 'adjustment', payload: {
    account: 'ops', date: at, delta: '-20', reason: 'Selisih hitung kas latihan',
  } }, '980370');
  await add({ ...client.stamp('transfer-net'), kind: 'post', payload: { ...transfer('250', at), received: '240', fee: '5' } }, '980355');
  expect((await client.open()).fees).toBe('15');
  const beforeZero = writes();
  await expect(client.commit({ ...client.stamp('transfer-zero'), kind: 'post', payload: {
    ...transfer('250', at), received: '0', fee: '5',
  } })).rejects.toThrow();
  expect(writes()).toBe(beforeZero);

  provider.failAck = true;
  const request: Intent = { ...client.stamp('payment'), kind: 'debt-pay', payload: {
    debtId: 'open-loan', account: 'ops', date: at, observedDebit: '100',
  } };
  await expect(client.commit(request)).rejects.toThrow();
  const acknowledged = writes();
  expect((await client.retry()).projection).toMatchObject({ tracked: '980255', difference: '0' });
  expect(writes()).toBe(acknowledged);
  expect(state().pilot).toMatchObject({ unknown: '100', principal: '0', unallocated: [{ id: 'payment' }] });
  await expect(client.commit({ ...client.stamp('bad-split'), kind: 'debt-allocate', payload: {
    paymentId: 'payment', reason: 'Rujukan', split: { ...split, principal: '81' },
  } })).rejects.toThrow(/cash_fact_conflict/);
  expect(writes()).toBe(acknowledged);
  await add({ ...client.stamp('allocation'), kind: 'debt-allocate', payload: { paymentId: 'payment', split, reason: 'Rujukan' } }, '980255');
  expect(state().pilot).toMatchObject({ unknown: '0', principal: '80', financingCosts: '30',
    debts: [{ principalPaid: '80' }], unallocated: [] });

  await add({ ...client.stamp('payday'), kind: 'cycle', payload: { day: 1, estimate: '800' } }, '980255');
  await add({ ...client.stamp('salary'), kind: 'post', payload: income('1000', at) }, '981255');
  await add({ ...client.stamp('allocation-plan'), kind: 'budget', payload: { start: at,
    preset: '50/30/20', basis: { origin: 'salary', salary: '1000', extra: '0', total: '1000' }, shares: ['500', '300', '200'],
    includeExtra: false, overageAcknowledged: false,
  } }, '981255');
  expect(state().pilot?.budgets[0].shares).toEqual(['500', '300', '200']);
  const witness = client.witness();
  const newBook = await RestProofWorkbook.join({ ...invitation, witness }, provider.send, OWNER, undefined, 'pilot-fixture');
  const replacement = new Layout4(newBook, new MemoryDevice(), clock);
  expect(await replacement.pair(witness)).toMatchObject({ tracked: '981255', difference: '0' });
  const page = await replacement.historySegments().next();
  expect(page.value?.records.find(row => row.intent.id === 'allocation')?.reclassified?.allocation).toMatchObject(split);
  const archive = await replacement.exportArchive();
  expect(verifyArchive(newBook.binding, archive, witness).projection).toMatchObject({ tracked: '981255', difference: '0' });
});

it('posts only the observed debit for reviewed zero receipts and preserves it through audit and replay', async () => {
  const provider = new SheetsProvider('pilot-fixture');
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, 'pilot-fixture');
  const client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(invitation.witness);
  const reviewed = { ...transfer('500', '2026-12-01'), received: '0', fee: '0', observedDebit: '93' };
  const first = await client.commit({ ...client.stamp('review-zero'), kind: 'post', payload: reviewed });
  expect(first.projection).toMatchObject({ tracked: '979907', savings: '80000', fees: '0', difference: '0' });
  const corrected = await client.commit({ ...client.stamp('correct-zero'), kind: 'correct', payload: {
    target: await client.review('review-zero'), replacement: { ...reviewed, observedDebit: '73' }, reason: 'Bukti debit terverifikasi',
  } });
  expect(corrected.projection).toMatchObject({ tracked: '979927', savings: '80000', fees: '0', difference: '0' });
  const cancelled = await client.commit({ ...client.stamp('cancel-zero'), kind: 'cancel', payload: {
    target: await client.review('transaction.correct-zero'), reason: 'Catatan latihan dibatalkan',
  } });
  expect(cancelled.projection).toMatchObject({ tracked: '980000', savings: '80000', fees: '0', difference: '0' });
  expect(verifyArchive(workbook.binding, await client.exportArchive(), cancelled.proof).projection).toEqual(cancelled.projection);

  const actualProvider = new SheetsProvider('pilot-actual');
  const actual = await RestProofWorkbook.create(RUN, opening, actualProvider.send, OWNER, undefined, undefined, 'pilot-actual');
  const bounded = new Layout4(actual.workbook, new MemoryDevice(), clock);
  await bounded.pair(actual.invitation.witness);
  await expect(bounded.commit({ ...bounded.stamp('not-approved'), kind: 'post', payload: reviewed })).rejects.toThrow(/khusus fixture/);
  expect(actualProvider.calls.filter(call => call.channel === 'writes')).toHaveLength(1);
});

it('requires authenticated zero closing balance to archive a fixture account and protects the historic evidence after restore', async () => {
  const provider = new SheetsProvider('pilot-fixture');
  const setup = { ...opening, opening: { ...opening.opening,
    accounts: [...opening.opening.accounts, { id: 'park', label: 'Rekening cadangan', type: 'operational' as const }],
    balances: [opening.opening.balances[0], { accountId: 'park', amount: '0' }, opening.opening.balances[1]],
  } };
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, setup, provider.send, OWNER, undefined, undefined, 'pilot-fixture');
  let now = clock();
  const client = new Layout4(workbook, new MemoryDevice(), () => now);
  await client.pair(invitation.witness);
  const move = (id: string, account: string, destination: string, day = '2026-11-20') => client.commit({
    ...client.stamp(id), kind: 'post', payload: { ...transfer('110', day), account, destination, fee: '0' },
  });
  await move('to-park', 'ops', 'park');
  await move('from-park', 'park', 'ops');
  const change = (id: string, accountId: string, kind: 'archive' | 'restore'): Intent => {
    const stamp = client.stamp(id);
    return { ...stamp, kind: 'account', payload: { kind, expectedVersion: stamp.expectedVersion, id: accountId, accountId } };
  };
  const before = provider.calls.filter(call => call.channel === 'writes').length;
  await expect(client.commit(change('cannot-archive', 'ops', 'archive'))).rejects.toThrow(/Saldo rekening saat ini/);
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(before);
  const [index] = denseOffsets(['t/a:park/1']);
  const root = provider.cells.get(index)!;
  provider.tamper('t/a:park/1', { userEnteredValue: { stringValue: '[]' } });
  await expect(client.commit(change('archive-tampered', 'park', 'archive'))).rejects.toThrow(/Bukti saldo historis/);
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(before);
  provider.tamper('t/a:park/1', root);
  await move('to-park-today', 'ops', 'park', '2026-12-01');
  await move('from-park-today', 'park', 'ops', '2026-12-01');
  await expect(client.commit(change('archive-today', 'park', 'archive'))).rejects.toThrow(/aktivitas hari ini/);
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(before + 2);
  now = new Date('2026-12-02T10:00:00.000Z');
  await client.commit({ ...client.stamp('zero-to-park'), kind: 'post', payload: {
    ...transfer('110', '2026-12-02'), destination: 'park', fee: '0', received: '0', observedDebit: '15',
  } });
  await expect(client.commit(change('archive-zero-receipt', 'park', 'archive'))).rejects.toThrow(/aktivitas hari ini/);
  expect(provider.calls.filter(call => call.channel === 'writes')).toHaveLength(before + 3);
  await client.commit({ ...client.stamp('cancel-zero-park'), kind: 'cancel', payload: {
    target: await client.review('zero-to-park'), reason: 'Uji koreksi sebelum arsip',
  } });
  now = new Date('2026-12-03T10:00:00.000Z');
  await client.commit(change('archive-park', 'park', 'archive'));
  const state = () => decode<State>(client.device.read().state!.checkpoint);
  expect(state().accounts.find(row => row.id === 'park')?.statusChanges.at(-1)).toMatchObject({
    status: 'archived', evidence: { amount: '0', asOf: '2026-12-02', status: 'confirmed' },
  });
  await client.commit(change('restore-park', 'park', 'restore'));
  await expect(client.commit({
    ...client.stamp('cancel-history'), kind: 'cancel', payload: { target: await client.review('to-park'), reason: 'Uji bukti lama' },
  })).rejects.toThrow(/saldo Rp0 yang menjadi bukti arsip/);
  expect(client.device.read().state?.pending).toBeUndefined();
  expect(verifyArchive(workbook.binding, await client.exportArchive(), client.witness()).projection)
    .toMatchObject({ tracked: '980000', difference: '0', accounts: expect.arrayContaining([{ id: 'park', amount: '0' }]) });
});
