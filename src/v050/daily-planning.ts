import { debtPosition } from '../../engineering/m3_1-native/debt-plan';
import { daysBetween } from './report';
import { planningFacts } from './notebook';
import type { Workspace } from './notebook';
import type { LedgerEvent } from '../../engineering/m3_1-native/ledger-events';

export const allocationLabels = ['Kebutuhan & cicilan', 'Keinginan', 'Tabungan'] as const;

export function remainingAllocations({ actual, plan }: Pick<ReturnType<typeof planningFacts>, 'actual' | 'plan'>) {
  if (!actual || !plan) return null;
  const used = [BigInt(actual.needs) + BigInt(actual.installments), BigInt(actual.wants), BigInt(actual.savings)];
  return plan.shares.map((target, index) => ({
    label: allocationLabels[index], used: used[index], target: BigInt(target), remaining: BigInt(target) - used[index],
  }));
}

export function openInstallments(state: Workspace, events: readonly LedgerEvent[]) {
  const rows = state.debts.filter(debt => !debt.removed).flatMap(debt => {
    const position = debtPosition(debt, events, state.prior, state.links, state.native.today);
    if (position.remaining === '0') return [];
    const unassigned = [...position.effective, ...position.prior].some(row => !row.due && row.date >= debt.firstDue);
    return position.scheduled.filter(slot => slot.status !== 'covered').map(slot => {
      const remaining = debt.monthly === null || position.pending || unassigned ? null : BigInt(debt.monthly) - BigInt(slot.fulfilled);
      return { debt, due: slot.due, remaining };
    });
  });
  return rows.sort((a, b) => a.due.localeCompare(b.due) || a.debt.name.localeCompare(b.debt.name, 'id'));
}

export function scenario(input: {
  days: number; operational: string | null; covered: boolean; outflowsKnown: boolean;
  obligations: readonly (bigint | null)[]; reserve: bigint | null; daily: bigint | null;
}) {
  const { days, operational, covered, outflowsKnown, obligations, reserve, daily } = input;
  if (operational === null || !covered || !outflowsKnown || reserve === null || daily === null ||
      obligations.some(amount => amount === null) || !Number.isSafeInteger(days) || days <= 0 || reserve < 0n || daily < 0n) return null;
  const due = obligations.reduce<bigint>((sum, amount) => sum + (amount ?? 0n), 0n);
  const free = BigInt(operational) - due - reserve;
  const divisor = BigInt(days);
  // Floor in whole rupiah, including negative values, so the deficit is not rounded towards zero.
  const dailyLimit = (free < 0n ? free - (divisor - 1n) : free) / divisor;
  return { due, free, dailyLimit, forecast: free - daily * divisor };
}

export function daysToPayday(today: string, nextPayday: string) {
  return daysBetween(today, nextPayday);
}
