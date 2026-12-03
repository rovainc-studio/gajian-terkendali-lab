import { expect, it } from 'vitest';
import { Layout4, MemoryDevice, verifyArchive } from '../../engineering/layout4/client';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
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
