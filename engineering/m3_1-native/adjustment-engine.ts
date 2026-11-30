import { markCommittedHistory, projectOpenings, reviseOpeningBalance } from './baseline';
import { classifyDateCoverage } from './business-date';
import { isOpaqueId } from './finance-validation';
import { accountPostings, classifyFlows, flowFields, isOrdinaryTransaction } from './ledger-events';
import { projectLedger } from './ledger-projection';
import { adjustmentDelta, parseIdr, sumIdr } from './money';
import {
  adjustmentEventId, adjustmentReference, applyAuditPayload, canonicalOperation, operationDate,
  paymentReference, replayOperationAudit, sameOperation, transactionReference,
} from './operation-audit';
import type { ConfirmedBaseline } from './baseline';
import type { FinanceResult } from './finance-validation';
import type { LedgerInput, LedgerIssue, LedgerProjection } from './ledger-projection';
import type {
  AdjustmentReference, AdjustmentSnapshot, BalanceConfirmation, FinanceOperation, OperationAuditEntry, PaymentReference, TransactionChange, TransactionReference,
} from './operation-audit';

export type {
  AdjustmentReference, AdjustmentSnapshot, BalanceConfirmation, FinanceOperation, OperationAuditEntry,
  OperationPayload, PaymentReference, RepaymentSplit, TransactionChange, TransactionReference,
} from './operation-audit';

type ConfirmedLedger = Extract<LedgerProjection, { cashStatus: 'confirmed' }>;
type Replayed = Extract<ReturnType<typeof replayOperationAudit>, { ok: true }>['value'];
type OperationFailure = Readonly<{ ok: false; error: LedgerIssue; issues: readonly LedgerIssue[] }>;
type OperationResult<T> = Readonly<{ ok: true; value: T }> | OperationFailure;

function failure(error: LedgerIssue, issues: readonly LedgerIssue[] = [error]): OperationFailure {
  return { ok: false, error, issues };
}

function ledgerInput(snapshot: AdjustmentSnapshot, state: Replayed): LedgerInput {
  return {
    accounts: snapshot.accounts, baseline: snapshot.baseline, events: [...state.replay.events.values()],
    // Sprint 03 defaults to complete for standalone reads. A mutation needs affirmative evidence.
    historyCoverage: snapshot.historyCoverage === undefined ? 'partial' : snapshot.historyCoverage,
    today: snapshot.today, asOf: snapshot.today,
  };
}

/** Validate audit identity, logical chronology, references and resulting financial effects. */
export function validateOperationAudit(snapshot: AdjustmentSnapshot): FinanceResult<readonly OperationAuditEntry[]> {
  const state = replayOperationAudit(snapshot);
  return state.ok ? { ok: true, value: [...state.value.entries.values()] } : state;
}

/** Project effective events with links and revisions applied, using the independent ledger. */
export function projectAdjustmentLedger(snapshot: AdjustmentSnapshot, asOf = snapshot.today): OperationResult<LedgerProjection> {
  const state = replayOperationAudit(snapshot);
  if (!state.ok) return failure(state.error);
  return { ok: true, value: projectLedger({ ...ledgerInput(snapshot, state.value), asOf }) };
}

function completeLedger(snapshot: AdjustmentSnapshot, projection: LedgerProjection): OperationResult<ConfirmedLedger> {
  if (projection.cashStatus === 'invalid') return failure(projection.issues[0], projection.issues);
  if (snapshot.historyCoverage === undefined) return failure({ code: 'missing_history', field: 'historyCoverage' });
  if (snapshot.historyCoverage === 'partial') return failure({ code: 'partial_history', field: 'historyCoverage' });
  switch (projection.cashStatus) {
    case 'confirmed': return { ok: true, value: projection };
    case 'missing': return failure({ code: 'missing', field: 'recorded' });
    case 'partial': return failure({ code: 'partial_cash', field: 'recorded' });
    default: return failure({ code: projection.cashStatus, field: 'effectiveOn' });
  }
}

export type BalanceRequest = Readonly<{
  context: 'opening' | 'running';
  accountId: string;
  effectiveOn: string;
  observed?: unknown;
}>;

type BalanceTotals = Readonly<{ account: string; operational: string; savings: string; tracked: string; signedAdjustments: string }>;
type Change = Readonly<{ before: BalanceTotals; after: BalanceTotals }>;
type Warning = 'backdated' | 'classification_partial' | 'archive_outside_coverage';
type PreviewDetails = Readonly<{
  accountId: string;
  effectiveOn: string;
  expectedVersion: number;
  recorded: string | null;
  observed: string | null;
  delta: string | null;
  totals: Readonly<{ effective: Change; latest: Change; opening: Change | null }> | null;
  warnings: readonly Warning[];
}>;

export type BalancePreview = PreviewDetails & (
  | Readonly<{ status: 'opening_revision' | 'dated_reconciliation' | 'already_matches'; issues: readonly []; confirmation: BalanceConfirmation }>
  | Readonly<{ status: 'missing' | 'partial' | 'invalid' | 'review_context'; issues: readonly LedgerIssue[] }>
);

function balanceTotals(projection: ConfirmedLedger, account: string): BalanceTotals {
  const { operational, savings, tracked } = projection.balances;
  return { account, operational, savings, tracked, signedAdjustments: projection.flows.signedAdjustments };
}

function totalsChange(
  before: BalanceTotals, delta: string, type: 'operational' | 'savings', dated: boolean,
): OperationResult<Change> {
  const fields: readonly (keyof BalanceTotals)[] = dated
    ? ['account', type, 'tracked', 'signedAdjustments'] : ['account', type, 'tracked'];
  const after = { ...before };
  for (const field of fields) {
    const total = sumIdr([before[field], delta]);
    if (!total.ok) return failure({ code: total.error.code, field });
    after[field] = total.value;
  }
  return { ok: true, value: { before, after } };
}

function previewFailureStatus(code: LedgerIssue['code']) {
  switch (code) {
    case 'missing':
    case 'missing_history': return 'missing';
    case 'partial_history':
    case 'partial_cash': return 'partial';
    case 'review_context': return 'review_context';
    default: return 'invalid';
  }
}

/** Preview an explicit context and end-of-day date. Missing amounts remain unfilled. */
export function previewBalanceAdjustment(snapshot: AdjustmentSnapshot, request: BalanceRequest): BalancePreview {
  const state = replayOperationAudit(snapshot);
  return previewWithLedger(snapshot, request, state.ok
    ? { ok: true, value: ledgerInput(snapshot, state.value) } : state);
}

function previewWithLedger(
  snapshot: AdjustmentSnapshot, request: BalanceRequest, ledger: FinanceResult<LedgerInput>,
  projections?: Readonly<{ atDate: ConfirmedLedger; latest: ConfirmedLedger }>,
): BalancePreview {
  const { accountId, effectiveOn } = request;
  const observed = parseIdr(request.observed);
  const warnings: Warning[] = [];
  let details: PreviewDetails = {
    accountId, effectiveOn, expectedVersion: snapshot.version, recorded: null,
    observed: observed.ok ? observed.value : null, delta: null, warnings, totals: null,
  };
  const reject = (error: LedgerIssue, issues: readonly LedgerIssue[] = [error]): BalancePreview => ({
    ...details, status: previewFailureStatus(error.code), issues,
  });

  if (!ledger.ok) return reject(ledger.error);
  if (!isOpaqueId(accountId)) return reject({ code: 'invalid_id', field: 'accountId' });
  if (request.context !== 'opening' && request.context !== 'running') {
    return reject({ code: 'review_context', field: 'context', accountId });
  }
  const input = ledger.value;
  const window = classifyDateCoverage(effectiveOn, snapshot.baseline?.date, snapshot.today);
  if (!window.ok) return reject(window.error);
  if (window.value !== 'covered') return reject({ code: window.value, field: 'effectiveOn', accountId });
  const checked = projections === undefined ? completeLedger(snapshot, projectLedger({ ...input, asOf: effectiveOn })) :
    { ok: true as const, value: projections.atDate };
  if (!checked.ok) return reject(checked.error, checked.issues);
  const atDate = checked.value;
  const currentAccount = atDate.balances.accounts.find(row => row.accountId === accountId);
  const account = snapshot.accounts.find(row => row.id === accountId);
  if (!account) return reject({ code: 'unknown_account', field: 'accountId', accountId });
  if (!currentAccount) return reject({ code: 'account_not_open', field: 'effectiveOn', accountId });
  if (currentAccount.status === 'archived') return reject({ code: 'account_archived', field: 'effectiveOn', accountId });

  const { baseline } = snapshot;
  if (baseline.status !== 'confirmed') return reject({ code: 'missing', field: 'recorded', accountId });
  const opening = request.context === 'opening';
  const locked = baseline.firstCommittedHistory !== null;
  if (opening ? (locked || effectiveOn !== baseline.date || account.openedOn > baseline.date) :
    (!locked && effectiveOn === baseline.date && account.openedOn <= baseline.date)) {
    return reject({ code: 'review_context', field: 'context', accountId });
  }

  const openingProjection = opening
    ? projectOpenings(snapshot.accounts, baseline, baseline.date, snapshot.today)
    : undefined;
  if (openingProjection?.status === 'invalid') return reject(openingProjection.error);
  if (opening && openingProjection?.status !== 'confirmed') return reject({ code: 'missing', field: 'recorded', accountId });
  const recorded = openingProjection?.status === 'confirmed'
    ? openingProjection.positions.find(row => row.accountId === accountId)?.amount : currentAccount.balance;
  if (recorded === undefined) return reject({ code: 'missing', field: 'recorded', accountId });
  details = { ...details, recorded };
  if (!opening && effectiveOn < snapshot.today) warnings.push('backdated');
  if (atDate.coverage.archiveBoundaries.some(boundary => boundary.status === 'unverified')) {
    warnings.push('archive_outside_coverage');
  }
  const latest = projections === undefined
    ? effectiveOn === snapshot.today ? checked : completeLedger(snapshot, projectLedger(input))
    : { ok: true as const, value: projections.latest };
  if (!latest.ok) return reject(latest.error, latest.issues);
  if (latest.value.classificationStatus === 'partial') warnings.push('classification_partial');
  if (!observed.ok) return reject({ code: observed.error.code, field: 'observed', accountId });

  const delta = adjustmentDelta(recorded, observed.value);
  if (!delta.ok) return reject({ code: delta.error.code, field: 'delta', accountId });
  details = { ...details, delta: delta.value };
  if (delta.value !== '0') {
    const boundary = atDate.coverage.archiveBoundaries.find(row => row.accountId === accountId &&
      row.evidenceAsOf >= effectiveOn && row.status === 'verified');
    if (boundary || (opening && account.statusChanges.some(change =>
      change.status === 'archived' && change.effectiveOn > baseline.date))) {
      return reject({ code: 'archive_boundary_conflict', field: 'archiveEvidence', accountId, date: boundary?.evidenceAsOf });
    }
  }

  const change = totalsChange(balanceTotals(atDate, currentAccount.balance), delta.value, account.type, !opening);
  if (!change.ok) return reject(change.error, change.issues);
  const latestAccount = latest.value.balances.accounts.find(row => row.accountId === accountId)!;
  const latestChange = totalsChange(balanceTotals(latest.value, latestAccount.balance), delta.value, account.type, !opening);
  if (!latestChange.ok) return reject(latestChange.error, latestChange.issues);
  let openingChange: Change | null = null;
  if (openingProjection?.status === 'confirmed') {
    const { operational, savings, tracked } = openingProjection;
    const result = totalsChange({ account: recorded, operational, savings, tracked, signedAdjustments: '0' },
      delta.value, account.type, false);
    if (!result.ok) return reject(result.error, result.issues);
    openingChange = result.value;
  }

  return {
    ...details, totals: { effective: change.value, latest: latestChange.value, opening: openingChange },
    status: delta.value === '0' ? 'already_matches' : opening ? 'opening_revision' : 'dated_reconciliation',
    issues: [],
    confirmation: {
      kind: opening ? 'revise_opening' : 'reconcile_balance', accountId, effectiveOn, recorded,
      observed: observed.value, delta: delta.value,
    },
  };
}

function reviewState(snapshot: AdjustmentSnapshot): OperationResult<Replayed> {
  const state = replayOperationAudit(snapshot);
  if (!state.ok) return failure(state.error);
  const current = completeLedger(snapshot, projectLedger(ledgerInput(snapshot, state.value)));
  if (!current.ok) return current;
  return state;
}

export { transactionEventId } from './operation-audit';

export function readAuditedTransactions(snapshot: AdjustmentSnapshot) {
  const state = replayOperationAudit(snapshot);
  if (!state.ok) return state;
  return { ok: true, value: [...state.value.replay.events.values()].filter(isOrdinaryTransaction) } as const;
}

export function reviewTransactionRecord(snapshot: AdjustmentSnapshot, recordId: string): OperationResult<Readonly<{
  expectedVersion: number;
  target: TransactionReference;
}>> {
  const reviewed = reviewState(snapshot);
  if (!reviewed.ok) return reviewed;
  const target = transactionReference(reviewed.value.replay, recordId);
  if (!target.ok) return failure(target.error);
  if (target.value.event.date < snapshot.baseline.date) return failure({ code: 'outside_baseline', field: 'date' });
  return { ok: true, value: { expectedVersion: snapshot.version, target: target.value } };
}

/** Review the active revision that may be replaced or cancelled. */
export function reviewAdjustmentRecord(snapshot: AdjustmentSnapshot, recordId: string): OperationResult<Readonly<{
  expectedVersion: number;
  target: AdjustmentReference;
}>> {
  const reviewed = reviewState(snapshot);
  if (!reviewed.ok) return reviewed;
  const target = adjustmentReference(reviewed.value.replay, recordId);
  if (!target.ok) return failure(target.error);
  if (target.value.effectiveOn < snapshot.baseline.date) return failure({ code: 'outside_baseline', field: 'effectiveOn' });
  return { ok: true, value: { expectedVersion: snapshot.version, target: target.value } };
}

/** Review a payment's original debit and the exact allocation revision currently in effect. */
export function reviewDebtPayment(snapshot: AdjustmentSnapshot, paymentId: string, debtId: string): OperationResult<Readonly<{
  expectedVersion: number;
  payment: PaymentReference;
}>> {
  const reviewed = reviewState(snapshot);
  if (!reviewed.ok) return reviewed;
  const payment = paymentReference(reviewed.value.replay, paymentId, debtId);
  if (!payment.ok) return failure(payment.error);
  if (payment.value.effectiveOn < snapshot.baseline.date) return failure({ code: 'outside_baseline', field: 'effectiveOn' });
  return { ok: true, value: { expectedVersion: snapshot.version, payment: payment.value } };
}

export type FinanceOperationResult =
  | Readonly<{ status: 'applied' | 'replayed'; snapshot: AdjustmentSnapshot; receipt: OperationAuditEntry }>
  | Readonly<{ status: 'already_matches'; snapshot: AdjustmentSnapshot }>;

function verifyEffect(
  before: ConfirmedLedger, after: ConfirmedLedger, receipt: OperationAuditEntry,
): OperationFailure | undefined {
  const { effects, references } = receipt;
  const cashChange = BigInt(effects.cashDelta);
  const beforeAccount = before.balances.accounts.find(row => row.accountId === references.accountId);
  const afterAccount = after.balances.accounts.find(row => row.accountId === references.accountId);
  const matches = beforeAccount !== undefined && afterAccount !== undefined &&
    BigInt(afterAccount.balance) - BigInt(beforeAccount.balance) === cashChange &&
    BigInt(after.balances.tracked) - BigInt(before.balances.tracked) === cashChange &&
    after.counts.transactions === before.counts.transactions &&
    after.counts.adjustments - before.counts.adjustments === effects.adjustmentCountDelta &&
    BigInt(after.flows.signedAdjustments) - BigInt(before.flows.signedAdjustments) === BigInt(effects.adjustmentFlowDelta);
  const allocation = effects.repaymentClassificationDelta;
  if (!matches || (allocation !== undefined && (
    BigInt(after.flows.principalRepayment) - BigInt(before.flows.principalRepayment) !== BigInt(allocation.principal) ||
    BigInt(after.flows.financingFees) - BigInt(before.flows.financingFees) !== BigInt(allocation.financingFees) ||
    BigInt(after.flows.unclassifiedOutflow) - BigInt(before.flows.unclassifiedOutflow) !== BigInt(allocation.unclassifiedOutflow)
  ))) return failure({ code: 'reconciliation_mismatch', field: 'operationEffects' });
}


function verifyTransactionEffect(before: ConfirmedLedger, after: ConfirmedLedger, payload: TransactionChange) {
  const old = payload.target.event.date <= after.asOf ? payload.target.event : undefined;
  const next = payload.kind === 'correct_transaction' && payload.replacement.date <= after.asOf
    ? payload.replacement : undefined;
  const expected = new Map<string, bigint>();
  for (const posting of old ? accountPostings(old) : []) expected.set(posting.accountId, -posting.delta);
  for (const { accountId, delta } of next ? accountPostings(next) : []) {
    expected.set(accountId, (expected.get(accountId) ?? 0n) + delta);
  }
  const oldFlows = old ? classifyFlows(old) : {};
  const nextFlows = next ? classifyFlows(next) : {};
  const oldBalances = new Map(before.balances.accounts.map(row => [row.accountId, row.balance]));
  const amountsMatch = after.balances.accounts.length === oldBalances.size && after.balances.accounts.every(row => {
    const previous = oldBalances.get(row.accountId);
    return previous !== undefined && BigInt(row.balance) - BigInt(previous) === (expected.get(row.accountId) ?? 0n);
  });
  const flowsMatch = flowFields.every(field =>
    BigInt(after.flows[field]) - BigInt(before.flows[field]) === (nextFlows[field] ?? 0n) - (oldFlows[field] ?? 0n));
  const countsMatch = after.counts.transactions - before.counts.transactions === Number(!!next) - Number(!!old) &&
    after.counts.adjustments === before.counts.adjustments;
  if (!amountsMatch || !flowsMatch || !countsMatch) {
    return failure({ code: 'reconciliation_mismatch', field: 'operationEffects', date: after.asOf });
  }
}

function verifyCandidate(
  snapshot: AdjustmentSnapshot, baseline: ConfirmedBaseline, state: Replayed, current: ConfirmedLedger,
  previousInput: LedgerInput, atDate: ConfirmedLedger, receipt: OperationAuditEntry,
): OperationResult<FinanceOperationResult> {
  const candidate = { ...snapshot, baseline, version: receipt.resultingVersion,
    audit: [...state.entries.values(), receipt] };
  // Candidate events include the audit overlay. The source array remains unchanged.
  const input = ledgerInput(candidate, state);
  const { payload } = receipt;
  const from = payload.kind === 'correct_transaction' && payload.replacement.date < receipt.effectiveOn
    ? payload.replacement.date : receipt.effectiveOn;
  const result = completeLedger(candidate, projectLedger({ ...input, validateFlowHistoryFrom: from }));
  if (!result.ok) return result;
  if (payload.kind === 'correct_transaction' || payload.kind === 'cancel_transaction') {
    const issue = verifyTransactionEffect(current, result.value, payload);
    if (issue) return issue;
    const touchedDates = new Set([receipt.effectiveOn]);
    if (payload.kind === 'correct_transaction') touchedDates.add(payload.replacement.date);
    touchedDates.delete(snapshot.today);
    for (const asOf of touchedDates) {
      const before = asOf === atDate.asOf ? { ok: true as const, value: atDate }
        : completeLedger(snapshot, projectLedger({ ...previousInput, asOf }));
      if (!before.ok) return before;
      const after = completeLedger(candidate, projectLedger({ ...input, asOf }));
      if (!after.ok) return after;
      const mismatch = verifyTransactionEffect(before.value, after.value, payload);
      if (mismatch) return mismatch;
    }
    return { ok: true, value: { status: 'applied', snapshot: candidate, receipt } };
  }
  const issue = verifyEffect(current, result.value, receipt);
  if (issue) return issue;
  if (receipt.effectiveOn !== snapshot.today) {
    const historical = completeLedger(candidate, projectLedger({ ...input, asOf: receipt.effectiveOn }));
    if (!historical.ok) return historical;
    const historicalIssue = verifyEffect(atDate, historical.value, receipt);
    if (historicalIssue) return historicalIssue;
  }
  return { ok: true, value: { status: 'applied', snapshot: candidate, receipt } };
}

/** Confirm a reviewed operation against one in-memory snapshot and return a checked candidate. */
export function applyFinanceOperation(snapshot: AdjustmentSnapshot, input: FinanceOperation): OperationResult<FinanceOperationResult> {
  const state = replayOperationAudit(snapshot);
  if (!state.ok) return failure(state.error);
  const existing = state.value.entries.get(input?.operationId);
  const canonical = canonicalOperation(input);
  if (existing) {
    if (!canonical.ok || !sameOperation(existing, canonical.value)) {
      return failure({ code: 'operation_conflict', field: 'operationId' });
    }
    return { ok: true, value: { status: 'replayed', snapshot, receipt: existing } };
  }
  if (state.value.baselineOperationIds.has(input?.operationId)) {
    return failure({ code: 'operation_conflict', field: 'operationId' });
  }
  if (!canonical.ok) return failure(canonical.error);
  const operation = canonical.value;
  if (operation.expectedVersion !== snapshot.version) return failure({ code: 'stale_version', field: 'expectedVersion' });

  const ledger = ledgerInput(snapshot, state.value);
  const current = completeLedger(snapshot, projectLedger(ledger));
  if (!current.ok) return current;
  const { payload } = operation;
  const effectiveOn = operationDate(payload);
  if ((payload.kind === 'correct_transaction' || payload.kind === 'cancel_transaction') &&
    state.value.replay.events.has(operation.operationId)) return failure({ code: 'operation_conflict', field: 'operationId' });
  if (payload.kind === 'correct_transaction') {
    const nextWindow = classifyDateCoverage(payload.replacement.date, snapshot.baseline.date, snapshot.today);
    if (!nextWindow.ok) return failure(nextWindow.error);
    if (nextWindow.value !== 'covered') return failure({ code: nextWindow.value, field: 'date' });
  }
  const window = classifyDateCoverage(effectiveOn, snapshot.baseline.date, snapshot.today);
  if (!window.ok) return failure(window.error);
  if (window.value !== 'covered') return failure({ code: window.value, field: 'effectiveOn' });
  const atDate = effectiveOn === snapshot.today ? current : completeLedger(snapshot, projectLedger({ ...ledger, asOf: effectiveOn }));
  if (!atDate.ok) return atDate;
  let baseline = snapshot.baseline;
  if (baseline.status !== 'confirmed') return failure({ code: 'missing', field: 'recorded' });

  if (payload.kind === 'revise_opening' || payload.kind === 'reconcile_balance') {
    const preview = previewWithLedger(snapshot, { accountId: payload.accountId, effectiveOn, observed: payload.observed,
      context: payload.kind === 'revise_opening' ? 'opening' : 'running' },
    { ok: true, value: ledger }, { atDate: atDate.value, latest: current.value });
    if (!('confirmation' in preview)) return failure(preview.issues[0], preview.issues);
    if (preview.recorded !== payload.recorded || preview.delta !== payload.delta) {
      return failure({ code: 'stale_preview', field: 'recorded', accountId: payload.accountId });
    }
    if (preview.status === 'already_matches') return { ok: true, value: { status: 'already_matches', snapshot } };
    if (payload.kind === 'revise_opening') {
      const revised = reviseOpeningBalance(snapshot.accounts, baseline, {
        ...operation, expectedVersion: baseline.version, accountId: payload.accountId, amount: payload.observed,
        today: snapshot.today, history: { coverage: 'complete', records: [...state.value.replay.events.values()] },
      });
      if (!revised.ok) return failure(revised.error);
      baseline = revised.value;
    } else if (baseline.firstCommittedHistory === null) {
      const locked = markCommittedHistory(baseline, { id: adjustmentEventId(operation.operationId), status: 'posted' });
      if (!locked.ok) return failure(locked.error);
      baseline = locked.value;
    }
  }

  const resultingVersion = snapshot.version + 1;
  if (!Number.isSafeInteger(resultingVersion)) return failure({ code: 'version_overflow', field: 'version' });
  const outcome = applyAuditPayload(state.value.replay, operation);
  if (!outcome.ok) return failure(outcome.error);
  return verifyCandidate(snapshot, baseline, state.value, current.value, ledger, atDate.value, {
    ...operation, ...outcome.value, effectiveOn, resultingVersion,
  });
}
