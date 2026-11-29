import { addCalendarDays, parseBusinessDate } from './business-date';
import { parseIdr } from './money';
import { compareIssues, compareText, financeFailure, isOpaqueId } from './finance-validation';
import type { FinanceIssue, FinanceResult, IssueCode } from './finance-validation';

export const ACTIVE_ACCOUNT_LIMIT = 50;

export type AccountType = 'operational' | 'savings';
export type AccountStatus = 'active' | 'hidden' | 'archived';
export type BalanceEvidence =
  | Readonly<{ status: 'confirmed'; accountId: string; asOf: string; amount: unknown }>
  | Readonly<{ status: 'unknown'; accountId: string; asOf: string }>;

type ArchiveEvidence = Readonly<{ status: 'confirmed'; accountId: string; asOf: string; amount: '0' }>;
type EffectiveChange = Readonly<{ effectiveOn: string; sequence?: number }>;
export type AccountStatusChange = EffectiveChange & (
  | Readonly<{ status: 'active' | 'hidden' }>
  | Readonly<{ status: 'archived'; evidence: ArchiveEvidence }>
);

export type Account = Readonly<{
  id: string;
  label: string;
  type: AccountType;
  openedOn: string;
  order: number;
  statusChanges: readonly AccountStatusChange[];
}>;

export type AccountInput = Pick<Account, 'id' | 'label' | 'type' | 'openedOn'>;
export type AccountAtDate = Readonly<{ account: Account; status: AccountStatus | 'not_open' }>;

type ArchiveGuidance = readonly ['record_actual_transfer', 'reconcile_balance', 'hide_account'];
const archiveGuidance: ArchiveGuidance = ['record_actual_transfer', 'reconcile_balance', 'hide_account'];

export type ArchiveAssessment =
  | Readonly<{ eligible: true; evidence: ArchiveEvidence }>
  | Readonly<{
    eligible: false;
    code: 'balance_unknown' | 'balance_nonzero' | 'balance_wrong_date';
    requiredAsOf: string;
    recordedAmount: string | null;
    guidance: ArchiveGuidance;
  }>;

type ArchiveAssessmentFailure = Extract<ArchiveAssessment, { eligible: false }>;

function labelKey(label: string): string {
  return label.trim().normalize('NFC').toLocaleLowerCase('id-ID').normalize('NFC');
}

function validLabel(label: unknown): label is string {
  return typeof label === 'string' && label.trim().length > 0;
}

function compareAccounts(a: Account, b: Account): number {
  return a.order - b.order || compareText(a.id, b.id);
}

function compareChanges(a: EffectiveChange, b: EffectiveChange): number {
  return compareText(a.effectiveOn, b.effectiveOn) || (a.sequence ?? 0) - (b.sequence ?? 0);
}

/** Read a validated account's status at the start of a business day. */
export function statusAt(account: Account, asOf: string): AccountAtDate['status'] {
  if (asOf < account.openedOn) return 'not_open';
  let latest: AccountStatusChange | undefined;
  for (const change of account.statusChanges) {
    if (change.effectiveOn <= asOf && (!latest || compareChanges(change, latest) > 0)) latest = change;
  }
  return latest?.status ?? 'active';
}

function validateArchiveEvidence(
  account: Account, change: Extract<AccountStatusChange, { status: 'archived' }>,
): FinanceIssue | undefined {
  const previous = addCalendarDays(change.effectiveOn, -1);
  const evidence = change.evidence;
  if (!previous.ok || previous.value < account.openedOn || evidence?.status !== 'confirmed' ||
    evidence.accountId !== account.id || evidence.asOf !== previous.value) {
    return { code: 'invalid_evidence', field: 'evidence', accountId: account.id };
  }
  const amount = parseIdr(evidence.amount);
  if (!amount.ok || amount.value !== '0') {
    return { code: 'invalid_evidence', field: 'evidence', accountId: account.id };
  }
}

function validateStatusChanges(account: Account, issues: FinanceIssue[]): AccountStatusChange[] {
  const report = (code: IssueCode, field: string) => issues.push({ code, field, accountId: account.id });
  if (!Array.isArray(account.statusChanges)) {
    report('invalid_status', 'statusChanges');
    return [];
  }
  const validChanges = account.statusChanges.filter(change => {
    if (!change || typeof change !== 'object') {
      report('invalid_status', 'statusChanges');
      return false;
    }
    const date = parseBusinessDate(change.effectiveOn);
    if (!date.ok) {
      report(date.error.code, 'effectiveOn');
      return false;
    }
    if (date.value < account.openedOn) report('invalid_date_range', 'effectiveOn');
    if (change.sequence !== undefined && (!Number.isSafeInteger(change.sequence) || change.sequence < 0)) {
      report('invalid_transition', 'sequence');
      return false;
    }
    return true;
  });
  const changes = validChanges.sort(compareChanges);
  let duplicateDate = false;
  for (const [index, change] of changes.entries()) {
    if (index > 0 && compareChanges(changes[index - 1], change) === 0) duplicateDate = true;

    if (change.status === 'archived') {
      const issue = validateArchiveEvidence(account, change);
      if (issue) issues.push(issue);
    } else if (change.status !== 'active' && change.status !== 'hidden') {
      report('invalid_status', 'status');
    }
  }
  if (duplicateDate) {
    report('duplicate_effective_date', 'effectiveOn');
    return changes;
  }

  let status: AccountStatus = 'active';
  for (const change of changes) {
    if (change.status === status || (status === 'archived' && change.status === 'hidden')) {
      report('invalid_transition', 'status');
    }
    status = change.status;
  }
  return changes;
}

export function readAccountRegistry(accounts: readonly Account[], asOf: unknown): FinanceResult<Readonly<{
  accounts: readonly AccountAtDate[];
  activeCount: number;
  archivedCount: number;
  capacity: 'available' | 'full' | 'active_limit_review';
}>> {
  const day = parseBusinessDate(asOf);
  if (!day.ok) return financeFailure(day.error.code, 'asOf');

  const issues: FinanceIssue[] = [];
  const ids = new Set<string>();
  const labels = new Map<string, string[]>();
  const rows = accounts.flatMap(account => {
    if (!account || typeof account !== 'object') {
      issues.push({ code: 'invalid_id', field: 'id' });
      return [];
    }
    const accountId = isOpaqueId(account.id) ? account.id : undefined;
    const report = (code: IssueCode, field: string) => issues.push(financeFailure(code, field, accountId).error);
    if (!accountId) report('invalid_id', 'id');
    else if (ids.has(accountId)) report('duplicate_id', 'id');
    else ids.add(accountId);
    if (!validLabel(account.label)) report('invalid_label', 'label');
    else {
      const key = labelKey(account.label);
      const matches = labels.get(key) ?? [];
      matches.push(accountId ?? '');
      labels.set(key, matches);
    }
    if (account.type !== 'operational' && account.type !== 'savings') report('invalid_type', 'type');
    if (!Number.isSafeInteger(account.order) || account.order < 0) report('invalid_order', 'order');
    const opened = parseBusinessDate(account.openedOn);
    if (!opened.ok) report(opened.error.code, 'openedOn');
    const statusChanges = validateStatusChanges(account, issues);
    return [{ ...account, statusChanges }];
  });

  for (const matches of labels.values()) {
    if (matches.length > 1) {
      for (const id of matches) issues.push(financeFailure('duplicate_label', 'label', id || undefined).error);
    }
  }
  if (issues.length) return { ok: false, error: issues.sort(compareIssues)[0] };

  const dated = rows.sort(compareAccounts).map(account => ({ account, status: statusAt(account, day.value) }));
  const activeCount = dated.filter(row => row.status === 'active' || row.status === 'hidden').length;
  const archivedCount = dated.filter(row => row.status === 'archived').length;
  const capacity = activeCount > ACTIVE_ACCOUNT_LIMIT ? 'active_limit_review' :
    activeCount === ACTIVE_ACCOUNT_LIMIT ? 'full' : 'available';
  return { ok: true, value: { accounts: dated, activeCount, archivedCount, capacity } };
}

/** Backdated openings and restorations must also fit at every subsequent effective boundary. */
function fitsCapacity(accounts: readonly Account[], effectiveOn: string): boolean {
  const changes = new Map<string, number>();
  const add = (day: string, delta: number) => changes.set(day, (changes.get(day) ?? 0) + delta);
  add(effectiveOn, 0);
  for (const account of accounts) {
    add(account.openedOn, 1);
    let active = true;
    for (const change of account.statusChanges) {
      const remainsActive = change.status !== 'archived';
      if (active !== remainsActive) add(change.effectiveOn, remainsActive ? 1 : -1);
      active = remainsActive;
    }
  }
  let count = 0;
  for (const day of [...changes.keys()].sort(compareText)) {
    count += changes.get(day)!;
    if (day >= effectiveOn && count > ACTIVE_ACCOUNT_LIMIT) return false;
  }
  return true;
}

export function openAccount(
  accounts: readonly Account[], input: AccountInput, today: string,
): FinanceResult<readonly Account[]> {
  const before = readAccountRegistry(accounts, today);
  if (!before.ok) return before;
  const opened = parseBusinessDate(input.openedOn);
  if (!opened.ok) return financeFailure(opened.error.code, 'openedOn');
  if (opened.value > today) return financeFailure('future', 'openedOn');
  const rows = before.value.accounts.map(row => row.account);
  // Normalize display order before appending so legacy ties and large valid order values are safe.
  const ordered = rows.map((account, order) => ({ ...account, order }));
  const candidate: Account = {
    id: input.id, type: input.type, openedOn: opened.value,
    label: validLabel(input.label) ? input.label.trim() : input.label,
    order: ordered.length, statusChanges: [],
  };
  const next = readAccountRegistry([...ordered, candidate], today);
  if (!next.ok) return next;
  const result = next.value.accounts.map(row => row.account);
  if (!fitsCapacity(result, input.openedOn)) return financeFailure('active_limit', 'accounts', input.id);
  return { ok: true, value: result };
}

export function renameAccount(
  accounts: readonly Account[], id: string, label: string, today: string,
): FinanceResult<readonly Account[]> {
  const registry = readAccountRegistry(accounts, today);
  if (!registry.ok) return registry;
  if (!isOpaqueId(id)) return financeFailure('invalid_id', 'id');
  if (!registry.value.accounts.some(row => row.account.id === id)) return financeFailure('unknown_account', 'id', id);
  if (!validLabel(label)) return financeFailure('invalid_label', 'label', id);
  const candidate = registry.value.accounts.map(({ account }) =>
    account.id === id ? { ...account, label: label.trim() } : account);
  const next = readAccountRegistry(candidate, today);
  return next.ok ? { ok: true, value: next.value.accounts.map(row => row.account) } : next;
}

export function reorderAccounts(
  accounts: readonly Account[], ids: readonly string[], today: string,
): FinanceResult<readonly Account[]> {
  const registry = readAccountRegistry(accounts, today);
  if (!registry.ok) return registry;
  const byId = new Map(registry.value.accounts.map(({ account }) => [account.id, account]));
  if (ids.some(id => !isOpaqueId(id))) return financeFailure('invalid_id', 'ids');
  if (new Set(ids).size !== ids.length) return financeFailure('duplicate_id', 'ids');
  const unknownId = [...ids].sort(compareText).find(id => !byId.has(id));
  if (unknownId) return financeFailure('unknown_account', 'ids', unknownId);
  if (ids.length !== byId.size) return financeFailure('invalid_order', 'ids');
  return { ok: true, value: ids.map((id, order) => ({ ...byId.get(id)!, order })) };
}

type StatusInput = Readonly<{ accountId: string; effectiveOn: string; today: string }>;

function prepareChange(accounts: readonly Account[], input: StatusInput): FinanceResult<Readonly<{
  accounts: readonly Account[];
  account: Account;
  status: AccountAtDate['status'];
  change: EffectiveChange;
}>> {
  const registry = readAccountRegistry(accounts, input.today);
  if (!registry.ok) return registry;
  const date = parseBusinessDate(input.effectiveOn);
  if (!date.ok) return financeFailure(date.error.code, 'effectiveOn');
  if (date.value > input.today) return financeFailure('future', 'effectiveOn');
  if (!isOpaqueId(input.accountId)) return financeFailure('invalid_id', 'accountId');
  const account = registry.value.accounts.find(row => row.account.id === input.accountId)?.account;
  if (!account) return financeFailure('unknown_account', 'accountId', input.accountId);
  if (date.value < account.openedOn) return financeFailure('invalid_date_range', 'effectiveOn', account.id);
  const latest = account.statusChanges.at(-1);
  if (latest && date.value < latest.effectiveOn) {
    return financeFailure('invalid_date_range', 'effectiveOn', account.id);
  }
  const sequence = latest?.effectiveOn === date.value ? (latest.sequence ?? 0) + 1 : 0;
  if (!Number.isSafeInteger(sequence)) return financeFailure('invalid_transition', 'sequence', account.id);
  return { ok: true, value: {
    accounts: registry.value.accounts.map(row => row.account), account, status: statusAt(account, date.value),
    change: sequence === 0 ? { effectiveOn: date.value } : { effectiveOn: date.value, sequence },
  } };
}

function withStatusChange(
  accounts: readonly Account[], account: Account, change: AccountStatusChange,
): readonly Account[] {
  return accounts.map(row => row.id === account.id
    ? { ...row, statusChanges: [...row.statusChanges, change] }
    : row);
}

export function setAccountVisibility(
  accounts: readonly Account[], input: StatusInput & Readonly<{ hidden: boolean }>,
): FinanceResult<readonly Account[]> {
  const prepared = prepareChange(accounts, input);
  if (!prepared.ok) return prepared;
  const { account, status } = prepared.value;
  if (status === 'archived') return financeFailure('invalid_transition', 'status', account.id);
  if (typeof input.hidden !== 'boolean') return financeFailure('invalid_status', 'hidden', account.id);
  const next = input.hidden ? 'hidden' : 'active';
  if (status === next) return { ok: true, value: prepared.value.accounts };
  return { ok: true, value: withStatusChange(prepared.value.accounts, account, {
    ...prepared.value.change, status: next,
  }) };
}

function assessEvidence(
  account: Account, effectiveOn: string, evidence: BalanceEvidence | undefined,
): FinanceResult<ArchiveAssessment> {
  const previous = addCalendarDays(effectiveOn, -1);
  if (!previous.ok) return financeFailure(previous.error.code, 'effectiveOn', account.id);
  if (previous.value < account.openedOn) return financeFailure('invalid_date_range', 'effectiveOn', account.id);
  const blocked = (code: ArchiveAssessmentFailure['code'], recordedAmount: string | null = null) => ({
    ok: true as const, value: { eligible: false as const, code, requiredAsOf: previous.value,
      recordedAmount, guidance: archiveGuidance },
  });
  if (!evidence) return blocked('balance_unknown');
  if (evidence.accountId !== account.id) return financeFailure('invalid_evidence', 'accountId', account.id);
  const date = parseBusinessDate(evidence.asOf);
  if (!date.ok) return financeFailure(date.error.code, 'evidence.asOf', account.id);
  if (date.value !== previous.value) return blocked('balance_wrong_date');
  if (evidence.status === 'unknown') return blocked('balance_unknown');
  if (evidence.status !== 'confirmed') return financeFailure('invalid_evidence', 'evidence.status', account.id);
  const amount = parseIdr(evidence.amount);
  if (!amount.ok) {
    if (amount.error.code === 'missing') return blocked('balance_unknown');
    return financeFailure(amount.error.code, 'evidence.amount', account.id);
  }
  if (amount.value !== '0') return blocked('balance_nonzero', amount.value);
  return { ok: true, value: { eligible: true, evidence: {
    accountId: account.id, status: 'confirmed', asOf: previous.value, amount: '0',
  } } };
}

type ArchiveInput = StatusInput & Readonly<{ evidence?: BalanceEvidence }>;

export function assessArchive(accounts: readonly Account[], input: ArchiveInput): FinanceResult<ArchiveAssessment> {
  const prepared = prepareChange(accounts, input);
  if (!prepared.ok) return prepared;
  if (prepared.value.status === 'archived') return financeFailure('invalid_transition', 'status', input.accountId);
  return assessEvidence(prepared.value.account, input.effectiveOn, input.evidence);
}

export function archiveAccount(
  accounts: readonly Account[], input: ArchiveInput,
): FinanceResult<readonly Account[]> | Readonly<{ ok: false; error: FinanceIssue; archive: ArchiveAssessmentFailure }> {
  const prepared = prepareChange(accounts, input);
  if (!prepared.ok) return prepared;
  const { account, status } = prepared.value;
  if (status === 'archived') return financeFailure('invalid_transition', 'status', account.id);
  const assessment = assessEvidence(account, input.effectiveOn, input.evidence);
  if (!assessment.ok) return assessment;
  if (!assessment.value.eligible) {
    return { ...financeFailure(assessment.value.code, 'evidence', account.id), archive: assessment.value };
  }
  return { ok: true, value: withStatusChange(prepared.value.accounts, account, {
    ...prepared.value.change, status: 'archived', evidence: assessment.value.evidence,
  }) };
}

export function restoreAccount(accounts: readonly Account[], input: StatusInput): FinanceResult<readonly Account[]> {
  const prepared = prepareChange(accounts, input);
  if (!prepared.ok) return prepared;
  const { account, status } = prepared.value;
  if (status !== 'archived') return financeFailure('invalid_transition', 'status', account.id);
  const candidate = withStatusChange(prepared.value.accounts, account, {
    ...prepared.value.change, status: 'active',
  });
  if (!fitsCapacity(candidate, input.effectiveOn)) return financeFailure('active_limit', 'accounts', account.id);
  return { ok: true, value: candidate };
}
