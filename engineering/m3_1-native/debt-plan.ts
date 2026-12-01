import { parseBusinessDate } from './business-date';
import type { LedgerEvent } from './ledger-events';
import type { RepaymentSplit } from './adjustment-engine';
import { requireIdr, shiftPayday } from './payday-plan';

export type Debt = Readonly<{
  id: string; name: string; openedOn: string; principal: string; hidden: boolean;
  firstDue: string; installments: number; monthly: string | null; removed?: boolean;
}>;
export type PriorPayment = Readonly<{ id: string; debtId: string; date: string; debit: string; split: RepaymentSplit | null }>;
export type DueLink = Readonly<{ paymentId: string; due: string }>;
type PaymentEvent = Extract<LedgerEvent, { kind: 'repayment' | 'observed_repayment' }>;

export function splitDebit(split: RepaymentSplit) {
  return [split.principal, split.interest, split.admin, split.penalty].reduce((sum, value) => sum + requireIdr(value), 0n);
}

export function validateDebt(debt: Debt) {
  requireIdr(debt.principal, 'positive');
  if (debt.monthly !== null) requireIdr(debt.monthly, 'positive');
  if (!debt.name.trim() || !parseBusinessDate(debt.openedOn).ok || !parseBusinessDate(debt.firstDue).ok ||
    debt.firstDue < debt.openedOn || !Number.isInteger(debt.installments) || debt.installments < 1 || debt.installments > 120) {
    throw new Error('Periksa nama utang, tanggal pembukaan, dan jadwal sintetis.');
  }
  shiftPayday(debt.firstDue, debt.installments - 1, +debt.firstDue.slice(-2));
}

export function debtPosition(debt: Debt, events: readonly LedgerEvent[], historical: readonly PriorPayment[], links: readonly DueLink[], today: string) {
  const dueFor = (id: string) => links.find(link => link.paymentId === id)?.due;
  const prior = historical.filter(payment => payment.debtId === debt.id && payment.date <= today)
    .map(payment => ({ ...payment, due: dueFor(payment.id) }));
  const effective = events.filter((event): event is PaymentEvent =>
    (event.kind === 'repayment' || event.kind === 'observed_repayment') && event.debtId === debt.id &&
    event.date <= today && (event.status === 'posted' || event.status === 'imported'));
  const paymentRows = effective.map(event => {
    const split = event.kind === 'repayment' ? { principal: event.principal, interest: event.interest,
      admin: event.admin, penalty: event.penalty } : event.allocation;
    const debit = event.observedDebit ?? (split ? splitDebit(split).toString() : '0');
    return { id: event.id, date: event.date, split, debit, due: dueFor(event.id) };
  });
  const knownHistorical = prior.reduce((sum, row) => sum + BigInt(row.split?.principal ?? '0'), 0n);
  const principal = paymentRows.reduce((sum, row) => sum + BigInt(row.split?.principal ?? '0'), knownHistorical);
  const pending = prior.some(row => !row.split) || paymentRows.some(row => !row.split);
  const obligation = BigInt(debt.principal);
  const difference = obligation - principal;
  const scheduled = Array.from({ length: debt.installments }, (_, index) => {
    const due = shiftPayday(debt.firstDue, index, +debt.firstDue.slice(-2));
    const linked = [...prior, ...paymentRows].filter(row => row.due === due);
    const pending = linked.some(row => !row.split);
    // Provisional K07 rule for this local draft. Only confirmed principal and interest satisfy a slot.
    const fulfilled = linked.reduce((sum, row) =>
      sum + (row.split ? BigInt(row.split.principal) + BigInt(row.split.interest) : 0n), 0n);
    const amount = debt.monthly === null ? null : BigInt(debt.monthly);
    const status: 'unknown' | 'covered' | 'partial' | 'late' | 'planned' = amount === null ? 'unknown' :
      fulfilled >= amount ? 'covered' : fulfilled > 0n ? 'partial' : pending ? 'unknown' : due < today ? 'late' : 'planned';
    return { due, fulfilled: fulfilled.toString(), pending, status };
  });
  return { debt, effective: paymentRows, prior, pending, paid: principal.toString(),
    remaining: pending ? null : (difference > 0n ? difference : 0n).toString(),
    historicalExcess: knownHistorical > obligation, excess: difference < 0n,
    scheduled, next: scheduled.find(item => item.status !== 'covered') };
}

export function installmentRatio(positions: readonly ReturnType<typeof debtPosition>[], salary: string | null) {
  const active = positions.filter(item => !item.debt.removed && item.remaining !== '0');
  const known = active.reduce((sum, item) => sum + BigInt(item.debt.monthly ?? '0'), 0n);
  const partial = active.some(item => item.pending || item.debt.monthly === null);
  const denominator = salary === null ? 0n : requireIdr(salary);
  const tenths = denominator ? (known * 1000n + denominator / 2n) / denominator : null;
  return { monthly: known.toString(), partial, tenths: tenths?.toString() ?? null,
    warning: !partial && denominator > 0n && known * 100n > denominator * 30n };
}

export function enforcePrincipal(debt: Debt, events: readonly LedgerEvent[], prior: readonly PriorPayment[], today: string, split: RepaymentSplit, replacing?: string) {
  const position = debtPosition(debt, events.filter(event => event.id !== replacing), prior, [], today);
  const newPrincipal = requireIdr(split.principal);
  const capacity = BigInt(debt.principal) - BigInt(position.paid);
  if (newPrincipal > 0n && (newPrincipal > capacity || position.pending && !replacing)) {
    throw new Error(position.pending && !replacing
      ? 'Alokasikan pembayaran sebelumnya sebelum menambah pokok baru.'
      : 'Pokok baru melebihi sisa pokok yang tercatat.');
  }
}
