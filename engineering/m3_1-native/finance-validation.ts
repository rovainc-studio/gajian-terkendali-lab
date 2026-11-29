import type { DateErrorCode } from './business-date';
import type { MoneyErrorCode } from './money';

export type IssueCode = DateErrorCode | MoneyErrorCode | 'balance_unknown' | 'balance_nonzero' | 'balance_wrong_date' |
  'invalid_id' | 'duplicate_id' | 'unknown_account' | 'invalid_label' | 'duplicate_label' |
  'invalid_type' | 'invalid_order' | 'invalid_status' | 'invalid_transition' |
  'duplicate_effective_date' | 'invalid_evidence' | 'active_limit' | 'future' |
  'invalid_baseline' | 'baseline_locked' | 'stale_version' | 'operation_conflict' |
  'missing_accounts' | 'duplicate_opening' | 'opening_requires_zero' |
  'review_context' | 'archive_boundary_conflict' | 'invalid_audit' | 'stale_preview' |
  'missing_history' | 'partial_history' | 'invalid_reference' | 'inactive_record' |
  'outside_baseline' | 'duplicate_effect' | 'partial_cash' | 'version_overflow' | 'allocation_mismatch';

export type FinanceIssue = Readonly<{ code: IssueCode; field: string; accountId?: string }>;
type Failure = Readonly<{ ok: false; error: FinanceIssue }>;
export type FinanceResult<T> = Readonly<{ ok: true; value: T }> | Failure;

export function financeFailure(code: IssueCode, field: string, accountId?: string): Failure {
  const error = accountId === undefined ? { code, field } : { code, field, accountId };
  return { ok: false, error };
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareIssues(a: FinanceIssue, b: FinanceIssue): number {
  return compareText(a.code, b.code) || compareText(a.field, b.field) ||
    compareText(a.accountId ?? '', b.accountId ?? '');
}

/** Opaque identifiers are compared verbatim. The caller supplies their value. */
export function isOpaqueId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.exec(id)?.[0] === id;
}
