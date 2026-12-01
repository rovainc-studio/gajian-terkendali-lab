import { describe, expect, it } from 'vitest';
import { debtPosition, installmentRatio } from '../engineering/m3_1-native/debt-plan';
import { allocate, basisFor, budgetNeedsReview, cycleAt, cycleActual, shiftPayday } from '../engineering/m3_1-native/payday-plan';
import { controllerFor, effective, exampleWorkspace, MockNotebook, planningFacts } from '../src/v050/notebook';
import { captureNative } from '../src/v050/native-intent';
import type { Action, Workspace } from '../src/v050/notebook';

const account = 'rekening-awal';
const debit = { kind: 'pay', debtId: 'laptop', account, date: '2026-01-02', debit: '325000', due: null, split: null } as const;
const allocation = { principal: '300000', interest: '20000', admin: '5000', penalty: '0' };
const position = (state: Workspace) => debtPosition(state.debts[0], effective(state.native), state.prior, state.links, state.native.today);

function cash(state: Workspace) {
  const projection = controllerFor(state.native).projection;
  if (!projection.ok || projection.value.cashStatus !== 'confirmed') throw new Error('Kas belum terkonfirmasi');
  expect(projection.value.reconciliation.difference).toBe('0');
  return projection.value.balances.tracked;
}

describe('K06 siklus gajian dan anggaran', () => {
  it('clamps to month end and keeps a dated transition without changing the earlier period', async () => {
    expect(shiftPayday('2024-01-31', 1, 31)).toBe('2024-02-29');
    expect(shiftPayday('2025-01-31', 1, 31)).toBe('2025-02-28');
    expect(shiftPayday('2025-02-28', 1, 31)).toBe('2025-03-31');
    const mock = new MockNotebook();
    const before = mock.read();
    const revised = await mock.commit(before.native.version, { kind: 'cycle', day: 31, estimate: '7000000' });
    expect(planningFacts(revised).cycle).toEqual(planningFacts(before).cycle);
    expect(cycleAt('2026-01-25', revised.payday)).toEqual({ start: '2026-01-25', end: '2026-01-31' });
    expect(cycleAt('2026-02-27', revised.payday)).toEqual({ start: '2026-01-31', end: '2026-02-28' });
    expect(revised.plans).toEqual(before.plans);
    expect(cash(revised)).toBe(cash(before));
  });

  it('records salary separately, preserves historical mappings and keeps transfers out of expenses', async () => {
    const mock = new MockNotebook();
    const before = mock.read();
    const { actual } = planningFacts(before);
    expect(actual).toMatchObject({ salary: '6200000', extra: '450000', savings: '800000',
      expense: '2002500', principal: '500000', installments: '580000', unmapped: '2500' });
    const c = controllerFor(before.native);
    const category = before.native.categories.find(row => row.id === 'expense-food')!;
    expect(c.manageCategory({ action: 'edit', id: category.id, style: { ...category, budgetGroup: 'wants' },
      expectedVersion: before.native.version }).ok).toBe(true);
    const after = await mock.commit(before.native.version, { kind: 'native', command: captureNative(c) });
    expect(planningFacts(after).actual).toEqual(actual);
    expect(basisFor(actual, '5800000', true)).toEqual({ origin: 'salary', salary: '6200000', extra: '450000', total: '6650000' });
    expect(allocate('1', '50/30/20')).toEqual(['0', '0', '1']);
    expect(allocate('12345678901', '60/25/15')).toEqual(['7407407340', '3086419725', '1851851836']);
    expect(allocate('100', '70/20/10')).toEqual(['70', '20', '10']);
  });

  it('holds the saved plan until a corrected salary is explicitly reviewed', async () => {
    const mock = new MockNotebook();
    const before = mock.read();
    const c = controllerFor(before.native);
    const salary = c.transactions.find(row => row.details.category.id === 'income-salary')!;
    const change = c.startTransactionChange(salary.event.id);
    if (!change.ok) throw new Error('Ulasan gaji gagal');
    expect(c.changeTransaction(change.value, 'Uji batal gaji').ok).toBe(true);
    const cancelled = await mock.commit(before.native.version, { kind: 'native', command: captureNative(c) });
    const { plan, actual } = planningFacts(cancelled);
    const estimate = basisFor(actual, cancelled.estimate, false);
    expect(estimate).toMatchObject({ origin: 'estimate', total: '5800000' });
    expect(plan).toEqual(planningFacts(before).plan);
    expect(budgetNeedsReview(plan!, estimate)).toBe(true);
    const reviewed = await mock.commit(cancelled.native.version, { kind: 'budget', preset: 'manual', includeExtra: true,
      shares: ['3600000', '1400000', '900000'] });
    expect(planningFacts(reviewed).plan).toMatchObject({ basis: { total: '6250000' }, shares: ['3600000', '1400000', '900000'] });
    expect(cash(reviewed)).toBe(cash(cancelled));
    expect(c.transactions.find(row => row.event.id === salary.event.id)?.changedBy?.reason).toBe('Uji batal gaji');
  });

  it('withholds figures when the start or audit coverage is incomplete', () => {
    const input = { cycle: { start: '2026-01-01', end: '2026-02-01' }, baseline: '2026-01-02',
      complete: true, asOf: '2026-01-15', events: [], metadata: new Map(), accountTypes: new Map() };
    expect(cycleActual(input)).toBeUndefined();
    expect(cycleActual({ ...input, baseline: '2026-01-01', complete: false })).toBeUndefined();
    expect(cycleActual({ ...input, baseline: '2026-01-01' })?.expense).toBe('0');
    expect(basisFor(undefined, null, false).total).toBeNull();
  });
});

describe('K07 kewajiban dan kas', () => {
  it('keeps registration and historical evidence out of cash, posts linked disbursement only once', async () => {
    const mock = new MockNotebook();
    const before = mock.read();
    expect(position(before)).toMatchObject({ paid: '1500000', remaining: '3300000', next: { due: '2026-01-31' } });
    const shown = await mock.commit(before.native.version, { kind: 'visibility', debtId: 'sepeda' });
    expect(cash(shown)).toBe('6297500');
    const debt = { ...before.debts[0], id: 'kamera', name: 'Kamera contoh', openedOn: '2026-01-02', firstDue: '2026-01-02' };
    const registered = await mock.commit(shown.native.version, { kind: 'register', debt });
    expect(cash(registered)).toBe('6297500');
    const transfer: Action = { kind: 'disburse', debtId: 'kamera', account, date: '2026-01-02', gross: '4800000', net: '4780000', fee: '20000' };
    await expect(mock.commit(registered.native.version, { ...transfer, net: '4790000' })).rejects.toThrow();
    const funded = await mock.commit(registered.native.version, transfer);
    expect(cash(funded)).toBe('11077500');
    expect(planningFacts(funded).actual).toMatchObject({ income: '6650000', financing: '4800000', expense: '2022500' });
    await expect(mock.commit(funded.native.version, transfer)).rejects.toThrow();
    await expect(mock.commit(funded.native.version, { kind: 'remove', debtId: debt.id })).rejects.toThrow(/histori/);
  });

  it('deducts an unclassified debit once and keeps original cash during allocation and revision', async () => {
    const mock = new MockNotebook();
    const start = mock.read();
    const posted = await mock.commit(start.native.version, debit, 'debit-asli');
    expect(cash(posted)).toBe('5972500');
    expect(position(posted)).toMatchObject({ paid: '1500000', pending: true, remaining: null });
    expect(planningFacts(posted).actual).toMatchObject({ unknown: '325000', principal: '500000' });
    const intent: Action = { kind: 'allocate', debtId: 'laptop', paymentId: 'debit-asli', split: allocation, reason: 'Bukti sintetis' };
    await expect(mock.commit(posted.native.version, { ...intent, split: { ...allocation, admin: '0' } })).rejects.toThrow();
    const allocated = await mock.commit(posted.native.version, intent);
    expect(cash(allocated)).toBe('5972500');
    expect(position(allocated)).toMatchObject({ paid: '1800000', pending: false, remaining: '3000000' });
    expect(planningFacts(allocated).actual).toMatchObject({ unknown: '0', principal: '800000', expense: '2027500', installments: '905000' });
    const corrected = await mock.commit(allocated.native.version, { ...intent, reason: 'Bukti sintetis revisi',
      split: { ...allocation, principal: '290000', admin: '15000' } });
    expect(cash(corrected)).toBe('5972500');
    expect(corrected.native.audit.map(row => row.reason)).toEqual([intent.reason, 'Bukti sintetis revisi']);
    expect(position(corrected).remaining).toBe('3010000');
    expect((await mock.recover(mock.export())).native.version).toBe(corrected.native.version);
  });

  it('retains an excess historical anomaly but guards new excess principal and includes hidden debts in ratio', async () => {
    const state = exampleWorkspace();
    const mock = new MockNotebook(state);
    await expect(mock.commit(state.native.version, { ...debit, debit: '3400000',
      split: { principal: '3400000', admin: '0', interest: '0', penalty: '0' } })).rejects.toThrow(/melebihi/);
    const anomaly = await mock.commit(state.native.version, { kind: 'history', payment: { id: 'overpayment',
      debtId: 'laptop', date: '2025-10-12', debit: '4000000', split: { ...allocation, principal: '4000000', interest: '0', admin: '0' } } });
    expect(position(anomaly)).toMatchObject({ historicalExcess: true, remaining: '0' });
    expect(cash(anomaly)).toBe(cash(state));
    const pair = state.debts.map(debt => debtPosition(debt, effective(state.native), state.prior, state.links, state.native.today));
    expect(installmentRatio(pair, '6200000')).toMatchObject({ monthly: '860000', tenths: '139', partial: false });
    expect(installmentRatio(pair.slice(1), '1000000').warning).toBe(false);
    expect(installmentRatio(pair.slice(1), '999999').warning).toBe(true);
    expect(installmentRatio([{ ...pair[1], remaining: null, pending: true }], '500000')).toMatchObject({ partial: true, warning: false });
    expect(installmentRatio(pair, null).tenths).toBeNull();
  });
});

it('retains one concurrent mutation, rejects rollback and tampering and preserves reconciliation on recovery', async () => {
  const mock = new MockNotebook();
  const before = mock.read();
  const old = mock.export();
  const writes = await Promise.allSettled([mock.commit(before.native.version, debit, 'concurrent-1'),
    mock.commit(before.native.version, debit, 'concurrent-2')]);
  expect(writes.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(cash(mock.read())).toBe('5972500');
  const archive = mock.export();
  await expect(mock.recover(old)).rejects.toThrow(/lebih lama/);
  await expect(mock.recover(archive.replace('325000', '325001'))).rejects.toThrow(/berubah/);
  expect(cash(await mock.recover(archive))).toBe('5972500');
});

it('guards the 64-version boundary and refuses a Native snapshot that rewrites historic metadata', async () => {
  const initial = exampleWorkspace();
  const candidate = controllerFor(initial.native);
  expect(candidate.manageAccount({ kind: 'rename', id: account, label: 'Operasional contoh', expectedVersion: initial.native.version }).ok).toBe(true);
  const command = captureNative(candidate);
  if (command.kind !== 'account') throw new Error('Mutasi fixture bukan rekening');
  const changed = { ...command, payload: { ...command.payload, snapshot: { unexpected: true } } };
  await expect(new MockNotebook(initial).commit(initial.native.version, { kind: 'native', command: changed })).rejects.toThrow(/Struktur rekening/);
  const cap = new MockNotebook({ ...initial, native: { ...initial.native, version: 62 } });
  await cap.commit(62, { kind: 'cycle', day: 31, estimate: null });
  await expect(cap.commit(63, { kind: 'cycle', day: 28, estimate: null })).rejects.toThrow(/64 versi/);
  expect(cap.read().native.version).toBe(63);
});
