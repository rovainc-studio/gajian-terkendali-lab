import { addCalendarDays, parseBusinessDate } from '../../engineering/m3_1-native/business-date';
import { basisFor, budgetNeedsReview, cycleAt, shiftPayday } from '../../engineering/m3_1-native/payday-plan';
import { debtPositions, remainingAllocations } from './daily-planning';
import { planningFacts } from './notebook';
import type { Workspace } from './notebook';

type CalendarStatus = 'payday' | 'recorded' | 'late' | 'due' | 'planned' | 'partial' | 'unknown' | 'covered';
export type CalendarRow = {
  id: string; date: string; title: string; status: CalendarStatus; amount: string | null; overdue?: boolean;
};

export function calendarFacts(state: Workspace, month: string) {
  const { native } = state;
  const start = month + '-01';
  if (!parseBusinessDate(start).ok) return [];
  const end = shiftPayday(start, 0, 31);
  const { events, projection } = planningFacts(state);
  const verified = native.historyCoverage === 'complete' && projection.ok && projection.value.cashStatus === 'confirmed';
  const inMonth = (date: string) => date >= start && date <= end;
  const rows: CalendarRow[] = [];
  // A rule's effective start may be the baseline or a clipped transition.
  // Only a confirmed boundary between two cycles is shown as a planned payday.
  if (state.payday.length && end >= state.payday[0].from) {
    const dayBefore = addCalendarDays(start, -1);
    let date = dayBefore.ok && dayBefore.value >= state.payday[0].from ? dayBefore.value : state.payday[0].from;
    while (date < end) {
      const next = cycleAt(date, state.payday).end;
      if (inMonth(next)) rows.push({ id: 'gajian-' + next, date: next, title: 'Gajian terjadwal', status: 'payday', amount: null });
      date = next;
    }
  }
  for (const position of debtPositions(state, events)) {
    if (position.debt.hidden) continue;
    for (const slot of position.scheduled) {
      if (!inMonth(slot.due)) continue;
      const amount = verified ? slot.remaining : null;
      const status = amount === null ? 'unknown' : slot.status === 'partial' ? 'partial' :
        slot.status === 'planned' && slot.due === native.today ? 'due' : slot.status;
      rows.push({ id: position.debt.id + ':' + slot.due, date: slot.due, title: position.debt.name, status,
        amount, overdue: amount !== '0' && slot.due < native.today });
    }
  }
  if (verified) {
    for (const event of events) {
      if (event.kind !== 'income' || (event.status !== 'posted' && event.status !== 'imported') ||
          event.date < native.baseline.date || event.date > native.today || !inMonth(event.date) ||
          native.transactionDetails.get(event.id)?.category.id !== 'income-salary') continue;
      rows.push({ id: event.id, date: event.date, title: 'Gaji tercatat', status: 'recorded', amount: event.amount });
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'id'));
}

export function currentSavingsGoal(state: Workspace) {
  const { cycle, actual, plan, events, projection } = planningFacts(state);
  const allocation = remainingAllocations({ actual, plan })?.[2];
  const target = plan ? BigInt(plan.shares[2]) : null;
  const accountTypes = new Map(state.native.accounts.map(account => [account.id, account.type]));
  const unclearSavingsTransfer = projection.ok && projection.value.coverage.events.some(row =>
    row.treatment === 'needs_review' && row.date >= cycle.start && row.date < cycle.end && events.some(event =>
      event.id === row.eventId && event.kind === 'transfer' && accountTypes.get(event.account) !== accountTypes.get(event.destination)));
  const stale = !!(plan && budgetNeedsReview(plan, basisFor(actual, state.estimate, plan.includeExtra)));
  const net = actual && !unclearSavingsTransfer ? BigInt(actual.savings) : null;
  return { cycle, target, net, stale, remaining: allocation && net !== null && !stale
    ? allocation.remaining > 0n ? allocation.remaining : 0n : null };
}
