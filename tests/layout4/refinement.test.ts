import { expect, it } from 'vitest';
import { allocate, cycleActual, cycleAt } from '../../engineering/m3_1-native/payday-plan';
import { budgetAllocation, reallocateBudget, reportEvents } from '../../layout4-daily/planning-report';
import { decode } from '../../engineering/layout4/wire';
import type { State } from '../../engineering/layout4/finance';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, expense, income, opening, transfer } from './fixtures';

async function start(setup = opening) {
  const provider = new SheetsProvider('hosted-alpha');
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, setup, provider.send, OWNER,
    undefined, undefined, 'hosted-alpha');
  const client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(invitation.witness);
  return client;
}

it('reconciles the QC fixture and maps built-in expenses and transfer fees recorded before the budget', async () => {
  const client = await start({ ...opening, opening: { ...opening.opening,
    balances: [{ accountId: 'ops', amount: '100000' }, { accountId: 'save', amount: '0' }] } });
  const date = '2026-12-01';
  const drafts = [expense('25000', date), income('5000000', date),
    { ...expense('500000', date), categoryId: 'expense-household' }, expense('75000', date),
    transfer('500000', date), transfer('150000', date)];
  for (const [index, draft] of drafts.entries()) {
    await client.commit({ ...client.stamp('qc-' + index), kind: 'post',
      payload: draft.kind === 'income' ? draft : { ...draft, fee: index === 5 ? '2500' : '0' } });
  }
  await client.commit({ ...client.stamp('cycle'), kind: 'cycle', payload: { day: 1, estimate: '5000000' } });
  await client.commit({ ...client.stamp('plan'), kind: 'budget', payload: {
    start: date, preset: '70/20/10', shares: allocate('5000000', '70/20/10'),
    basis: { origin: 'salary', salary: '5000000', extra: '0', total: '5000000' },
    includeExtra: false, overageAcknowledged: false,
  } });
  expect(await client.open()).toMatchObject({ operational: '3847500', savings: '650000', tracked: '4497500',
    expenses: '600000', fees: '2500', difference: '0' });
  const state = decode<State>(client.device.read().state!.checkpoint);
  const page = await client.historySegments().next();
  if (page.done) throw new Error('Histori fixture kosong.');
  const source = reportEvents(page.value.records);
  const input = { ...source, cycle: cycleAt(date, state.payday), baseline: state.baseline.date, asOf: date,
    complete: true, accountTypes: new Map(state.accounts.map(account => [account.id, account.type])) };
  const actual = cycleActual(input)!;
  expect(actual).toMatchObject({ needs: '602500', savings: '650000', unmapped: '0', expense: '602500' });
  expect(BigInt(actual.income) - BigInt(actual.expense)).toBe(4397500n);
  expect(page.value.records.find(row => row.intent.id === 'qc-0')?.transaction?.details.category.budgetGroup).toBe('');
});

it('preserves explicit category choices and keeps ambiguous expenses available for mapping', async () => {
  const client = await start();
  const stock = decode<State>(client.device.read().state!.checkpoint).categories.find(row => row.id === 'expense-food')!;
  const make = (id: string, categoryId = 'expense-food') => ({ ...client.stamp(id), kind: 'post' as const,
    payload: { ...expense('10', '2026-12-01'), categoryId, fee: '0' } });
  await client.commit(make('before'));
  const stamp = client.stamp('mapping');
  await client.commit({ ...stamp, kind: 'category', payload: { action: 'edit', expectedVersion: stamp.expectedVersion,
    id: stock.id, categoryId: stock.id, style: { name: stock.name, icon: stock.icon, color: stock.color, budgetGroup: 'wants' } } });
  await client.commit(make('after'));
  await client.commit(make('ambiguous', 'expense-other'));
  const page = await client.historySegments().next();
  if (page.done) throw new Error('Histori fixture kosong.');
  const { metadata } = reportEvents(page.value.records);
  expect(metadata.get('before')?.expenseGroup).toBe('wants');
  expect(metadata.get('after')?.expenseGroup).toBe('wants');
  expect(metadata.get('ambiguous')?.expenseGroup).toBe('');
});

it('keeps four allocations at 100% while reporting the uncapped active obligation', () => {
  const shares = allocate('5000000', '70/20/10');
  const debt = { id: 'a', label: 'Pembiayaan', obligation: '5000000', principalPaid: '0',
    openedOn: '2026-11-01', dueOn: '2026-12-31', disbursed: false };
  expect(budgetAllocation(shares, [{ ...debt, monthlyPayment: '1000000' }], '5000000').amounts)
    .toEqual([2500000n, 1000000n, 1000000n, 500000n]);
  expect(budgetAllocation(shares, [], '5000000').amounts).toEqual([3500000n, 0n, 1000000n, 500000n]);
  expect(budgetAllocation(shares, [{ ...debt, monthlyPayment: '4000000' }], '5000000')).toMatchObject({
    amounts: [2000000n, 1500000n, 1000000n, 500000n], monthly: 4000000n, cap: 1500000n, excess: 2500000n,
    gap: 2500000n, deficit: 500000n, ratio: 8000n,
  });
  expect(reallocateBudget(shares, 100000n, 'savings')).toEqual(['3400000', '1000000', '600000']);
  expect(() => reallocateBudget(shares, 3500001n, 'wants')).toThrow();
});

it('links Catat installments to the debt and counts principal plus charges once in realization', async () => {
  const client = await start();
  const date = '2026-12-01';
  await client.commit({ ...client.stamp('schedule'), kind: 'cycle', payload: { day: 1, estimate: '5000000' } });
  await client.commit({ ...client.stamp('loan'), kind: 'debt-open', payload: {
    label: 'Utang contoh', obligation: '500000', dueOn: '2026-12-31', monthlyPayment: '100000',
  } });
  await client.commit({ ...client.stamp('installment'), kind: 'debt-pay', payload: {
    debtId: 'loan', account: 'ops', date, observedDebit: '120000',
    split: { principal: '100000', interest: '15000', admin: '5000', penalty: '0' },
  } });
  const state = decode<State>(client.device.read().state!.checkpoint);
  expect(state.pilot?.debts[0]).toMatchObject({ id: 'loan', obligation: '500000', principalPaid: '100000' });
  expect(await client.open()).toMatchObject({ operational: '780000', tracked: '860000', difference: '0' });
  const page = await client.historySegments().next();
  if (page.done) throw new Error('Histori fixture kosong.');
  const report = cycleActual({ ...reportEvents(page.value.records), cycle: cycleAt(date, state.payday), baseline: state.baseline.date,
    asOf: date, complete: true, accountTypes: new Map(state.accounts.map(account => [account.id, account.type])) });
  expect(report).toMatchObject({ installments: '120000', needs: '0', principal: '100000', expense: '20000', unknown: '0' });
});
