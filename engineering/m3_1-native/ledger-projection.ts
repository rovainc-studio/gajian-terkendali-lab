import { ACTIVE_ACCOUNT_LIMIT, readAccountRegistry, statusAt } from './account-registry';
import { readOpeningFacts, validateHistorySnapshot } from './baseline';
import { classifyDateCoverage } from './business-date';
import { compareText, isOpaqueId } from './finance-validation';
import { accountPostings, classifyFlows, flowFields, validateLedgerEvent } from './ledger-events';
import { parseIdr } from './money';
import type { Account, AccountStatus, AccountType } from './account-registry';
import type { Baseline, HistorySnapshot, OpeningPosition } from './baseline';
import type { FinanceIssue } from './finance-validation';
import type { BaseFlows, EventIssue, LedgerEvent } from './ledger-events';

export type { LedgerEvent } from './ledger-events';

export type LedgerInput = Readonly<{
  accounts: readonly Account[];
  baseline: Baseline;
  events: readonly LedgerEvent[];
  historyCoverage?: HistorySnapshot['coverage'];
  asOf: string;
  today: string;
  validateFlowHistoryFrom?: string;
}>;

type EventTreatment = 'effective' | 'needs_review' | 'allocation_unconfirmed' |
  'cancelled' | 'quarantined' | 'non_cash' | 'outside_baseline' | 'after_as_of';

export type LedgerEventCoverage = Readonly<{
  eventId: string;
  date: string;
  recordStatus: LedgerEvent['status'];
  kind: LedgerEvent['kind'];
  treatment: EventTreatment;
}>;

type ArchiveKey = Readonly<{ accountId: string; effectiveOn: string; evidenceAsOf: string; sequence: number }>;
export type LedgerArchiveBoundary = ArchiveKey & (
  | Readonly<{ status: 'verified' }>
  | Readonly<{ status: 'conflict'; projectedBalance: string }>
  | Readonly<{
    status: 'unverified';
    reason: 'outside_baseline' | 'future' | 'missing_opening' | 'unknown_cash' | 'missing_history';
  }>
);

export type LedgerIssue = Readonly<{
  code: FinanceIssue['code'] | EventIssue['code'] | 'reconciliation_mismatch' | 'invalid_events' | 'invalid_accounts';
  field: string;
  accountId?: string;
  eventId?: string;
  date?: string;
}>;

type AccountBalance = Readonly<{ accountId: string; type: AccountType; status: AccountStatus; balance: string }>;
type Balances = Readonly<{
  accounts: readonly AccountBalance[];
  operational: string;
  savings: string;
  tracked: string;
}>;
type Flows = Readonly<BaseFlows<string> & { economicExpenses: string; totalFees: string }>;
type Counts = Readonly<{ transactions: number; adjustments: number }>;
type Coverage = Readonly<{
  history?: HistorySnapshot['coverage'];
  events: readonly LedgerEventCoverage[];
  archiveBoundaries: readonly LedgerArchiveBoundary[];
  missingOpeningAccountIds: readonly string[];
  missingCashEventIds: readonly string[];
}>;

type ResultDetails = Readonly<{ asOf: string; coverage: Coverage; issues: readonly LedgerIssue[] }>;
type ClassificationStatus = 'confirmed' | 'partial';

export type LedgerProjection = ResultDetails & (
  | Readonly<{
    cashStatus: 'confirmed';
    classificationStatus: ClassificationStatus;
    balances: Balances;
    flows: Flows;
    counts: Counts;
    reconciliation: Readonly<{ byAccount: string; byExternalCash: string; difference: '0' }>;
  }>
  | Readonly<{ cashStatus: 'missing' | 'partial'; classificationStatus: ClassificationStatus; counts?: Counts }>
  | Readonly<{ cashStatus: 'invalid'; classificationStatus: 'invalid' }>
  | Readonly<{ cashStatus: 'outside_baseline'; classificationStatus: 'outside_baseline' }>
  | Readonly<{ cashStatus: 'future'; classificationStatus: 'future' }>
);

function compareIssues(a: LedgerIssue, b: LedgerIssue): number {
  return compareText(a.date ?? '', b.date ?? '') || compareText(a.accountId ?? '', b.accountId ?? '') ||
    compareText(a.eventId ?? '', b.eventId ?? '') || compareText(a.code, b.code) || compareText(a.field, b.field);
}

function eventTreatment(event: LedgerEvent, baseline: string, asOf: string): EventTreatment {
  if (event.date < baseline) return 'outside_baseline';
  if (event.status === 'cancelled' || event.status === 'quarantined') return event.status;
  if (event.date > asOf) return 'after_as_of';
  if (event.kind === 'debt_registration' || event.kind === 'allocation') return 'non_cash';
  if (event.kind === 'transfer' && event.received === '0') return 'needs_review';
  if (event.kind === 'observed_repayment' && event.allocation === undefined) return 'allocation_unconfirmed';
  return 'effective';
}

function unknownSource(event: LedgerEvent): string | undefined {
  if (event.kind === 'transfer' && event.received === '0' && event.observedDebit === undefined) return event.account;
}

type Day = {
  openings: OpeningPosition[];
  events: LedgerEvent[];
  archives: ArchiveKey[];
};

function replayAccounts(
  accounts: ReadonlyMap<string, Account>, openings: readonly OpeningPosition[], events: readonly LedgerEvent[],
  archiveKeys: readonly ArchiveKey[], baseline: string, asOf: string, today: string, firstMissingOpeningOn: string | undefined,
  historyComplete: boolean,
) {
  const days = new Map<string, Day>();
  function dayOn(date: string): Day {
    let day = days.get(date);
    if (!day) {
      day = { openings: [], events: [], archives: [] };
      days.set(date, day);
    }
    return day;
  }

  // A historical view still checks archive evidence through today. Its account balances stop at asOf.
  const boundaries: LedgerArchiveBoundary[] = [];
  const lastArchiveCheck = new Map<string, string>();
  let replayThrough = asOf;
  for (const archive of archiveKeys) {
    if (archive.evidenceAsOf < baseline) {
      boundaries.push({ ...archive, status: 'unverified', reason: 'outside_baseline' });
    } else if (archive.evidenceAsOf > today) {
      boundaries.push({ ...archive, status: 'unverified', reason: 'future' });
    } else if (!historyComplete) {
      boundaries.push({ ...archive, status: 'unverified', reason: 'missing_history' });
    } else {
      dayOn(archive.evidenceAsOf).archives.push(archive);
      if (archive.evidenceAsOf > replayThrough) replayThrough = archive.evidenceAsOf;
      const previous = lastArchiveCheck.get(archive.accountId);
      if (previous === undefined || archive.evidenceAsOf > previous) {
        lastArchiveCheck.set(archive.accountId, archive.evidenceAsOf);
      }
    }
  }
  if (historyComplete) {
    for (const opening of openings) {
      if (opening.effectiveOn <= replayThrough) dayOn(opening.effectiveOn).openings.push(opening);
    }
    for (const event of events) {
      if (event.date <= replayThrough) dayOn(event.date).events.push(event);
    }
  }

  const opened = new Set(openings.map(opening => opening.accountId));
  const balances = new Map<string, bigint>();
  const byType: Record<AccountType, bigint> = { operational: 0n, savings: 0n };
  const issues: LedgerIssue[] = [];
  const unknown = new Set<string>();
  let atAsOf = { balances: new Map<string, bigint>(), byType: { ...byType } };
  dayOn(asOf);

  for (const [date, day] of [...days].sort(([a], [b]) => compareText(a, b))) {
    const changed = new Set<string>();
    function post(accountId: string, delta: bigint) {
      const account = accounts.get(accountId)!;
      balances.set(accountId, (balances.get(accountId) ?? 0n) + delta);
      byType[account.type] += delta;
      changed.add(accountId);
    }
    for (const opening of day.openings) post(opening.accountId, BigInt(opening.amount));
    for (const event of day.events) {
      const source = unknownSource(event);
      if (source !== undefined) unknown.add(source);
      for (const { accountId, delta } of accountPostings(event)) post(accountId, delta);
    }
    for (const accountId of changed) {
      const latestDay = lastArchiveCheck.get(accountId) ?? asOf;
      if ((date <= asOf || date <= latestDay) && opened.has(accountId) &&
        !unknown.has(accountId) && !parseIdr(balances.get(accountId)!.toString()).ok) {
        issues.push({ code: 'overflow', field: 'closingBalance', date, accountId });
      }
    }
    if (date <= asOf && changed.size && unknown.size === 0 &&
      (firstMissingOpeningOn === undefined || date < firstMissingOpeningOn)) {
      for (const [field, amount] of Object.entries({ ...byType, tracked: byType.operational + byType.savings })) {
        if (!parseIdr(amount.toString()).ok) issues.push({ code: 'overflow', field, date });
      }
    }
    if (date === asOf) atAsOf = { balances: new Map(balances), byType: { ...byType } };

    for (const archive of day.archives) {
      const balance = balances.get(archive.accountId) ?? 0n;
      if (!opened.has(archive.accountId)) boundaries.push({ ...archive, status: 'unverified', reason: 'missing_opening' });
      else if (unknown.has(archive.accountId)) boundaries.push({ ...archive, status: 'unverified', reason: 'unknown_cash' });
      else if (balance === 0n) boundaries.push({ ...archive, status: 'verified' });
      else {
        boundaries.push({ ...archive, status: 'conflict', projectedBalance: balance.toString() });
        issues.push({ code: 'archive_boundary_conflict', field: 'archiveEvidence', accountId: archive.accountId, date });
      }
    }
  }
  boundaries.sort((a, b) => compareText(a.effectiveOn, b.effectiveOn) ||
    compareText(a.accountId, b.accountId) || a.sequence - b.sequence);
  return { ...atAsOf, boundaries, issues };
}

function cashBridge(
  openings: readonly OpeningPosition[], events: readonly LedgerEvent[], validateFrom?: string,
) {
  const flows: BaseFlows<bigint> = {
    externalIncome: 0n, ordinaryExpenses: 0n, transactionFees: 0n, combinedTransferFees: 0n, financingFees: 0n,
    loanDisbursement: 0n, principalRepayment: 0n, unclassifiedOutflow: 0n, signedAdjustments: 0n,
  };
  const issues: LedgerIssue[] = [];
  const withDerived = () => {
    const totalFees = flows.transactionFees + flows.financingFees;
    return { ...flows, totalFees, economicExpenses: flows.ordinaryExpenses + totalFees };
  };
  function checkFlows(date: string) {
    for (const [field, amount] of Object.entries(withDerived())) {
      if (!parseIdr(amount.toString()).ok) issues.push({ code: 'overflow', field, date });
    }
  }
  let day: string | undefined;
  for (const event of events) {
    if (validateFrom !== undefined && event.date !== day) {
      if (day !== undefined && day >= validateFrom) checkFlows(day);
      if ((day === undefined || day < validateFrom) && event.date > validateFrom) checkFlows(validateFrom);
    }
    const classified = classifyFlows(event);
    for (const field of flowFields) flows[field] += classified[field] ?? 0n;
    day = event.date;
  }
  const openingTotal = openings.reduce((total, opening) => total + BigInt(opening.amount), 0n);
  if (validateFrom !== undefined) checkFlows(day === undefined || day < validateFrom ? validateFrom : day);
  const totals = withDerived();
  const byExternalCash = openingTotal + flows.externalIncome + flows.loanDisbursement -
    totals.economicExpenses - flows.principalRepayment - flows.unclassifiedOutflow + flows.signedAdjustments;
  return { byExternalCash, flows: totals, issues };
}

/** Project a synthetic ledger at end of day from supplied dates and immutable financial facts. */
export function projectLedger({
  accounts, baseline, events, asOf, today, historyCoverage = 'complete',
  validateFlowHistoryFrom,
}: LedgerInput): LedgerProjection {
  const invalid = (issues: LedgerIssue[], coverage: Coverage = {
    events: [], archiveBoundaries: [], missingOpeningAccountIds: [], missingCashEventIds: [],
  }): LedgerProjection => ({
    asOf, cashStatus: 'invalid', classificationStatus: 'invalid', coverage, issues: issues.sort(compareIssues),
  });
  const window = classifyDateCoverage(asOf, baseline?.date, today);
  if (!window.ok) return invalid([window.error]);
  if (validateFlowHistoryFrom !== undefined) {
    const validationWindow = classifyDateCoverage(validateFlowHistoryFrom, baseline.date, asOf);
    if (!validationWindow.ok) return invalid([validationWindow.error]);
    if (validationWindow.value !== 'covered') return invalid([{ code: 'invalid_date_range', field: 'validateFlowHistoryFrom' }]);
  }

  if (!Array.isArray(accounts as unknown)) return invalid([{ code: 'invalid_accounts', field: 'accounts' }]);
  const registry = readAccountRegistry(accounts, today);
  if (!registry.ok) return invalid([registry.error]);
  const rows = registry.value.accounts;
  const byId = new Map(rows.map(({ account }) => [account.id, account]));
  const openingFacts = readOpeningFacts(rows, baseline, today);
  if (!openingFacts.ok) return invalid([openingFacts.error]);

  if (!Array.isArray(events as unknown)) return invalid([{ code: 'invalid_events', field: 'events' }]);
  const issues: LedgerIssue[] = [];
  const ids = new Set<string>();
  const duplicates = new Set<string>();
  for (const event of events) {
    if (isOpaqueId(event?.id)) {
      if (ids.has(event.id)) duplicates.add(event.id);
      ids.add(event.id);
    }
    const issue = validateLedgerEvent(event, byId, today);
    if (issue) issues.push(issue);
  }
  for (const eventId of duplicates) issues.push({ code: 'duplicate_id', field: 'id', eventId });
  if (issues.length) return invalid(issues);
  const history = validateHistorySnapshot(baseline, { coverage: historyCoverage, records: events });
  if (!history.ok) return invalid([history.error]);

  const sorted = [...events].sort((a, b) => compareText(a.date, b.date) || compareText(a.id, b.id));
  const described: LedgerEventCoverage[] = sorted.map(event => ({
    eventId: event.id, date: event.date, recordStatus: event.status, kind: event.kind,
    treatment: eventTreatment(event, baseline.date, asOf),
  }));
  const book = sorted.filter(event => event.date >= baseline.date &&
    (event.status === 'posted' || event.status === 'imported'));
  const effectiveEvents = book.filter(event => event.date <= asOf);
  const archiveKeys: ArchiveKey[] = [];
  for (const { account } of rows) {
    for (const change of account.statusChanges) {
      if (change.status === 'archived') archiveKeys.push({
        accountId: account.id, effectiveOn: change.effectiveOn, evidenceAsOf: change.evidence.asOf,
        sequence: change.sequence ?? 0,
      });
    }
  }

  const openings = openingFacts.value.positions;
  const openedIds = new Set(openings.map(opening => opening.accountId));
  const missingAccounts = [...byId.values()].filter(account => !openedIds.has(account.id));
  const missingOpeningAccountIds = window.value === 'covered' ? missingAccounts
    .filter(account => account.openedOn <= asOf).map(account => account.id).sort(compareText) : [];
  const firstMissing = missingAccounts.reduce<string | undefined>((first, account) =>
    first === undefined || account.openedOn < first ? account.openedOn : first, undefined);
  const firstMissingOpeningOn = firstMissing !== undefined && firstMissing < baseline.date ? baseline.date : firstMissing;
  const bookThrough = window.value === 'future' ? today : asOf;
  const replay = replayAccounts(
    byId, openings, book, archiveKeys, baseline.date, bookThrough, today, firstMissingOpeningOn,
    history.value === 'complete',
  );
  const coverage = {
    history: history.value,
    events: described, archiveBoundaries: replay.boundaries, missingOpeningAccountIds,
    missingCashEventIds: effectiveEvents.filter(event => unknownSource(event) !== undefined).map(event => event.id),
  };
  if (issues.length || replay.issues.length) return invalid([...issues, ...replay.issues], coverage);
  if (window.value === 'outside_baseline') {
    return { asOf, cashStatus: 'outside_baseline', classificationStatus: 'outside_baseline', coverage, issues: [] };
  }
  if (window.value === 'future') {
    return { asOf, cashStatus: 'future', classificationStatus: 'future', coverage, issues: [] };
  }

  const coveredAccounts = [...byId.values()].filter(account => account.openedOn <= asOf)
    .sort((a, b) => compareText(a.id, b.id));
  const eligible = coveredAccounts.map(account => ({ account, status: statusAt(account, asOf) as AccountStatus }));
  if (registry.value.capacity === 'active_limit_review' ||
    eligible.filter(({ status }) => status !== 'archived').length > ACTIVE_ACCOUNT_LIMIT) {
    return invalid([{ code: 'active_limit', field: 'accounts' }], coverage);
  }

  if (history.value === 'partial') return {
    asOf, coverage, issues: [], classificationStatus: 'partial',
    cashStatus: baseline.status === 'draft' || missingOpeningAccountIds.length > 0 ? 'missing' : 'partial',
  };

  const classificationStatus: ClassificationStatus = described.some(event =>
    event.treatment === 'needs_review' || event.treatment === 'allocation_unconfirmed') ? 'partial' : 'confirmed';
  const counts = { transactions: 0, adjustments: 0 };
  for (const event of effectiveEvents) {
    if (event.kind === 'adjustment') counts.adjustments++;
    else if (event.kind !== 'debt_registration' && event.kind !== 'allocation' &&
      (event.kind !== 'transfer' || event.received !== '0' ||
        (event.observedDebit !== undefined && event.observedDebit !== '0'))) counts.transactions++;
  }

  const { byExternalCash, flows, issues: historyIssues } = cashBridge(
    openings.filter(opening => opening.effectiveOn <= asOf), effectiveEvents, validateFlowHistoryFrom,
  );
  if (historyIssues.length) return invalid(historyIssues, coverage);
  for (const [field, amount] of Object.entries(flows)) {
    if (!parseIdr(amount.toString()).ok) issues.push({ code: 'overflow', field, date: asOf });
  }
  if (issues.length) return invalid(issues, coverage);

  const details = { asOf, classificationStatus, counts, coverage, issues: [] };
  if (baseline.status === 'draft' || missingOpeningAccountIds.length) return { ...details, cashStatus: 'missing' };
  const archiveIncomplete = replay.boundaries.some(boundary => boundary.status === 'unverified' &&
    (boundary.reason === 'missing_opening' || boundary.reason === 'unknown_cash'));
  if (coverage.missingCashEventIds.length || archiveIncomplete) return { ...details, cashStatus: 'partial' };

  const { operational, savings } = replay.byType;
  const accountsByType = { operational: 0n, savings: 0n };
  const balances = eligible.map(({ account, status }) => {
    const balance = replay.balances.get(account.id)!;
    accountsByType[account.type] += balance;
    return { accountId: account.id, type: account.type, status, balance: balance.toString() };
  });
  const byAccount = [...replay.balances.values()].reduce((sum, value) => sum + value, 0n);
  if (accountsByType.operational !== operational || accountsByType.savings !== savings ||
    byAccount !== operational + savings || byAccount !== byExternalCash) {
    return invalid([{ code: 'reconciliation_mismatch', field: 'tracked', date: asOf }], coverage);
  }

  return {
    ...details,
    cashStatus: 'confirmed',
    balances: {
      accounts: balances,
      operational: operational.toString(), savings: savings.toString(), tracked: byAccount.toString(),
    },
    flows: Object.fromEntries(Object.entries(flows).map(([field, amount]) => [field, amount.toString()])) as Flows,
    reconciliation: { byAccount: byAccount.toString(), byExternalCash: byExternalCash.toString(), difference: '0' },
  };
}
