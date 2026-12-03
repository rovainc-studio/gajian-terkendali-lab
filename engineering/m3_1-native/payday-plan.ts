import { addCalendarDays, parseBusinessDate } from './business-date';
import { classifyFlows } from './ledger-events';
import type { LedgerEvent } from './ledger-events';
import { parseIdr } from './money';

export type PaydayRule = Readonly<{ from: string; day: number }>;
export type Cycle = Readonly<{ start: string; end: string }>;
export type BudgetShares = readonly [string, string, string];
export const budgetPresets = {
  '50/30/20': [50n, 30n, 20n], '60/25/15': [60n, 25n, 15n], '70/20/10': [70n, 20n, 10n],
} as const;
export type BudgetPreset = keyof typeof budgetPresets;
export type BudgetBasis = Readonly<{ origin: 'salary' | 'estimate' | 'missing'; salary: string | null; extra: string; total: string | null }>;
export type BudgetPlan = Readonly<{
  start: string; version: number; overageAcknowledged: boolean; includeExtra: boolean; basis: BudgetBasis; shares: BudgetShares; preset: BudgetPreset | 'manual';
}>;

export function requireIdr(value: unknown, kind: 'signed' | 'nonnegative' | 'positive' = 'nonnegative') {
  const parsed = parseIdr(value, kind);
  if (!parsed.ok) throw new Error('Gunakan nominal rupiah bulat dalam batas yang didukung.');
  return BigInt(parsed.value);
}

export function shiftPayday(date: string, months: number, day: number) {
  if (!parseBusinessDate(date).ok || !Number.isInteger(months) || !Number.isInteger(day) || day < 1 || day > 31) {
    throw new Error('Hari gajian harus antara 1 dan 31.');
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1 + months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const result = new Date(Date.UTC(year, month, Math.min(day, last))).toISOString().slice(0, 10);
  if (!parseBusinessDate(result).ok) throw new Error('Siklus berada di luar cakupan tanggal.');
  return result;
}

export function cycleAt(date: string, rules: readonly PaydayRule[]): Cycle {
  let index = rules.length - 1;
  while (index >= 0 && rules[index].from > date) index--;
  if (index < 0) throw new Error('Siklus belum tersedia pada tanggal tersebut.');
  const rule = rules[index];
  const anchor = shiftPayday(date, 0, rule.day);
  const naturalStart = date < anchor
    ? rule.from.slice(0, 7) === date.slice(0, 7) ? rule.from : shiftPayday(date, -1, rule.day)
    : anchor;
  const naturalEnd = date < anchor ? anchor : shiftPayday(date, 1, rule.day);
  const change = rules[index + 1]?.from;
  return { start: naturalStart < rule.from ? rule.from : naturalStart,
    end: change && change < naturalEnd ? change : naturalEnd };
}

export function preceding(cycle: Cycle, rules: readonly PaydayRule[]) {
  const before = addCalendarDays(cycle.start, -1);
  return before.ok && rules.some(rule => rule.from <= before.value) ? cycleAt(before.value, rules) : undefined;
}

export function cyclesThrough(date: string, rules: readonly PaydayRule[]) {
  if (!rules.some(rule => rule.from <= date)) return [];
  const current = cycleAt(date, rules);
  const cycles = [current];
  for (let previous = preceding(current, rules); previous; previous = preceding(previous, rules)) {
    cycles.push(previous);
  }
  return cycles;
}

export function comparablePeriods(period: Cycle, baseline: string, today: string) {
  const tomorrow = addCalendarDays(today, 1);
  if (!tomorrow.ok || ![period.start, period.end, baseline].every(value => parseBusinessDate(value).ok)) return;
  const end = period.end < tomorrow.value ? period.end : tomorrow.value;
  if (period.start < baseline || period.start >= end) return;
  const days = (Date.parse(end) - Date.parse(period.start)) / 86_400_000;
  const start = addCalendarDays(period.start, -days);
  if (!start.ok || start.value < baseline) return;
  return { current: { start: period.start, end }, previous: { start: start.value, end: period.start }, days };
}

export type PlanningTransaction = {
  incomeCategory?: string;
  expenseGroup?: 'needs' | 'wants' | 'debt' | '';
  feeGroup?: 'needs' | 'wants' | 'debt' | '';
};

export function cycleActual(input: {
  cycle: Cycle; baseline: string; asOf: string; complete: boolean;
  events: readonly LedgerEvent[]; metadata: ReadonlyMap<string, PlanningTransaction>;
  accountTypes: ReadonlyMap<string, 'operational' | 'savings'>;
}) {
  const { cycle, asOf, metadata, accountTypes } = input;
  if (!input.complete || input.baseline > cycle.start || asOf < cycle.start) return undefined;
  let salary = 0n, extra = 0n, needs = 0n, wants = 0n, installment = 0n, savings = 0n, unmapped = 0n;
  let unknown = 0n, expense = 0n, principal = 0n, financing = 0n, adjustment = 0n;
  const assign = (group: PlanningTransaction['expenseGroup'], value: bigint) => {
    if (group === 'needs') needs += value;
    else if (group === 'wants') wants += value;
    else if (group === 'debt') installment += value;
    else unmapped += value;
  };
  for (const entry of input.events) {
    if (entry.date < cycle.start || entry.date >= cycle.end || entry.date > asOf ||
      (entry.status !== 'posted' && entry.status !== 'imported')) continue;
    const flow = classifyFlows(entry);
    const meta = metadata.get(entry.id);
    if (entry.kind === 'income') {
      if (meta?.incomeCategory === 'income-salary') salary += BigInt(entry.amount);
      else extra += BigInt(entry.amount);
    }
    assign(meta?.expenseGroup, flow.ordinaryExpenses ?? 0n);
    assign(meta?.feeGroup, flow.transactionFees ?? 0n);
    if (entry.kind === 'repayment' || (entry.kind === 'observed_repayment' && entry.allocation)) {
      installment += (flow.principalRepayment ?? 0n) + (flow.financingFees ?? 0n);
    } else {
      unmapped += flow.financingFees ?? 0n;
    }
    if (entry.kind === 'transfer' && entry.received !== '0') {
      const from = accountTypes.get(entry.account);
      const to = accountTypes.get(entry.destination);
      if (from === 'operational' && to === 'savings') savings += BigInt(entry.received ?? entry.sent);
      if (from === 'savings' && to === 'operational') savings -= BigInt(entry.sent);
    }
    expense += (flow.ordinaryExpenses ?? 0n) + (flow.transactionFees ?? 0n) + (flow.financingFees ?? 0n);
    principal += flow.principalRepayment ?? 0n;
    financing += flow.loanDisbursement ?? 0n;
    unknown += flow.unclassifiedOutflow ?? 0n;
    adjustment += flow.signedAdjustments ?? 0n;
  }
  return { salary: salary.toString(), extra: extra.toString(), income: (salary + extra).toString(),
    needs: needs.toString(), wants: wants.toString(), installments: installment.toString(), savings: savings.toString(),
    unmapped: unmapped.toString(), unknown: unknown.toString(), expense: expense.toString(),
    principal: principal.toString(), financing: financing.toString(), adjustment: adjustment.toString() };
}

export function basisFor(actual: ReturnType<typeof cycleActual>, estimate: string | null, includeExtra: boolean): BudgetBasis {
  const received = actual ? BigInt(actual.salary) : 0n;
  const fallback = estimate === null ? 0n : requireIdr(estimate);
  const extra = includeExtra && actual ? BigInt(actual.extra) : 0n;
  const salary = received || fallback;
  return { origin: received ? 'salary' : fallback ? 'estimate' : 'missing', salary: salary ? salary.toString() : null,
    extra: extra.toString(), total: salary ? (salary + extra).toString() : null };
}

export function allocate(total: string, preset: BudgetPreset): BudgetShares {
  const amount = requireIdr(total);
  const rates = budgetPresets[preset];
  const needs = amount * rates[0] / 100n;
  const wants = amount * rates[1] / 100n;
  return [needs.toString(), wants.toString(), (amount - needs - wants).toString()];
}

export function budgetNeedsReview(plan: BudgetPlan, basis: BudgetBasis) {
  return plan.basis.origin !== basis.origin || plan.basis.salary !== basis.salary || plan.basis.extra !== basis.extra;
}

export function budgetTotals(basis: string, shares: BudgetShares) {
  const allocated = shares.reduce((sum, share) => sum + requireIdr(share), 0n);
  const difference = requireIdr(basis) - allocated;
  return { allocated: allocated.toString(), remaining: difference >= 0n ? difference.toString() : null,
    deficit: difference < 0n ? (-difference).toString() : null };
}
