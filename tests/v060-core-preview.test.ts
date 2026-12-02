import { describe, expect, it } from 'vitest';
import { debtPosition } from '../engineering/m3_1-native/debt-plan';
import { calendarFacts, currentSavingsGoal } from '../src/v050/calendar';
import { applyDebtPreview, drawFacts, facilityId, makeDebtPreview, previewPeriods } from '../src/v050/debt-preview';
import { captureNative } from '../src/v050/native-intent';
import { applyDraft, controllerFor, exampleWorkspace } from '../src/v050/notebook';
import { compareReports } from '../src/v050/report';

const originalId = 'fixture-payment';
const account = 'rekening-awal';
const split = { principal: '300000', interest: '20000', admin: '5000', penalty: '0' };
const purchase = { date: '2025-12-24', account, debit: '325000', split, due: '2025-12-31' } as const;
const cycle = { start: '2025-12-25', end: '2026-01-24' };
const january = { start: '2026-01-01', end: '2026-01-31' };
const december = { start: '2025-12-01', end: '2025-12-31' };
const common = { reason: 'Bukti contoh' };

describe('koreksi dan pembatalan pembayaran di salinan', () => {
  it('restores the old account once, debits the replacement once and reconciles both affected cycles', () => {
    const start = makeDebtPreview('payments');
    const savings = start.workspace.native.accounts.find(row => row.type === 'savings')!.id;
    const request = { ...common, kind: 'payment', id: 'koreksi-uji', target: originalId, expectedVersion: start.workspace.native.version,
      replacement: { ...purchase, account: savings } } as const;
    const next = applyDebtPreview(start, request);
    expect(applyDebtPreview(next, request)).toBe(next);
    expect(next.receipts[0]).toMatchObject({ cashDelta: '255000', original: { id: originalId, status: 'posted' },
      replacement: { id: 'koreksi-uji', account: savings, date: '2025-12-24' }, previousDue: '2025-12-31', nextDue: '2025-12-31' });
    expect(next.workspace.prior).toEqual(start.source.prior);
    expect(next.workspace.native.events.find(row => row.id === originalId)).toMatchObject({ status: 'cancelled', observedDebit: '580000' });
    expect(start.source.native.events.find(row => row.id === originalId)?.status).toBe('posted');
    expect(next.workspace.links).toEqual([{ paymentId: 'koreksi-uji', due: '2025-12-31' }]);
    const positions = debtPosition(next.workspace.debts[0], next.workspace.native.events, next.workspace.prior, next.workspace.links, next.workspace.native.today);
    expect(positions).toMatchObject({ remaining: '3500000', next: { due: '2025-12-31', remaining: '240000' } });
    const impact = previewPeriods(start.workspace, next.workspace, next.receipts[0]);
    expect(impact).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'cycle', range: { start: '2025-11-25', end: '2025-12-24' },
        before: expect.objectContaining({ principal: 0n, expense: 0n }),
        after: expect.objectContaining({ principal: 300000n, expense: 25000n, net: -325000n }),
        budgetAfter: expect.objectContaining({ installments: '325000' }) }),
      expect.objectContaining({ kind: 'cycle', range: cycle,
        before: expect.objectContaining({ principal: 500000n, expense: 2002500n, closing: 6297500n }),
        after: expect.objectContaining({ principal: 0n, expense: 1922500n, closing: 6552500n }),
        budgetAfter: expect.objectContaining({ installments: '0' }),
        allocationBefore: 1380000n, allocationAfter: 1960000n }),
    ]));
  });

  it('moves an unknown allocation across calendar months and then cancels the active replacement', () => {
    const start = makeDebtPreview('payments');
    const submitted = { ...common, kind: 'payment', id: 'belum-dibagi', target: originalId,
      expectedVersion: start.workspace.native.version, replacement: { ...purchase, debit: '150000', split: null, date: '2026-01-02' } } as const;
    const next = applyDebtPreview(start, submitted);
    expect(compareReports(next.workspace, december).current).toMatchObject({ totals: { principal: 0n, closing: 7155000n } });
    expect(compareReports(next.workspace, january).current).toMatchObject({ classificationPartial: true,
      totals: { unknown: 150000n, closing: 6727500n } });
    expect(debtPosition(next.workspace.debts[0], next.workspace.native.events, next.workspace.prior, next.workspace.links, next.workspace.native.today))
      .toMatchObject({ remaining: null, next: { due: '2025-12-31', remaining: null } });
    const cancelled = applyDebtPreview(next, { ...submitted, id: 'batal-pengganti', target: 'belum-dibagi',
      expectedVersion: next.workspace.native.version, replacement: null });
    expect(compareReports(cancelled.workspace, january).current).toMatchObject({ classificationPartial: false,
      totals: { unknown: 0n, closing: 6877500n } });
    expect(cancelled.receipts[1]).toMatchObject({ original: { id: 'belum-dibagi' }, cashDelta: '150000', replacement: null });
    expect(cancelled.workspace.links).toEqual([]);
    expect(() => applyDebtPreview(cancelled, { ...submitted, id: 'batal-duplikat', expectedVersion: cancelled.workspace.native.version,
      target: 'belum-dibagi', replacement: null })).toThrow(/aktif/);
  });

  it('checks stale previews, conflicting operation IDs, historic evidence and replacement validation', () => {
    const start = makeDebtPreview('payments');
    const request = { ...common, id: 'batal-awal', kind: 'payment', target: originalId, replacement: null,
      expectedVersion: start.workspace.native.version } as const;
    const done = applyDebtPreview(start, request);
    expect(() => applyDebtPreview(done, { ...request, reason: 'Isi berbeda' })).toThrow(/ID operasi/);
    expect(() => applyDebtPreview(done, { ...request, id: 'batal-baru' })).toThrow(/Versi/);
    expect(() => applyDebtPreview(start, { ...request, target: 'fixture-before-baseline' })).toThrow(/aktif/);
    for (const replacement of [
      { ...purchase, date: '2025-10-24' }, { ...purchase, date: '2026-01-03' },
      { ...purchase, account: 'akun-tidak-ada' }, { ...purchase, due: '2026-01-12' },
      { ...purchase, debit: '324999' }, { ...purchase, debit: '5000000',
        split: { principal: '5000000', interest: '0', admin: '0', penalty: '0' } },
    ]) expect(() => applyDebtPreview(start, { ...request, replacement })).toThrow();
    expect(start.receipts).toHaveLength(0);
    const atLimit = makeDebtPreview('payments', { ...start.source, native: { ...start.source.native, version: 63 } });
    expect(() => applyDebtPreview(atLimit, { ...request, expectedVersion: 63 })).toThrow(/Batas ledger/);
  });
});

describe('pencairan bertahap contoh', () => {
  it('validates each split and the cumulative cap without inferring outstanding principal', () => {
    const start = makeDebtPreview('draws');
    const first = { ...common, kind: 'draw', id: 'termin-uji-a', reference: 'acuan-a', debtId: facilityId, account,
      date: '2025-12-24', gross: '1000000', net: '975000', fee: '25000', expectedVersion: start.workspace.native.version } as const;
    expect(() => applyDebtPreview(start, { ...first, net: '974999' })).toThrow(/rincian kas/);
    const one = applyDebtPreview(start, first);
    expect(applyDebtPreview(one, first)).toBe(one);
    expect(() => applyDebtPreview(one, { ...first, id: 'beda-id', expectedVersion: one.workspace.native.version })).toThrow(/Referensi/);
    const second = { ...first, id: 'termin-uji-b', date: '2026-01-02', reference: 'acuan-b', gross: '1400000', net: '1380000',
      fee: '20000', expectedVersion: one.workspace.native.version } as const;
    expect(() => applyDebtPreview(one, { ...second, net: '1380001', gross: '1400001' })).toThrow(/plafon/);
    const two = applyDebtPreview(one, second);
    expect(drawFacts(two.workspace, facilityId)).toMatchObject({ registered: 2400000n, gross: 2400000n,
      net: 2355000n, fee: 45000n, undrawn: 0n });
    expect(two.workspace.debts).toEqual(start.source.debts);
    expect(compareReports(two.workspace, december).current).toMatchObject({ totals: { financing: 1000000n, expense: 1750000n } });
    expect(compareReports(two.workspace, january).current).toMatchObject({ totals: { financing: 1400000n, expense: 297500n, closing: 8652500n } });
    expect(() => applyDebtPreview(two, { ...second, id: 'termin-uji-c', reference: 'acuan-c',
      expectedVersion: two.workspace.native.version })).toThrow(/plafon/);
  });
});

describe('kalender dan setoran neto', () => {
  it('separates payroll facts from planned dates and excludes hidden installments', () => {
    const state = exampleWorkspace();
    const januaryRows = calendarFacts(state, '2026-01');
    expect(januaryRows).toEqual([
      { id: 'gajian-2026-01-25', date: '2026-01-25', title: 'Gajian terjadwal', status: 'payday', amount: null },
      { id: 'laptop:2026-01-31', date: '2026-01-31', title: 'Laptop kerja', status: 'planned', amount: '560000', overdue: false },
    ]);
    expect(calendarFacts(state, '2025-12')).toEqual(expect.arrayContaining([
      expect.objectContaining({ date: '2025-12-25', status: 'recorded', amount: '6200000' }),
      expect.objectContaining({ date: '2025-12-31', status: 'covered', amount: '0' }),
    ]));
    expect(calendarFacts(state, '2026-13')).toEqual([]);
    const unverified = calendarFacts({ ...state, native: { ...state.native, historyCoverage: 'partial' } }, '2025-12');
    expect(unverified.some(row => row.status === 'recorded')).toBe(false);
    expect(unverified).toContainEqual(expect.objectContaining({ id: 'laptop:2025-12-31', status: 'unknown', amount: null }));
  });

  it('preserves partial and unknown states and shows a due-today amount', () => {
    const start = makeDebtPreview('payments');
    const base = { ...common, kind: 'payment', target: originalId, id: 'kurangi-cicilan', expectedVersion: start.workspace.native.version,
      replacement: purchase } as const;
    const partial = applyDebtPreview(start, base);
    expect(calendarFacts(partial.workspace, '2025-12')).toContainEqual(expect.objectContaining({
      id: 'laptop:2025-12-31', status: 'partial', amount: '240000', overdue: true,
    }));
    const unknown = applyDebtPreview(start, { ...base, replacement: { ...purchase, split: null } });
    expect(calendarFacts(unknown.workspace, '2025-12')).toContainEqual(expect.objectContaining({
      id: 'laptop:2025-12-31', status: 'unknown', amount: null, overdue: true,
    }));
    const debt = applyDraft(start.source, { kind: 'register', debt: { id: 'hari-ini', name: 'Cicilan hari ini',
      openedOn: '2026-01-02', firstDue: '2026-01-02', principal: '200000', installments: 2, monthly: '100000', hidden: false } }, 'tambah-jadwal-hari-ini');
    expect(calendarFacts(debt, '2026-01')).toContainEqual(expect.objectContaining({
      id: 'hari-ini:2026-01-02', status: 'due', amount: '100000',
    }));
  });

  it('uses net savings movements and separates a confirmed target from missing ledger coverage', () => {
    const state = exampleWorkspace();
    expect(currentSavingsGoal(state)).toMatchObject({ net: 800000n, target: 930000n, remaining: 130000n, stale: false });
    const controller = controllerFor(state.native);
    const command = controller.startTransaction()!;
    const savings = state.native.accounts.find(row => row.type === 'savings')!.id;
    expect(controller.post({ ...command, draft: { ...command.draft, kind: 'transfer',
      account: savings, destination: account, amount: '1000000', categoryId: 'transfer-internal', fee: '0' } }).ok).toBe(true);
    const captured = captureNative(controller);
    const withdrawn = applyDraft(state, { kind: 'native', command: captured }, captured.id);
    expect(currentSavingsGoal(withdrawn)).toMatchObject({ net: -200000n, target: 930000n, remaining: 1130000n });
    expect(currentSavingsGoal({ ...state, plans: [] })).toMatchObject({ net: 800000n, target: null, remaining: null });
    const plan = state.plans[0];
    expect(currentSavingsGoal({ ...state, plans: [{ ...plan, basis: { ...plan.basis, salary: '1' } }] }))
      .toMatchObject({ net: 800000n, target: 930000n, remaining: null, stale: true });
    expect(currentSavingsGoal({ ...state, native: { ...state.native, historyCoverage: 'partial' } }))
      .toMatchObject({ net: null, target: 930000n, remaining: null });
  });
});
