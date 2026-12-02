import { describe, expect, it } from 'vitest';
import { applyDraft, controllerFor, effective, exampleWorkspace, planningFacts } from '../src/v050/notebook';
import { captureNative } from '../src/v050/native-intent';
import { compareReports, reportRange } from '../src/v050/report';
import { daysToPayday, debtPositions, openInstallments, remainingAllocations, scenario } from '../src/v050/daily-planning';

const cycle = { start: '2025-12-25', end: '2026-01-24' };
const december = { start: '2025-12-01', end: '2025-12-31' };
const january = { start: '2026-01-01', end: '2026-01-31' };

describe('K08 laporan arus kas dari ledger', () => {
  it('uses inclusive calendar windows and validates leap day and custom ordering', () => {
    const state = exampleWorkspace();
    expect(reportRange(state, 'cycle', '', cycle)).toEqual(cycle);
    expect(reportRange(state, 'cycle', '2025-11-25', cycle)).toEqual({ start: '2025-11-25', end: '2025-12-24' });
    expect(reportRange(state, 'cycle', '2025-10-24', cycle)).toBeNull();
    expect(reportRange(state, 'month', '2024-02', cycle)).toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(reportRange(state, 'month', '2025-02', cycle)?.end).toBe('2025-02-28');
    expect(reportRange(state, 'year', '2025', cycle)).toEqual({ start: '2025-01-01', end: '2025-12-31' });
    expect(reportRange(state, 'custom', '', { start: '2025-02-29', end: cycle.end })).toBeNull();
    expect(reportRange(state, 'custom', '', { start: cycle.end, end: cycle.start })).toBeNull();
  });

  it('reconciles independently expected amounts and uses only equally long observed comparison days', () => {
    const { current, comparisonRange, previous } = compareReports(exampleWorkspace(), cycle);
    expect(current).toMatchObject({ status: 'partial', observed: { start: '2025-12-25', end: '2026-01-02' },
      classificationPartial: false, totals: {
        opening: 2150000n, closing: 6297500n, net: 4147500n, income: 6650000n, expense: 2002500n,
        financing: 0n, principal: 500000n, savings: 800000n, adjustments: 0n, unknown: 0n, unmapped: 2500n,
      }, categories: [
        { name: 'Kebutuhan Rumah', amount: 1320000n }, { name: 'Makan', amount: 440000n },
        { name: 'Belanja', amount: 160000n }, { name: 'Tanpa snapshot kategori', amount: 80000n },
        { name: 'Biaya Admin', amount: 2500n },
      ] });
    expect(comparisonRange).toEqual({ start: '2025-12-16', end: '2025-12-24' });
    expect(previous).toMatchObject({ status: 'complete', totals: { net: 0n, income: 0n, opening: 2150000n, closing: 2150000n }, eventIds: [] });
  });

  it('distinguishes empty historical days, clipped windows, no coverage and unconfirmed history', () => {
    const state = exampleWorkspace();
    const period = { start: '2025-10-01', end: '2025-10-26' };
    expect(compareReports(state, { start: '2025-10-24', end: '2025-10-24' }).current.status).toBe('missing');
    expect(compareReports(state, { start: '2026-01-03', end: '2026-01-03' }).current.status).toBe('missing');
    expect(compareReports(state, period)).toMatchObject({ current: { status: 'partial',
      observed: { start: '2025-10-25', end: '2025-10-26' }, totals: { net: 0n, opening: 2150000n } } });
    expect(compareReports({ ...state, native: { ...state.native, historyCoverage: 'partial' } }, cycle).current).toEqual({ status: 'unconfirmed' });
    expect(compareReports({ ...state, native: { ...state.native, historyCoverage: undefined } }, cycle).current).toEqual({ status: 'unconfirmed' });
    expect(compareReports(state, january).previous).toMatchObject({ observed: { start: '2025-12-30', end: '2025-12-31' } });
  });

  it('moves a correction across calendar and payday boundaries, preserves its snapshot, and removes a cancellation', () => {
    const base = exampleWorkspace();
    const controller = controllerFor(base.native);
    const original = controller.transactions.find(row => row.details.note === 'Belanja dapur')!;
    const change = controller.startTransactionChange(original.event.id);
    if (!change.ok) throw new Error('Ulasan transaksi gagal');
    const corrected = controller.changeTransaction(change.value, 'Uji pindah siklus', {
      ...change.value.draft, date: '2025-12-23', amount: '110000',
    });
    expect(corrected.ok).toBe(true);
    const command = captureNative(controller);
    const state = applyDraft(base, { kind: 'native', command }, command.id);
    expect(compareReports(state, january).current).toMatchObject({ totals: { expense: 162500n, opening: 6465000n, closing: 6302500n } });
    expect(compareReports(state, december).current).toMatchObject({ totals: { expense: 1835000n } });
    expect(compareReports(state, cycle).current).toMatchObject({ totals: { expense: 1887500n } });
    const prior = compareReports(state, { start: '2025-11-25', end: '2025-12-24' }).current;
    expect(prior).toMatchObject({ totals: { expense: 110000n }, categories: [{ name: 'Makan', amount: 110000n }] });
    if (!('eventIds' in prior)) throw new Error('Laporan sebelumnya tidak tersedia');
    expect(prior.eventIds).not.toContain(original.event.id);
    const next = controllerFor(state.native);
    const cancel = next.startTransactionChange(prior.eventIds[0]);
    if (!cancel.ok) throw new Error('Ulasan pembatalan gagal');
    expect(next.changeTransaction(cancel.value, 'Uji batal transaksi').ok).toBe(true);
    const cancelCommand = captureNative(next);
    const cancelled = applyDraft(state, { kind: 'native', command: cancelCommand }, cancelCommand.id);
    expect(compareReports(cancelled, { start: '2025-11-25', end: '2025-12-24' }).current).toMatchObject({ totals: { expense: 0n }, eventIds: [] });
  });

  it('uses category snapshots, not renamed definitions, in historical totals', () => {
    const base = exampleWorkspace();
    const wallet = controllerFor(base.native);
    const builtIn = base.native.categories.find(row => row.id === 'expense-food')!;
    expect(wallet.manageCategory({ action: 'create', kind: 'expense', style: { ...builtIn, name: 'Dapur contoh' },
      expectedVersion: base.native.version }).ok).toBe(true);
    const create = captureNative(wallet);
    const withCategory = applyDraft(base, { kind: 'native', command: create }, create.id);
    const category = withCategory.native.categories.find(row => row.name === 'Dapur contoh')!;
    const entry = controllerFor(withCategory.native);
    const draft = entry.startTransaction()!;
    expect(entry.post({ ...draft, draft: { ...draft.draft, categoryId: category.id, amount: '12500' } }).ok).toBe(true);
    const post = captureNative(entry);
    const state = applyDraft(withCategory, { kind: 'native', command: post }, post.id);

    const editor = controllerFor(state.native);
    expect(editor.manageCategory({ action: 'edit', id: category.id, style: { ...category, name: 'Dapur baru', budgetGroup: 'wants' },
      expectedVersion: state.native.version }).ok).toBe(true);
    const rename = captureNative(editor);
    const after = applyDraft(state, { kind: 'native', command: rename }, rename.id);
    expect(compareReports(after, cycle).current).toEqual(compareReports(state, cycle).current);
    expect(compareReports(after, cycle).current).toMatchObject({ categories: expect.arrayContaining([expect.objectContaining({ name: 'Dapur contoh', amount: 12500n })]) });
  });

  it('keeps a debit with unknown allocation separate and reallocates it without changing closing cash', () => {
    const state = exampleWorkspace();
    const pending = applyDraft(state, { kind: 'pay', debtId: 'laptop', account: 'rekening-awal', date: '2026-01-02',
      debit: '325000', due: null, split: null }, 'debit-unknown');
    expect(compareReports(pending, cycle).current).toMatchObject({ classificationPartial: true,
      totals: { unknown: 325000n, expense: 2002500n, principal: 500000n, closing: 5972500n } });
    const confirmed = applyDraft(pending, { kind: 'allocate', debtId: 'laptop', paymentId: 'debit-unknown',
      split: { principal: '300000', interest: '20000', admin: '5000', penalty: '0' }, reason: 'Bukti sintetis' }, 'debit-known');
    expect(compareReports(confirmed, cycle).current).toMatchObject({ classificationPartial: false,
      totals: { unknown: 0n, expense: 2027500n, principal: 800000n, closing: 5972500n } });
    expect(openInstallments(debtPositions(confirmed, effective(confirmed.native))).find(row => row.debt.id === 'laptop')?.remaining).toBeNull();
  });

  it('keeps a signed cash adjustment out of economic expenses', () => {
    const base = exampleWorkspace();
    const controller = controllerFor(base.native);
    const preview = controller.previewAdjustment({
      context: 'running', accountId: 'rekening-awal', observed: '3697000', effectiveOn: '2026-01-02',
    });
    if (!('confirmation' in preview)) throw new Error('Penyesuaian belum siap');
    const adjustment = controller.adjustmentCommand(preview.expectedVersion, preview.confirmation, 'Selisih kas sintetis');
    expect(controller.adjust(adjustment).ok).toBe(true);
    const command = captureNative(controller);
    const state = applyDraft(base, { kind: 'native', command }, command.id);
    expect(compareReports(state, cycle).current).toMatchObject({
      totals: { adjustments: -500n, closing: 6297000n, expense: 2002500n, net: 4147000n },
    });
  });

  it('shows gross loan financing and withheld fees independently of net cash', () => {
    const base = exampleWorkspace();
    const registered = applyDraft(base, { kind: 'register', debt: { ...base.debts[0], id: 'bridge-loan',
      name: 'Pinjaman contoh', openedOn: '2026-01-02', firstDue: '2026-01-02', principal: '1000000' } }, 'register-report-test');
    const funded = applyDraft(registered, { kind: 'disburse', debtId: 'bridge-loan', account: 'rekening-awal',
      date: '2026-01-02', gross: '1000000', net: '975000', fee: '25000' }, 'financing-report-test');
    expect(compareReports(funded, cycle).current).toMatchObject({ totals: { income: 6650000n, financing: 1000000n, expense: 2027500n,
      unmapped: 27500n, closing: 7272500n } });
  });
});

describe('sisa alokasi dan simulasi sintetis', () => {
  it('reports only remaining allocations and includes hidden obligations in the scenario horizon', () => {
    const state = exampleWorkspace();
    const facts = planningFacts(state);
    expect(remainingAllocations(facts)?.map(row => row.remaining)).toEqual([1380000n, 1390000n, 130000n]);
    expect(daysToPayday(state.native.today, facts.cycle.end)).toBe(23);
    expect(openInstallments(debtPositions(state, effective(state.native))).filter(row => row.due < facts.cycle.end))
      .toMatchObject([{ debt: { id: 'sepeda', hidden: true }, due: '2026-01-12', remaining: 300000n }]);
  });

  it('deducts reserves once and rounds negative and positive daily values down', () => {
    const input = { days: 3, operational: '103', covered: true, outflowsKnown: true, obligations: [20n, 5n], reserve: 7n, daily: 10n };
    expect(scenario(input)).toEqual({ due: 25n, free: 71n, dailyLimit: 23n, forecast: 41n });
    expect(scenario({ ...input, operational: '1' })).toEqual({ due: 25n, free: -31n, dailyLimit: -11n, forecast: -61n });
    expect(scenario({ ...input, operational: '32', daily: 0n })).toEqual({ due: 25n, free: 0n, dailyLimit: 0n, forecast: 0n });
    for (const missing of [{ obligations: [null] }, { operational: null }, { covered: false }, { outflowsKnown: false },
      { daily: null }, { reserve: null }, { days: 0 }]) expect(scenario({ ...input, ...missing })).toBeNull();
  });
});
