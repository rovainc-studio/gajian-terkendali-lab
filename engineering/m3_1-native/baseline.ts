import { openAccount, readAccountRegistry, statusAt } from './account-registry';
import { compareIssues, compareText, financeFailure, isOpaqueId } from './finance-validation';
import { classifyDateCoverage, parseBusinessDate, resolveBusinessDate } from './business-date';
import { adjustmentDelta, parseIdr, sumIdr } from './money';
import type { Account, AccountAtDate, AccountInput, AccountType } from './account-registry';
import type { FinanceIssue, FinanceResult } from './finance-validation';

export type OpeningBalance = Readonly<{ accountId: string; amount?: unknown }>;
type ConfirmedOpening = Readonly<{ accountId: string; amount: string }>;
type AuditInput = Readonly<{ operationId: string; actorId: string; recordedAt: string | number }>;
type AuditStamp = Readonly<{ operationId: string; actorId: string; recordedAt: string }>;
export type OpeningRevision = AuditStamp & Readonly<{
  version: number;
  expectedVersion: number;
  accountId: string;
  before: string;
  after: string;
  delta: string;
  reason: string;
}>;

export type CommittedHistory = Readonly<{ id: string; status: 'posted' | 'cancelled' | 'imported' }>;
type HistoryRecord = Readonly<{ id: string; status: CommittedHistory['status'] | 'quarantined' }>;
export type HistorySnapshot = Readonly<{ coverage: 'complete' | 'partial'; records: readonly HistoryRecord[] }>;
type HistoryLock = CommittedHistory & Readonly<{ version: number }>;
type AccountOpeningVersion = Readonly<{ accountId: string; openedOn: string; version: number }>;

export type DraftBaseline = Readonly<{
  status: 'draft';
  date: string;
  version: number;
  balances: readonly OpeningBalance[];
}>;

export type ConfirmedBaseline = Readonly<{
  status: 'confirmed';
  date: string;
  version: number;
  confirmation: AuditStamp & Readonly<{
    date: string;
    today: string;
    accountIds: readonly string[];
    balances: readonly ConfirmedOpening[];
    version: number;
    expectedVersion: number;
  }>;
  initialBalances: readonly OpeningBalance[];
  laterOpenings: readonly OpeningBalance[];
  accountOpeningVersions: readonly AccountOpeningVersion[];
  revisions: readonly OpeningRevision[];
  firstCommittedHistory: HistoryLock | null;
}>;

export type Baseline = DraftBaseline | ConfirmedBaseline;
type VersionedInput = Readonly<{ expectedVersion: number }>;
export type ConfirmBaselineInput = AuditInput & VersionedInput & Readonly<{
  today: string;
  payload: Pick<DraftBaseline, 'date' | 'balances'>;
}>;

export type OpeningPosition = Readonly<{
  accountId: string;
  type: AccountType;
  effectiveOn: string;
  amount: string;
}>;

type OpeningTotals = Readonly<{
  positions: readonly OpeningPosition[];
  operational: string;
  savings: string;
  tracked: string;
}>;

export type OpeningProjection =
  | (Readonly<{ status: 'confirmed' }> & OpeningTotals)
  | Readonly<{ status: 'missing'; accountIds: readonly string[]; reason: 'draft' | 'balances' | 'history' }>
  | Readonly<{ status: 'invalid'; error: FinanceIssue }>
  | Readonly<{ status: 'outside_baseline' | 'future' }>;

const byAccountId = (a: OpeningBalance, b: OpeningBalance) => compareText(a.accountId, b.accountId);
const validVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function versionAfter(version: number, expectedVersion: number): FinanceResult<number> {
  if (!validVersion(version) || version === Number.MAX_SAFE_INTEGER) {
    return financeFailure('invalid_baseline', 'version');
  }
  if (expectedVersion !== version) return financeFailure('stale_version', 'expectedVersion');
  return { ok: true, value: version + 1 };
}

function auditStamp(input: AuditInput): FinanceResult<AuditStamp> {
  if (!isOpaqueId(input.operationId)) return financeFailure('invalid_id', 'operationId');
  if (typeof input.actorId !== 'string' || !input.actorId.trim()) return financeFailure('invalid_audit', 'actorId');
  const date = resolveBusinessDate(input.recordedAt, 'UTC');
  if (!date.ok) return financeFailure(date.error.code, 'recordedAt');
  return { ok: true, value: {
    operationId: input.operationId,
    actorId: input.actorId.trim(),
    recordedAt: new Date(input.recordedAt).toISOString(),
  } };
}

function sameStamp(a: AuditStamp, b: AuditStamp): boolean {
  return a.operationId === b.operationId && a.actorId === b.actorId && a.recordedAt === b.recordedAt;
}

export function createBaselineDraft(
  date: string, balances: readonly OpeningBalance[] = [],
): FinanceResult<DraftBaseline> {
  const parsed = parseBusinessDate(date);
  if (!parsed.ok) return financeFailure(parsed.error.code, 'date');
  return { ok: true, value: { status: 'draft', date: parsed.value, version: 0, balances: [...balances] } };
}

export function updateBaselineDraft(
  baseline: Baseline,
  input: VersionedInput & Readonly<{ date: string; balances: readonly OpeningBalance[] }>,
): FinanceResult<DraftBaseline> {
  if (baseline.status !== 'draft') return financeFailure('baseline_locked', 'date');
  const version = versionAfter(baseline.version, input.expectedVersion);
  if (!version.ok) return version;
  const draft = createBaselineDraft(input.date, input.balances);
  if (!draft.ok) return draft;
  return { ok: true, value: { ...draft.value, version: version.value } };
}

/** Validate all supplied financial facts, then report missing facts for accounts in scope. */
function readOpenings(
  rows: readonly AccountAtDate[], baselineDate: string, asOf: string | undefined,
  initial: readonly OpeningBalance[], later?: readonly OpeningBalance[],
): FinanceResult<Readonly<{ positions: readonly OpeningPosition[]; missingIds: readonly string[] }>> {
  const byId = new Map(rows.map(({ account }) => [account.id, account]));
  const known = new Map<string, string>();
  const seen = new Set<string>();
  const issues: FinanceIssue[] = [];
  function read(balance: OpeningBalance, section?: 'initial' | 'later') {
    const id = balance?.accountId;
    const account = byId.get(id);
    if (!isOpaqueId(id)) {
      issues.push({ code: 'invalid_id', field: 'balances.accountId' });
      return;
    }
    const field = 'balances';
    if (seen.has(id)) issues.push({ code: 'duplicate_opening', field, accountId: id });
    seen.add(id);
    if (!account) {
      issues.push({ code: 'unknown_account', field, accountId: id });
      return;
    }
    const openedLater = account.openedOn > baselineDate;
    if ((section === 'initial' && openedLater) || (section === 'later' && !openedLater)) {
      issues.push({ code: 'invalid_date_range', field, accountId: id });
    }
    const amount = parseIdr(balance.amount);
    if (!amount.ok) {
      if (amount.error.code !== 'missing') issues.push({ code: amount.error.code, field, accountId: id });
      return;
    }
    if ((openedLater || statusAt(account, baselineDate) === 'archived') && amount.value !== '0') {
      issues.push({ code: 'opening_requires_zero', field, accountId: id });
    }
    known.set(id, amount.value);
  }

  for (const balance of initial) read(balance, later === undefined ? undefined : 'initial');
  for (const balance of later ?? []) read(balance, 'later');
  if (issues.length) return { ok: false, error: issues.sort(compareIssues)[0] };

  const positions: OpeningPosition[] = [];
  const missingIds: string[] = [];
  for (const account of [...byId.values()].sort((a, b) => compareText(a.id, b.id))) {
    if (asOf !== undefined && account.openedOn > asOf) continue;
    const amount = known.get(account.id);
    if (amount === undefined) missingIds.push(account.id);
    else positions.push({
      accountId: account.id, type: account.type, amount,
      effectiveOn: account.openedOn > baselineDate ? account.openedOn : baselineDate,
    });
  }

  return { ok: true, value: { positions, missingIds } };
}

function totalOpenings(positions: readonly OpeningPosition[]): FinanceResult<OpeningTotals> {
  const operational = sumIdr(positions.filter(row => row.type === 'operational').map(row => row.amount));
  if (!operational.ok) return financeFailure(operational.error.code, 'operational');
  const savings = sumIdr(positions.filter(row => row.type === 'savings').map(row => row.amount));
  if (!savings.ok) return financeFailure(savings.error.code, 'savings');
  const tracked = sumIdr(positions.map(row => row.amount));
  if (!tracked.ok) return financeFailure(tracked.error.code, 'tracked');
  return { ok: true, value: {
    positions, operational: operational.value, savings: savings.value, tracked: tracked.value,
  } };
}

function checkOpeningTotals(
  openings: ReturnType<typeof readOpenings>,
): FinanceResult<OpeningTotals> {
  if (!openings.ok) return openings;
  const { missingIds, positions } = openings.value;
  if (missingIds.length) return financeFailure('missing', 'balances', missingIds[0]);
  return totalOpenings(positions);
}

/** Match the complete set of canonical opening facts without relying on row order. */
function sameOpenings(
  expected: readonly ConfirmedOpening[], supplied: readonly OpeningBalance[] | undefined,
): boolean {
  if (!Array.isArray(supplied) || supplied.length !== expected.length) return false;
  const pending = new Map(expected.map(row => [row.accountId, row.amount]));
  for (const row of supplied) {
    if (!row || pending.get(row.accountId) !== row.amount || !pending.delete(row.accountId)) return false;
  }
  return pending.size === 0;
}

function replayConfirmation(
  accounts: readonly Account[], baseline: ConfirmedBaseline, input: ConfirmBaselineInput, stamp: AuditStamp,
): FinanceResult<ConfirmedBaseline> {
  const prior = baseline.confirmation;
  if (!prior) return financeFailure('invalid_audit', 'confirmation');
  if (!Array.isArray(baseline.revisions)) return financeFailure('invalid_baseline', 'baseline');
  if (prior.operationId !== input.operationId) {
    return baseline.revisions.some(row => row?.operationId === input.operationId)
      ? financeFailure('operation_conflict', 'operationId')
      : financeFailure('baseline_locked', 'date');
  }
  if (!Array.isArray(prior.balances) || prior.balances.some(row => !row || !isOpaqueId(row.accountId))) {
    return financeFailure('invalid_audit', 'confirmation');
  }
  if (!sameStamp(prior, stamp) || prior.expectedVersion !== input.expectedVersion ||
    prior.today !== input.today || prior.date !== input.payload?.date ||
    !sameOpenings(prior.balances, input.payload?.balances)) {
    return financeFailure('operation_conflict', 'operationId');
  }

  const window = classifyDateCoverage(prior.date, baseline.date, prior.today);
  if (!window.ok || window.value !== 'covered' || !validVersion(baseline.version)) {
    return financeFailure('invalid_audit', 'confirmation');
  }
  const registry = readAccountRegistry(accounts, prior.today);
  if (!registry.ok) return registry;
  const rows = registry.value.accounts;
  // Validate the whole current snapshot: accounts can have opened since confirmation.
  const openings = checkOpeningTotals(readConfirmedOpenings(rows, baseline, undefined));
  if (!openings.ok) return openings;

  return { ok: true, value: baseline };
}

export function confirmBaseline(
  accounts: readonly Account[], baseline: Baseline,
  input: ConfirmBaselineInput,
): FinanceResult<ConfirmedBaseline> {
  const audit = auditStamp(input);
  if (!audit.ok) return audit;
  if (baseline.status === 'confirmed') return replayConfirmation(accounts, baseline, input, audit.value);

  const version = versionAfter(baseline.version, input.expectedVersion);
  if (!version.ok) return version;
  const window = classifyDateCoverage(baseline.date, baseline.date, input.today);
  if (!window.ok) return financeFailure(window.error.code, window.error.field);
  const registry = readAccountRegistry(accounts, input.today);
  if (!registry.ok) return registry;
  if (registry.value.capacity === 'active_limit_review') return financeFailure('active_limit', 'accounts');
  const futureAccount = registry.value.accounts.find(row => row.status === 'not_open');
  if (futureAccount) return financeFailure('future', 'openedOn', futureAccount.account.id);
  if (!registry.value.accounts.some(({ account }) => account.openedOn <= baseline.date)) {
    return financeFailure('missing_accounts', 'accounts');
  }

  const totals = checkOpeningTotals(readOpenings(registry.value.accounts, baseline.date, input.today, baseline.balances));
  if (!totals.ok) return totals;
  const balances = totals.value.positions.map(({ accountId, amount }) => ({ accountId, amount }));
  if (baseline.date !== input.payload?.date || !sameOpenings(balances, input.payload?.balances)) {
    return financeFailure('operation_conflict', 'payload');
  }
  const initialIds = new Set(totals.value.positions.filter(row => row.effectiveOn === baseline.date)
    .map(row => row.accountId));
  return { ok: true, value: {
    status: 'confirmed', date: baseline.date, version: version.value,
    confirmation: {
      ...audit.value, date: baseline.date, today: input.today, accountIds: balances.map(row => row.accountId),
      balances: balances.map(row => ({ ...row })),
      version: version.value, expectedVersion: input.expectedVersion,
    },
    initialBalances: balances.filter(row => initialIds.has(row.accountId)),
    laterOpenings: balances.filter(row => !initialIds.has(row.accountId)),
    accountOpeningVersions: [], revisions: [], firstCommittedHistory: null,
  } };
}

function validHistory(history: HistoryRecord): history is CommittedHistory {
  return isOpaqueId(history?.id) &&
    (history.status === 'posted' || history.status === 'cancelled' || history.status === 'imported');
}

function compatibleHistory(lock: CommittedHistory, current: HistoryRecord): boolean {
  return current.status === lock.status || current.status === 'cancelled';
}

/** Check the committed record behind the monotonic lock against the supplied history coverage. */
export function validateHistorySnapshot(baseline: Baseline, history: HistorySnapshot): FinanceResult<HistorySnapshot['coverage']> {
  const invalid = () => financeFailure('invalid_audit', 'history');
  if (!history || (history.coverage !== 'complete' && history.coverage !== 'partial') ||
    !Array.isArray(history.records)) return invalid();

  const records = new Map<string, HistoryRecord>();
  let committed = false;
  for (const record of history.records) {
    if (!isOpaqueId(record?.id) || records.has(record.id) ||
      (record.status !== 'quarantined' && !validHistory(record))) return invalid();
    if (record.status !== 'quarantined') committed = true;
    records.set(record.id, record);
  }
  if (baseline.status === 'confirmed') {
    const lock = baseline.firstCommittedHistory;
    if (lock === null) {
      if (committed) return invalid();
    } else {
      if (!validHistory(lock)) return invalid();
      const current = records.get(lock.id);
      if (current ? !compatibleHistory(lock, current) : history.coverage === 'complete') return invalid();
    }
  }
  return { ok: true, value: history.coverage };
}

/** Validate the activation evidence independently of the current set of opening amounts. */
function readOpeningConfirmation(
  rows: readonly AccountAtDate[], baseline: ConfirmedBaseline, subsequentIds: ReadonlySet<string>,
): FinanceResult<OpeningTotals> {
  const invalid = () => financeFailure('invalid_audit', 'confirmation');
  const { confirmation } = baseline;
  if (!confirmation || confirmation.date !== baseline.date || !auditStamp(confirmation).ok ||
    !validVersion(confirmation.expectedVersion) || confirmation.version !== confirmation.expectedVersion + 1 ||
    confirmation.version > baseline.version ||
    !classifyDateCoverage(baseline.date, baseline.date, confirmation.today).ok ||
    !Array.isArray(confirmation.accountIds) || !Array.isArray(confirmation.balances)) return invalid();

  const ids = new Set(confirmation.accountIds);
  if (ids.size !== confirmation.accountIds.length || confirmation.balances.length !== ids.size) return invalid();
  const originalRows = rows.filter(({ account }) => ids.has(account.id));
  if (originalRows.length !== ids.size || originalRows.some(({ account }) =>
    account.openedOn > confirmation.today || subsequentIds.has(account.id)) ||
    rows.some(({ account }) => account.openedOn <= baseline.date && !ids.has(account.id))) return invalid();

  const facts = readOpenings(originalRows, baseline.date, undefined, confirmation.balances);
  if (!facts.ok || facts.value.missingIds.length) return invalid();
  return totalOpenings(facts.value.positions);
}

function effectiveBalances(
  baseline: ConfirmedBaseline, original: readonly OpeningPosition[],
): FinanceResult<readonly OpeningBalance[]> {
  const { confirmation, firstCommittedHistory: lock } = baseline;
  const operations = new Set([confirmation.operationId]);
  const versions = new Set([confirmation.version]);
  function recordVersion(version: number): boolean {
    if (!validVersion(version) || version <= confirmation.version ||
      version > baseline.version || versions.has(version)) return false;
    versions.add(version);
    return true;
  }
  if (lock !== null && (!validHistory(lock) || !recordVersion(lock.version))) {
    return financeFailure('invalid_audit', 'history');
  }
  for (const opening of baseline.accountOpeningVersions) {
    if (!recordVersion(opening.version)) return financeFailure('invalid_audit', 'accountOpeningVersions');
  }
  const byId = new Map(original.filter(row => row.effectiveOn === baseline.date)
    .map(row => [row.accountId, row.amount]));
  for (const revision of baseline.revisions) {
    if (!revision || typeof revision !== 'object') return financeFailure('invalid_audit', 'revisions');
  }
  const revisions = [...baseline.revisions].sort((a, b) => a.version - b.version ||
    compareText(a.operationId, b.operationId));
  for (const revision of revisions) {
    const audit = auditStamp(revision);
    const delta = adjustmentDelta(revision.before, revision.after);
    if (!audit.ok || !validVersion(revision.expectedVersion) || revision.version !== revision.expectedVersion + 1 ||
      !recordVersion(revision.version) || (lock !== null && revision.version >= lock.version) ||
      operations.has(revision.operationId) || revision.before !== byId.get(revision.accountId) ||
      !delta.ok || delta.value === '0' || delta.value !== revision.delta || typeof revision.reason !== 'string' ||
      !revision.reason.trim()) {
      return financeFailure('invalid_audit', 'revisions');
    }
    operations.add(revision.operationId);
    byId.set(revision.accountId, revision.after);
  }
  if (versions.size - 1 !== baseline.version - confirmation.version) {
    return financeFailure('invalid_audit', 'version');
  }
  if (revisions.length) {
    const totals = totalOpenings(original.map(row => ({ ...row, amount: byId.get(row.accountId) ?? row.amount })));
    if (!totals.ok) return totals;
  }
  // Confirmation and revisions verify the evidence. Missing current facts remain missing.
  return { ok: true, value: baseline.initialBalances.map(row =>
    parseIdr(row.amount).ok ? { ...row, amount: byId.get(row.accountId)! } : row) };
}

function readConfirmedOpenings(
  rows: readonly AccountAtDate[], baseline: ConfirmedBaseline, asOf: string | undefined,
): ReturnType<typeof readOpenings> {
  if (!Array.isArray(baseline.initialBalances) || !Array.isArray(baseline.laterOpenings) ||
    !Array.isArray(baseline.accountOpeningVersions) || !Array.isArray(baseline.revisions)) {
    return financeFailure('invalid_baseline', 'baseline');
  }
  if (!rows.some(({ account }) => account.openedOn <= baseline.date)) {
    return financeFailure('missing_accounts', 'accounts');
  }

  const current = readOpenings(rows, baseline.date, undefined, baseline.initialBalances, baseline.laterOpenings);
  if (!current.ok) return current;
  const accounts = new Map(rows.map(({ account }) => [account.id, account]));
  const subsequentIds = new Set<string>();
  const invalidOpening = () => financeFailure('invalid_audit', 'accountOpeningVersions');
  for (const opening of baseline.accountOpeningVersions) {
    const account = accounts.get(opening?.accountId);
    if (!account || account.openedOn <= baseline.date || account.openedOn !== opening.openedOn ||
      subsequentIds.has(account.id)) return invalidOpening();
    subsequentIds.add(account.id);
  }
  const confirmation = readOpeningConfirmation(rows, baseline, subsequentIds);
  if (!confirmation.ok) return confirmation;
  const original = new Map(confirmation.value.positions.map(row => [row.accountId, row.amount]));
  for (const opening of current.value.positions) {
    const prior = original.get(opening.accountId);
    if (prior === undefined) {
      if (!subsequentIds.has(opening.accountId)) return invalidOpening();
    } else if (prior !== opening.amount) {
      return financeFailure('invalid_audit', 'confirmation');
    }
  }

  const effective = effectiveBalances(baseline, confirmation.value.positions);
  if (!effective.ok) return effective;
  const openings = baseline.revisions.length === 0 ? current :
    readOpenings(rows, baseline.date, undefined, effective.value, baseline.laterOpenings);
  if (!openings.ok) return openings;
  if (asOf === undefined) return openings;
  return { ok: true, value: {
    positions: openings.value.positions.filter(row => row.effectiveOn <= asOf),
    missingIds: openings.value.missingIds.filter(id => accounts.get(id)!.openedOn <= asOf),
  } };
}

/** Read effective opening facts from a validated registry, retaining known facts when some are missing. */
export function readOpeningFacts(
  rows: readonly AccountAtDate[], baseline: Baseline, through: string,
): ReturnType<typeof readOpenings> {
  if (!baseline || (baseline.status !== 'confirmed' && baseline.status !== 'draft') ||
    !validVersion(baseline.version)) {
    return financeFailure('invalid_baseline', 'baseline');
  }
  if (baseline.status === 'confirmed') return readConfirmedOpenings(rows, baseline, through);
  if (!Array.isArray(baseline.balances)) return financeFailure('invalid_baseline', 'baseline');
  const draft = readOpenings(rows, baseline.date, through, baseline.balances);
  if (!draft.ok) return draft;
  return { ok: true, value: { positions: [], missingIds: draft.value.missingIds } };
}

export function projectOpenings(
  accounts: readonly Account[], baseline: Baseline, asOf: string, today: string, history?: HistorySnapshot,
): OpeningProjection {
  const invalid = (error: FinanceIssue): OpeningProjection => ({ status: 'invalid', error });
  if ((baseline.status !== 'confirmed' && baseline.status !== 'draft') || !validVersion(baseline.version)) {
    return invalid({ code: 'invalid_baseline', field: 'baseline' });
  }
  const window = classifyDateCoverage(asOf, baseline.date, today);
  if (!window.ok) return invalid(window.error);
  const registry = readAccountRegistry(accounts, asOf);
  if (!registry.ok) return invalid(registry.error);

  const openings = readOpeningFacts(registry.value.accounts, baseline, asOf);
  if (!openings.ok) return invalid(openings.error);
  if (history !== undefined) {
    const checked = validateHistorySnapshot(baseline, history);
    if (!checked.ok) return invalid(checked.error);
  }
  if (window.value !== 'covered') return { status: window.value };
  if (baseline.status === 'draft') {
    return { status: 'missing', reason: 'draft', accountIds: openings.value.missingIds };
  }
  if (openings.value.missingIds.length) {
    return { status: 'missing', reason: 'balances', accountIds: openings.value.missingIds };
  }
  if (history?.coverage === 'partial') return { status: 'missing', reason: 'history', accountIds: [] };
  const totals = totalOpenings(openings.value.positions);
  if (!totals.ok) return invalid(totals.error);
  return { status: 'confirmed', ...totals.value };
}

export function reviseOpeningBalance(
  accounts: readonly Account[], baseline: ConfirmedBaseline,
  input: AuditInput & VersionedInput & Readonly<{
    accountId: string; amount: unknown; reason: string; today: string; history: HistorySnapshot;
  }>,
): FinanceResult<ConfirmedBaseline> {
  const audit = auditStamp(input);
  if (!audit.ok) return audit;
  if (input.history === undefined) return financeFailure('missing', 'history');
  const current = projectOpenings(accounts, baseline, input.today, input.today, input.history);
  if (current.status === 'invalid') return { ok: false, error: current.error };
  if (input.history.coverage === 'partial') return financeFailure('missing', 'history');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  const amount = parseIdr(input.amount);
  const prior = baseline.revisions.find(revision => revision.operationId === input.operationId);
  if (prior) {
    return sameStamp(prior, audit.value) && prior.expectedVersion === input.expectedVersion &&
      prior.accountId === input.accountId && amount.ok && prior.after === amount.value && prior.reason === reason
      ? { ok: true, value: baseline }
      : financeFailure('operation_conflict', 'operationId');
  }
  if (baseline.confirmation.operationId === input.operationId) {
    return financeFailure('operation_conflict', 'operationId');
  }
  if (baseline.firstCommittedHistory !== null) return financeFailure('review_context', 'history');
  const version = versionAfter(baseline.version, input.expectedVersion);
  if (!version.ok) return version;
  if (!isOpaqueId(input.accountId)) return financeFailure('invalid_id', 'accountId');
  const account = accounts.find(row => row.id === input.accountId);
  if (!account) return financeFailure('unknown_account', 'accountId', input.accountId);
  if (account.openedOn > baseline.date) return financeFailure('opening_requires_zero', 'balances', account.id);
  if (current.status !== 'confirmed') return financeFailure('missing', 'balances', account.id);
  const position = current.positions.find(row => row.accountId === account.id);
  if (!position) return financeFailure('missing', 'balances', account.id);
  if (!amount.ok) return financeFailure(amount.error.code, 'amount', account.id);

  const delta = adjustmentDelta(position.amount, amount.value);
  if (!delta.ok) return financeFailure(delta.error.code, 'delta', account.id);
  if (delta.value === '0') return { ok: true, value: baseline };
  if (!reason) return financeFailure('invalid_audit', 'reason', account.id);
  if (statusAt(account, baseline.date) === 'archived' ||
    account.statusChanges.some(change => change.status === 'archived' && change.effectiveOn > baseline.date)) {
    return financeFailure('archive_boundary_conflict', 'balances', account.id);
  }
  const totals = totalOpenings(current.positions.map(row =>
    row.accountId === account.id ? { ...row, amount: amount.value } : row));
  if (!totals.ok) return totals;

  const revision: OpeningRevision = {
    ...audit.value, version: version.value, expectedVersion: input.expectedVersion, accountId: account.id,
    before: position.amount, after: amount.value, delta: delta.value, reason,
  };
  return { ok: true, value: {
    ...baseline, version: version.value,
    revisions: [...baseline.revisions, revision].sort((a, b) => a.version - b.version),
  } };
}

/** Persist a monotonic lock when a financial record has ever been committed. */
export function markCommittedHistory(
  baseline: ConfirmedBaseline, history: CommittedHistory,
): FinanceResult<ConfirmedBaseline> {
  if (!validHistory(history)) return financeFailure('invalid_audit', 'history');
  const lock = baseline.firstCommittedHistory;
  if (lock !== null) {
    if (!validHistory(lock) || !validVersion(lock.version) || !validVersion(baseline.confirmation?.version) ||
      lock.version <= baseline.confirmation.version ||
      lock.version > baseline.version || (lock.id === history.id && !compatibleHistory(lock, history))) {
      return financeFailure('invalid_audit', 'history');
    }
    return { ok: true, value: baseline };
  }
  const version = versionAfter(baseline.version, baseline.version);
  if (!version.ok) return version;
  return { ok: true, value: {
    ...baseline, version: version.value,
    firstCommittedHistory: { id: history.id, status: history.status, version: version.value },
  } };
}

/** Create the registry record and its confirmed Rp0 opening as one pure state change. */
export function openAccountAfterBaseline(
  accounts: readonly Account[], baseline: ConfirmedBaseline,
  input: AccountInput & VersionedInput & Readonly<{ today: string }>,
): FinanceResult<Readonly<{ accounts: readonly Account[]; baseline: ConfirmedBaseline }>> {
  const version = versionAfter(baseline.version, input.expectedVersion);
  if (!version.ok) return version;
  const date = parseBusinessDate(input.openedOn);
  if (!date.ok) return financeFailure(date.error.code, 'openedOn');
  if (date.value <= baseline.date) return financeFailure('invalid_date_range', 'openedOn', input.id);
  const current = projectOpenings(accounts, baseline, input.today, input.today);
  if (current.status === 'invalid') return { ok: false, error: current.error };
  if (current.status !== 'confirmed') return financeFailure('missing', 'balances');

  const { id, label, type, openedOn } = input;
  const registry = openAccount(accounts, { id, label, type, openedOn }, input.today);
  if (!registry.ok) return registry;
  return { ok: true, value: {
    accounts: registry.value,
    baseline: {
      ...baseline, version: version.value,
      laterOpenings: [...baseline.laterOpenings, { accountId: id, amount: '0' }].sort(byAccountId),
      accountOpeningVersions: [...baseline.accountOpeningVersions, { accountId: id, openedOn, version: version.value }],
    },
  } };
}
