import { readAccountRegistry } from '../../engineering/m3_1-native/account-registry';
import { readOpeningFacts } from '../../engineering/m3_1-native/baseline';
import { addCalendarDays, parseBusinessDate } from '../../engineering/m3_1-native/business-date';
import { classifyFlows } from '../../engineering/m3_1-native/ledger-events';
import { projectLedger } from '../../engineering/m3_1-native/ledger-projection';
import { replayOperationAudit } from '../../engineering/m3_1-native/operation-audit';
import { cycleAt, shiftPayday } from '../../engineering/m3_1-native/payday-plan';
import type { Workspace } from './notebook';

export type ReportRange = Readonly<{ start: string; end: string }>;
export type ReportPeriod = 'cycle' | 'month' | 'year' | 'custom';

export function daysBetween(start: string, end: string) {
  return (Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86_400_000;
}

export function reportRange(state: Workspace, period: ReportPeriod, anchor: string, custom: ReportRange): ReportRange | null {
  if (period === 'custom') {
    return parseBusinessDate(custom.start).ok && parseBusinessDate(custom.end).ok && custom.start <= custom.end
      ? custom : null;
  }
  if (period === 'cycle') {
    const date = anchor || state.native.today;
    if (!parseBusinessDate(date).ok || date > state.native.today || !state.payday.some(rule => rule.from <= date)) return null;
    const cycle = cycleAt(date, state.payday);
    const end = addCalendarDays(cycle.end, -1);
    return end.ok ? { start: cycle.start, end: end.value } : null;
  }
  const month = period === 'month' ? anchor + '-01' : anchor + '-01-01';
  if (!parseBusinessDate(month).ok) return null;
  return period === 'month'
    ? { start: month, end: shiftPayday(month, 0, 31) }
    : { start: month, end: anchor + '-12-31' };
}

export type ReportCategory = { key: string; name: string; amount: bigint; contributions: Map<string, bigint> };
export type ReportTotals = {
  income: bigint; expense: bigint; financing: bigint; principal: bigint; savings: bigint;
  adjustments: bigint; unknown: bigint; unmapped: bigint; net: bigint; opening: bigint; closing: bigint;
};
type ReportSlice =
  | { status: 'missing' | 'unconfirmed' }
  | {
    status: 'complete' | 'partial'; observed: ReportRange; classificationPartial: boolean;
    totals: ReportTotals; categories: ReportCategory[]; eventIds: string[]; expenseDays: number;
  };

export function compareReports(state: Workspace, range: ReportRange) {
  const { native } = state;
  const replayed = replayOperationAudit(native);
  const registry = readAccountRegistry(native.accounts, native.today);
  const openings = registry.ok ? readOpeningFacts(registry.value.accounts, native.baseline, native.today) : null;
  const accountTypes = new Map(native.accounts.map(account => [account.id, account.type]));
  const projections = new Map<string, ReturnType<typeof projectLedger>>();
  const events = replayed.ok ? [...replayed.value.replay.events.values()] : [];
  const project = (asOf: string) => {
    const cached = projections.get(asOf);
    if (cached) return cached;
    const ledger = projectLedger({ accounts: native.accounts, baseline: native.baseline, events,
      historyCoverage: native.historyCoverage, asOf, today: native.today });
    projections.set(asOf, ledger);
    return ledger;
  };

  function read({ start, end }: ReportRange): ReportSlice {
    if (!parseBusinessDate(start).ok || !parseBusinessDate(end).ok || start > end ||
      end < native.baseline.date || start > native.today) return { status: 'missing' };
    if (!replayed.ok || native.historyCoverage !== 'complete' || !openings?.ok) return { status: 'unconfirmed' };
    const observed = { start: start < native.baseline.date ? native.baseline.date : start, end: end > native.today ? native.today : end };
    const closing = project(observed.end);
    if (closing.cashStatus !== 'confirmed') return { status: 'unconfirmed' };
    const openingDay = addCalendarDays(observed.start, -1);
    const previous = observed.start > native.baseline.date && openingDay.ok ? project(openingDay.value) : null;
    if (previous && previous.cashStatus !== 'confirmed') return { status: 'unconfirmed' };

    // The baseline is a start-of-day balance. Later account openings carry no report income.
    const opening = previous ? BigInt(previous.balances.tracked) : openings.value.positions
      .filter(row => row.effectiveOn <= observed.start).reduce((sum, row) => sum + BigInt(row.amount), 0n);
    const totals: ReportTotals = { income: 0n, expense: 0n, financing: 0n, principal: 0n, savings: 0n,
      adjustments: 0n, unknown: 0n, unmapped: 0n, net: 0n, opening, closing: BigInt(closing.balances.tracked) };
    const categories = new Map<string, ReportCategory>();
    const expenseDays = new Set<string>();
    function recordCategory(id: string, amount: bigint, category?: { id: string; name: string }) {
      if (amount === 0n) return;
      const name = category?.name ?? 'Tanpa snapshot kategori';
      const key = JSON.stringify([category?.id, name]);
      const row = categories.get(key) ?? { key, name, amount: 0n, contributions: new Map() };
      row.amount += amount;
      row.contributions.set(id, (row.contributions.get(id) ?? 0n) + amount);
      categories.set(key, row);
    }

    const eventIds: string[] = [];
    let classificationPartial = false;
    for (const event of events) {
      if (event.date < observed.start || event.date > observed.end ||
          (event.status !== 'posted' && event.status !== 'imported') ||
          event.kind === 'debt_registration' || event.kind === 'allocation') continue;
      eventIds.push(event.id);
      const flow = classifyFlows(event);
      const metadata = native.transactionDetails.get(event.id);
      const ordinary = flow.ordinaryExpenses ?? 0n;
      const fees = flow.transactionFees ?? 0n;
      const financingCosts = flow.financingFees ?? 0n;
      totals.income += flow.externalIncome ?? 0n;
      const expense = ordinary + fees + financingCosts;
      if (expense > 0n) expenseDays.add(event.date);
      totals.expense += expense;
      totals.financing += flow.loanDisbursement ?? 0n;
      totals.principal += flow.principalRepayment ?? 0n;
      totals.unknown += flow.unclassifiedOutflow ?? 0n;
      totals.adjustments += flow.signedAdjustments ?? 0n;
      if (!metadata?.category.budgetGroup) totals.unmapped += ordinary;
      if (!metadata?.feeCategory?.budgetGroup) totals.unmapped += fees;
      if (event.kind !== 'repayment' && event.kind !== 'observed_repayment') totals.unmapped += financingCosts;
      recordCategory(event.id, ordinary, metadata?.category);
      recordCategory(event.id, fees, metadata?.feeCategory);
      recordCategory(event.id, financingCosts);
      if (event.kind === 'transfer' && event.received === '0' ||
          event.kind === 'observed_repayment' && !event.allocation) classificationPartial = true;
      if (event.kind === 'combined_transfer' || event.kind === 'transfer' && event.received !== '0') {
        const from = accountTypes.get(event.account);
        const to = accountTypes.get(event.destination);
        const sent = event.kind === 'combined_transfer' ? event.storedPrincipal : event.sent;
        if (from === 'operational' && to === 'savings') {
          totals.savings += BigInt(event.kind === 'transfer' ? event.received ?? sent : sent);
        }
        if (from === 'savings' && to === 'operational') totals.savings -= BigInt(sent);
      }
    }
    totals.net = totals.income + totals.financing - totals.expense - totals.principal - totals.unknown + totals.adjustments;
    if (totals.net !== totals.closing - totals.opening) return { status: 'unconfirmed' };
    return { status: observed.start === start && observed.end === end && !classificationPartial ? 'complete' : 'partial',
      observed, classificationPartial, totals, eventIds, expenseDays: expenseDays.size,
      categories: [...categories.values()].sort((a, b) => a.amount === b.amount ? a.name.localeCompare(b.name, 'id') : a.amount > b.amount ? -1 : 1) };
  }

  const current = read(range);
  // An ongoing period compares observed elapsed days to the immediately preceding span.
  // With missing days at the start, avoid presenting an apparent period-over-period change.
  if (!('observed' in current) || current.observed.start !== range.start) return { current };
  const previousStart = addCalendarDays(range.start, -daysBetween(range.start, current.observed.end) - 1);
  const previousEnd = addCalendarDays(range.start, -1);
  if (!previousStart.ok || !previousEnd.ok) return { current };
  const comparisonRange = { start: previousStart.value, end: previousEnd.value };
  const previous = read(comparisonRange);
  return { current, comparisonRange, previous: previous.status === 'complete' ? previous : undefined };
}
