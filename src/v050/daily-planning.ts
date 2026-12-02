import { debtPosition } from '../../engineering/m3_1-native/debt-plan';
import { parseIdr } from '../../engineering/m3_1-native/money';
import { basisFor, budgetNeedsReview } from '../../engineering/m3_1-native/payday-plan';
import type { LedgerEvent } from '../../engineering/m3_1-native/ledger-events';
import { planningFacts } from './notebook';
import type { Workspace } from './notebook';
import { daysBetween } from './report';

export const allocationLabels = ['Kebutuhan & cicilan', 'Keinginan', 'Tabungan'] as const;

export function remainingAllocations({ actual, plan }: Pick<ReturnType<typeof planningFacts>, 'actual' | 'plan'>) {
  if (!actual || !plan) return null;
  const used = [BigInt(actual.needs) + BigInt(actual.installments), BigInt(actual.wants), BigInt(actual.savings)];
  return plan.shares.map((target, index) => ({
    label: allocationLabels[index], used: used[index], target: BigInt(target), remaining: BigInt(target) - used[index],
  }));
}

export function budgetCoverage(actual: ReturnType<typeof planningFacts>['actual']) {
  if (!actual) return null;
  return { unmapped: BigInt(actual.unmapped), unknown: BigInt(actual.unknown) };
}

export function debtPositions(state: Workspace, events: readonly LedgerEvent[]) {
  return state.debts.filter(debt => !debt.removed).map(debt =>
    debtPosition(debt, events, state.prior, state.links, state.native.today));
}

export function openInstallments(positions: ReturnType<typeof debtPositions>) {
  const rows = positions.flatMap(position => position.scheduled.filter(slot => slot.remaining !== '0').map(slot => ({
    debt: position.debt, due: slot.due, remaining: slot.remaining === null ? null : BigInt(slot.remaining),
  })));
  return rows.sort((a, b) => a.due.localeCompare(b.due) || a.debt.name.localeCompare(b.debt.name, 'id'));
}

export function dailyFacts(state: Workspace) {
  const { cycle, actual, plan, events, projection: ledger } = planningFacts(state);
  const projection = ledger.ok && ledger.value.cashStatus === 'confirmed' ? ledger.value : null;
  const positions = debtPositions(state, events);
  const obligations = openInstallments(positions).filter(row => row.due < cycle.end);
  const missingPrincipalSchedule = positions.some(position => {
    if (position.scheduled.at(-1)!.due >= cycle.end) return false;
    if (position.remaining === null) return true;
    const scheduled = position.scheduled.map(slot => slot.remaining);
    if (scheduled.includes(null)) return false; // The open unknown slot already blocks the scenario.
    const scheduledCapacity = scheduled.reduce((sum, amount) => sum + BigInt(amount ?? '0'), 0n);
    return BigInt(position.remaining) > scheduledCapacity;
  });
  // A transfer still under review can change which funds belong to each account type.
  const outflowsKnown = projection?.coverage.events.every(row => row.treatment !== 'needs_review') ?? false;
  const savings = remainingAllocations({ actual, plan })?.[2];
  const stalePlan = plan && budgetNeedsReview(plan, basisFor(actual, state.estimate, plan.includeExtra));
  const savingsReserve = !savings || stalePlan ? null : savings.remaining > 0n ? savings.remaining : 0n;
  return { cycle, days: daysToPayday(state.native.today, cycle.end), operational: projection?.balances.operational ?? null,
    covered: Boolean(actual), outflowsKnown, obligations, missingPrincipalSchedule, savingsReserve, stalePlan: Boolean(stalePlan) };
}

export function scenario(input: {
  days: number; operational: string | null; covered: boolean; outflowsKnown: boolean;
  obligations: readonly (bigint | null)[]; reserve: bigint | null; daily: bigint | null;
}) {
  const { days, operational, covered, outflowsKnown, obligations, reserve, daily } = input;
  const cash = parseIdr(operational);
  if (!cash.ok || !covered || !outflowsKnown || reserve === null || daily === null ||
      obligations.some(amount => amount === null || amount < 0n) || !Number.isSafeInteger(days) || days <= 0 || reserve < 0n || daily < 0n) return null;
  const due = obligations.reduce<bigint>((sum, amount) => sum + (amount ?? 0n), 0n);
  const free = BigInt(cash.value) - due - reserve;
  const divisor = BigInt(days);
  // Floor in whole rupiah, including negative values.
  const dailyLimit = (free < 0n ? free - (divisor - 1n) : free) / divisor;
  return { due, free, dailyLimit, forecast: free - daily * divisor };
}

export function immediatePurchase(baseline: ReturnType<typeof scenario>, cost: string) {
  const parsed = parseIdr(cost, 'positive');
  if (!baseline || !parsed.ok) return null;
  const before = baseline.forecast;
  const after = before - BigInt(parsed.value);
  return { before, after, shortfall: after < 0n ? -after : 0n };
}

export function daysToPayday(today: string, nextPayday: string) {
  return daysBetween(today, nextPayday);
}
