import { describe, expect, it } from 'vitest';
import { installmentRatio } from '../engineering/m3_1-native/debt-plan';
import { dailyFacts, debtPositions, immediatePurchase, scenario } from '../src/v050/daily-planning';
import { captureNative } from '../src/v050/native-intent';
import { applyDraft, controllerFor, effective, exampleWorkspace } from '../src/v050/notebook';
import type { Workspace } from '../src/v050/notebook';
import { compareReports } from '../src/v050/report';

const account = 'rekening-awal';
const debtId = 'pinjaman-uji';
const due = '2026-01-01';
const defaultDaily = 50000n;

function addDebt(state: Workspace, monthly: string | null, installments = 1, principal = '300000') {
  return applyDraft(state, { kind: 'register', debt: { id: debtId, name: 'Pinjaman uji', openedOn: '2025-12-10',
    firstDue: due, principal, hidden: true, installments, monthly } }, 'registrasi-uji');
}

function pay(state: Workspace, id: string, debit: string, split: { principal: string; interest: string; admin: string; penalty: string } | null, paymentDue = due) {
  return applyDraft(state, { kind: 'pay', debtId, account, date: state.native.today,
    due: paymentDue, debit, split }, id);
}

function project(state: Workspace, savings = false) {
  const facts = dailyFacts(state);
  return scenario({ ...facts, covered: facts.covered && !facts.missingPrincipalSchedule,
    obligations: facts.obligations.map(row => row.remaining), reserve: savings ? facts.savingsReserve : 0n, daily: defaultDaily });
}

describe('kewajiban terjadwal hingga payday', () => {
  it('retains hidden overdue interest after the principal reaches zero and deducts an observed payment once', () => {
    const start = pay(addDebt(exampleWorkspace(), '330000'), 'bayar-pokok', '315000',
      { principal: '300000', interest: '10000', admin: '5000', penalty: '0' });
    const positions = debtPositions(start, effective(start.native));
    const debt = positions.find(row => row.debt.id === debtId);
    expect(debt).toMatchObject({ remaining: '0', settled: false, next: { due, remaining: '20000', fulfilled: '310000' } });
    expect(installmentRatio(positions, '6200000')).toMatchObject({ monthly: '1190000', partial: false });
    expect(dailyFacts(start)).toMatchObject({ operational: '3382500', obligations: [
      { due, debt: { id: debtId, hidden: true }, remaining: 20000n },
      { due: '2026-01-12', debt: { id: 'sepeda', hidden: true }, remaining: 300000n },
    ] });
    expect(project(start)).toMatchObject({ due: 320000n, forecast: 1912500n });
    const settled = pay(start, 'bayar-bunga', '20000', { principal: '0', interest: '20000', admin: '0', penalty: '0' });
    expect(debtPositions(settled, effective(settled.native)).find(row => row.debt.id === debtId))
      .toMatchObject({ remaining: '0', settled: true });
    expect(project(settled)).toMatchObject({ due: 300000n, forecast: 1912500n });
  });

  it('withholds projection for an unknown installment even if confirmed payments cover all principal', () => {
    const state = pay(addDebt(exampleWorkspace(), null), 'pokok-tanpa-nominal-jadwal', '300000',
      { principal: '300000', interest: '0', admin: '0', penalty: '0' });
    const position = debtPositions(state, effective(state.native)).find(row => row.debt.id === debtId);
    expect(position).toMatchObject({ remaining: '0', settled: false, next: { remaining: null } });
    expect(project(state)).toBeNull();
  });

  it('withholds when a linked debit has unknown allocation inside the horizon, without blocking an unrelated later slot', () => {
    const state = addDebt(exampleWorkspace(), '330000', 2);
    const later = pay(state, 'bayar-jadwal-nanti', '150000', null, '2026-02-01');
    expect(dailyFacts(later)).toMatchObject({ operational: '3547500', days: 23, obligations: [
      { due, remaining: 330000n }, { due: '2026-01-12', remaining: 300000n },
    ] });
    expect(project(later)).toMatchObject({ forecast: 1767500n });
    const relevant = pay(state, 'bayar-jadwal-sekarang', '150000', null);
    expect(project(relevant)).toBeNull();
  });

  it('withholds when all remaining scheduled payments in the horizon cannot explain unpaid principal', () => {
    const state = addDebt(exampleWorkspace(), '100000');
    expect(dailyFacts(state).missingPrincipalSchedule).toBe(true);
    expect(project(state)).toBeNull();
  });

  it('excludes an installment due on payday even when the amount is unknown', () => {
    const state = applyDraft(exampleWorkspace(), { kind: 'register', debt: { id: debtId, name: 'Bertepatan gajian',
      openedOn: '2026-01-02', firstDue: '2026-01-25', principal: '300000', hidden: false, installments: 1, monthly: null } }, 'jatah-hari-gajian');
    expect(dailyFacts(state).obligations.map(row => row.due)).toEqual(['2026-01-12']);
    expect(project(state)).toMatchObject({ forecast: 2247500n });
  });
});

describe('proyeksi dengan cadangan dan pembelian hipotetis', () => {
  it('reduces the savings reserve after a booked savings transfer without charging it twice', () => {
    const state = exampleWorkspace();
    const controller = controllerFor(state.native);
    const entry = controller.startTransaction()!;
    const destination = state.native.accounts.find(row => row.type === 'savings')!.id;
    expect(controller.post({ ...entry, draft: {
      ...entry.draft, kind: 'transfer', destination, amount: '100000', fee: '0', categoryId: 'transfer-internal',
    } }).ok).toBe(true);
    const command = captureNative(controller);
    const later = applyDraft(state, { kind: 'native', command }, command.id);
    expect(dailyFacts(state)).toMatchObject({ operational: '3697500', savingsReserve: 130000n });
    expect(dailyFacts(later)).toMatchObject({ operational: '3597500', savingsReserve: 30000n });
    expect(project(state, true)?.forecast).toBe(2117500n);
    expect(project(later, true)?.forecast).toBe(2117500n);
    expect(project(later)?.forecast).toBe(2147500n);
  });

  it('holds the optional reserve when salary changes while keeping a negative cash projection without future income', () => {
    const state = exampleWorkspace();
    const controller = controllerFor(state.native);
    const salary = controller.transactions.find(row => row.details.category.id === 'income-salary')!;
    const revision = controller.startTransactionChange(salary.event.id);
    if (!revision.ok) throw new Error('Ulasan gaji gagal');
    expect(controller.changeTransaction(revision.value, 'Gaji contoh dibatalkan').ok).toBe(true);
    const command = captureNative(controller);
    const changed = applyDraft(state, { kind: 'native', command }, command.id);
    expect(dailyFacts(changed)).toMatchObject({ operational: '-2502500', savingsReserve: null, stalePlan: true });
    expect(project(changed, true)).toBeNull();
    expect(project(changed)).toMatchObject({ forecast: -3952500n, dailyLimit: -121848n });
  });

  it('charges the entire immediate cost exactly once and distinguishes exact zero from a one-rupiah shortfall', () => {
    const baseline = project(exampleWorkspace(), true);
    expect(immediatePurchase(baseline, '2117499')).toEqual({ before: 2117500n, after: 1n, shortfall: 0n });
    expect(immediatePurchase(baseline, '2117500')).toEqual({ before: 2117500n, after: 0n, shortfall: 0n });
    expect(immediatePurchase(baseline, '2117501')).toEqual({ before: 2117500n, after: -1n, shortfall: 1n });
    expect(immediatePurchase(null, '1')).toBeNull();
    for (const invalid of ['', '0', '-5', '1.5', '9007199254740992']) expect(immediatePurchase(baseline, invalid)).toBeNull();
  });
});

it('reconciles per-transaction category contributions and counts expense days without including transfers as spending', () => {
  const state = exampleWorkspace();
  const report = compareReports(state, { start: '2025-12-25', end: '2026-01-24' }).current;
  if (!('totals' in report)) throw new Error('Laporan belum terverifikasi');
  expect(report.expenseDays).toBe(5);
  expect(report.categories.reduce((sum, row) => sum + row.amount, 0n)).toBe(2002500n);
  const food = report.categories.find(row => row.name === 'Makan')!;
  expect([...food.contributions.values()].sort()).toEqual([115000n, 325000n]);
  const fee = report.categories.find(row => row.name === 'Biaya Admin')!;
  const transfer = effective(state.native).find(row => row.kind === 'transfer')!;
  expect([...fee.contributions]).toEqual([[transfer.id, 2500n]]);
  expect(report.categories.every(row => [...row.contributions.values()].reduce((sum, amount) => sum + amount, 0n) === row.amount)).toBe(true);
});
