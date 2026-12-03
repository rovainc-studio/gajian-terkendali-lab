import { parseBusinessDate, resolveBusinessDate } from './business-date';
import { compareText, financeFailure, isOpaqueId } from './finance-validation';
import { adjustmentDelta, parseIdr, sumIdr } from './money';
import type { Account } from './account-registry';
import type { Baseline, HistorySnapshot } from './baseline';
import type { FinanceResult } from './finance-validation';
import { accountPostings, isOrdinaryTransaction, validateLedgerEvent } from './ledger-events';
import type { LedgerEvent, PostedTransaction } from './ledger-events';

export type AdjustmentEvent = Extract<LedgerEvent, { kind: 'adjustment' }>;
type ObservedPayment = Extract<LedgerEvent, { kind: 'observed_repayment' }>;
export type RepaymentSplit = Pick<NonNullable<ObservedPayment['allocation']>, 'principal' | 'interest' | 'admin' | 'penalty'>;

export type BalanceConfirmation = Readonly<{
  kind: 'revise_opening' | 'reconcile_balance';
  accountId: string;
  effectiveOn: string;
  recorded: string;
  observed: string;
  delta: string;
}>;

export type AdjustmentReference = Readonly<{
  recordId: string;
  originalId: string;
  accountId: string;
  effectiveOn: string;
  delta: string;
}>;

export type PaymentReference = Readonly<{
  paymentId: string;
  debtId: string;
  accountId: string;
  effectiveOn: string;
  observedDebit: string;
  previousAllocation: RepaymentSplit | null;
  replaces: string | null;
}>;

export type TransactionReference = Readonly<{ originalId: string; event: PostedTransaction }>;
export type TransactionChange =
  | Readonly<{ kind: 'cancel_transaction'; target: TransactionReference }>
  | Readonly<{ kind: 'correct_transaction'; target: TransactionReference; replacement: PostedTransaction }>;

export type OperationPayload =
  | TransactionChange
  | BalanceConfirmation
  | Readonly<{ kind: 'correct_adjustment'; target: AdjustmentReference; replacementDelta: string }>
  | Readonly<{ kind: 'cancel_adjustment'; target: AdjustmentReference }>
  | Readonly<{ kind: 'confirm_allocation'; payment: PaymentReference; allocation: RepaymentSplit }>;

export type FinanceOperation = Readonly<{
  operationId: string;
  actorId: string;
  recordedAt: string | number;
  expectedVersion: number;
  reason: string;
  payload: OperationPayload;
}>;

type CanonicalOperation = Omit<FinanceOperation, 'recordedAt'> & Readonly<{ recordedAt: string }>;

type AuditReferences = Readonly<{
  accountId: string;
  originalRecordId: string | null;
  previousRecordId: string | null;
  resultingRecordId: string | null;
  paymentId?: string;
  debtId?: string;
}>;

type AuditEffects = Readonly<{
  cashDelta: string;
  openingDelta: string;
  adjustmentFlowDelta: string;
  transactionCountDelta: 0 | -1;
  adjustmentCountDelta: -1 | 0 | 1;
  repaymentClassificationDelta?: Readonly<{
    principal: string; financingFees: string; unclassifiedOutflow: string;
  }>;
}>;

type OperationOutcome = Readonly<{ references: AuditReferences; effects: AuditEffects }>;

export type OperationAuditEntry = CanonicalOperation & OperationOutcome & Readonly<{
  effectiveOn: string;
  resultingVersion: number;
}>;

export type AdjustmentSnapshot = Readonly<{
  version: number;
  today: string;
  accounts: readonly Account[];
  baseline: Baseline;
  events: readonly LedgerEvent[];
  historyCoverage?: HistorySnapshot['coverage'];
  audit: readonly OperationAuditEntry[];
}>;

const splitFields = ['principal', 'interest', 'admin', 'penalty'] as const;
const validVersion = (version: unknown): version is number =>
  typeof version === 'number' && Number.isSafeInteger(version) && version >= 0;

export function operationDate(payload: OperationPayload): string {
  switch (payload.kind) {
    case 'correct_adjustment':
    case 'cancel_adjustment': return payload.target.effectiveOn;
    case 'cancel_transaction':
    case 'correct_transaction': return payload.target.event.date;
    case 'confirm_allocation': return payload.payment.effectiveOn;
    default: return payload.effectiveOn;
  }
}

function readSplit(split: RepaymentSplit, debit: string): FinanceResult<RepaymentSplit> {
  for (const field of splitFields) {
    const component = parseIdr(split?.[field], 'nonnegative');
    if (!component.ok) return financeFailure(component.error.code, 'allocation.' + field);
  }
  const total = sumIdr(splitFields.map(field => split[field]));
  if (!total.ok) return financeFailure(total.error.code, 'allocation');
  if (total.value !== debit) return financeFailure('allocation_mismatch', 'allocation');
  const { principal, interest, admin, penalty } = split;
  return { ok: true, value: { principal, interest, admin, penalty } };
}

export const transactionEventId = (operationId: string) => 'transaction.' + operationId;

type AuditPolicy = Readonly<{ allowDistinctTransferReceipt?: boolean; allowReviewedZeroReceipt?: boolean }>;

function readTransaction(event: PostedTransaction, policy: AuditPolicy): FinanceResult<PostedTransaction> {
  if (!event || !isOrdinaryTransaction(event) || event.status !== 'posted') return financeFailure('invalid_reference', 'transaction');
  if (!isOpaqueId(event.id) || !isOpaqueId(event.account)) return financeFailure('invalid_id', 'transaction');
  const date = parseBusinessDate(event.date);
  if (!date.ok) return financeFailure(date.error.code, 'date');
  const amount = parseIdr(event.kind === 'transfer' ? event.sent : event.amount, 'positive');
  if (!amount.ok) return financeFailure(amount.error.code, 'amount');
  const header = { id: event.id, date: date.value, status: 'posted', account: event.account } as const;
  if (event.kind === 'income') return { ok: true, value: { ...header, kind: event.kind, amount: amount.value } };
  const fee = event.fee === undefined ? undefined : parseIdr(event.fee, 'nonnegative');
  if (fee && !fee.ok) return financeFailure(fee.error.code, 'fee');
  const feeField = fee ? { fee: fee.value } : {};
  if (event.kind === 'expense') return { ok: true, value: { ...header, kind: event.kind, amount: amount.value, ...feeField } };
  if (!isOpaqueId(event.destination)) return financeFailure('invalid_id', 'destination');
  if (event.received === '0' && policy.allowReviewedZeroReceipt) {
    const debit = parseIdr(event.observedDebit, 'positive');
    if (!debit.ok || event.fee !== '0') return financeFailure('invalid_reference', 'transfer');
    return { ok: true, value: { ...header, kind: event.kind, destination: event.destination, sent: amount.value,
      received: '0', fee: '0', observedDebit: debit.value } };
  }
  if (event.observedDebit !== undefined) return financeFailure('invalid_reference', 'transfer');
  if (event.received !== undefined && event.received !== amount.value) {
    const receipt = parseIdr(event.received, 'positive');
    if (!policy.allowDistinctTransferReceipt || !receipt.ok || BigInt(receipt.value) > BigInt(amount.value)) {
      return financeFailure('invalid_reference', 'transfer');
    }
  }
  return { ok: true, value: { ...header, kind: event.kind, destination: event.destination, sent: amount.value,
    ...(event.received === undefined ? {} : { received: event.received }), ...feeField } };
}

function readPayload(payload: OperationPayload, policy: AuditPolicy): FinanceResult<OperationPayload> {
  switch (payload?.kind) {
    case 'revise_opening':
    case 'reconcile_balance': {
      const { kind, accountId, effectiveOn, recorded, observed, delta } = payload;
      if (!isOpaqueId(accountId)) return financeFailure('invalid_id', 'accountId');
      const computed = adjustmentDelta(recorded, observed);
      if (!computed.ok) return financeFailure(computed.error.code, computed.error.field, accountId);
      if (computed.value !== delta) return financeFailure('stale_preview', 'delta', accountId);
      return { ok: true, value: { kind, accountId, effectiveOn, recorded, observed, delta } };
    }
    case 'correct_adjustment':
    case 'cancel_adjustment': {
      const target = payload.target;
      if (!isOpaqueId(target?.recordId) || !isOpaqueId(target.originalId) || !isOpaqueId(target.accountId)) {
        return financeFailure('invalid_reference', 'target');
      }
      const { recordId, originalId, accountId, effectiveOn, delta } = target;
      const canonicalTarget = { recordId, originalId, accountId, effectiveOn, delta };
      const previous = parseIdr(delta);
      if (!previous.ok) return financeFailure(previous.error.code, 'target.delta');
      if (delta === '0') return financeFailure('invalid_sign', 'target.delta');
      if (payload.kind === 'cancel_adjustment') return { ok: true, value: { kind: payload.kind, target: canonicalTarget } };
      const replacement = parseIdr(payload.replacementDelta);
      if (!replacement.ok) return financeFailure(replacement.error.code, 'replacementDelta');
      if (replacement.value === '0') return financeFailure('invalid_sign', 'replacementDelta');
      if (replacement.value === delta) return financeFailure('duplicate_effect', 'replacementDelta');
      return { ok: true, value: {
        kind: payload.kind, target: canonicalTarget, replacementDelta: replacement.value,
      } };
    }
    case 'cancel_transaction':
    case 'correct_transaction': {
      if (!isOpaqueId(payload.target?.originalId)) return financeFailure('invalid_reference', 'target');
      const event = readTransaction(payload.target.event, policy);
      if (!event.ok) return event;
      const target = { originalId: payload.target.originalId, event: event.value };
      if (payload.kind === 'cancel_transaction') return { ok: true, value: { kind: payload.kind, target } };
      const next = readTransaction(payload.replacement, policy);
      if (!next.ok) return next;
      if (next.value.kind !== event.value.kind) return financeFailure('invalid_type', 'replacement.kind');
      return { ok: true, value: { kind: payload.kind, target, replacement: next.value } };
    }
    case 'confirm_allocation': {
      const payment = payload.payment;
      if (!isOpaqueId(payment?.paymentId) || !isOpaqueId(payment.debtId) || !isOpaqueId(payment.accountId) ||
        (payment.replaces !== null && !isOpaqueId(payment.replaces))) {
        return financeFailure('invalid_reference', 'payment');
      }
      const { paymentId, debtId, accountId, effectiveOn, observedDebit, replaces } = payment;
      const debit = parseIdr(observedDebit, 'positive');
      if (!debit.ok) return financeFailure(debit.error.code, 'observedDebit', accountId);
      const previous = payment.previousAllocation === null
        ? { ok: true as const, value: null } : readSplit(payment.previousAllocation, observedDebit);
      if (!previous.ok) return previous;
      const allocation = readSplit(payload.allocation, observedDebit);
      if (!allocation.ok) return allocation;
      if (sameFacts(previous.value, allocation.value)) return financeFailure('duplicate_effect', 'allocation');
      return { ok: true, value: {
        kind: payload.kind, payment: {
          paymentId, debtId, accountId, effectiveOn, observedDebit, replaces, previousAllocation: previous.value,
        },
        allocation: allocation.value,
      } };
    }
    default: return financeFailure('invalid_audit', 'kind');
  }
}

export function canonicalOperation(input: FinanceOperation, policy: AuditPolicy = {}): FinanceResult<CanonicalOperation> {
  if (!isOpaqueId(input?.operationId)) return financeFailure('invalid_id', 'operationId');
  const { operationId, expectedVersion } = input;
  if (!validVersion(expectedVersion)) return financeFailure('invalid_audit', 'expectedVersion');
  const actorId = typeof input.actorId === 'string' ? input.actorId.trim() : '';
  if (!actorId) return financeFailure('invalid_audit', 'actorId');
  const time = resolveBusinessDate(input.recordedAt, 'UTC');
  if (!time.ok) return financeFailure(time.error.code, 'recordedAt');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) return financeFailure('invalid_audit', 'reason');
  const payload = readPayload(input.payload, policy);
  if (!payload.ok) return payload;
  if (payload.value.kind === 'correct_transaction' &&
    payload.value.replacement.id !== transactionEventId(operationId)) return financeFailure('invalid_id', 'replacement.id');
  const day = parseBusinessDate(operationDate(payload.value));
  if (!day.ok) return financeFailure(day.error.code, 'effectiveOn');
  return { ok: true, value: { operationId, actorId, recordedAt: new Date(input.recordedAt).toISOString(),
    expectedVersion, reason, payload: payload.value } };
}

/** Compare against a known finite canonical object without depending on property insertion order. */
function sameFacts(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object' || Array.isArray(actual)) {
    return false;
  }
  return Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) =>
      Object.hasOwn(actual, key) && sameFacts((actual as Record<string, unknown>)[key], value));
}

export function sameOperation(entry: OperationAuditEntry, operation: CanonicalOperation): boolean {
  const { operationId, actorId, recordedAt, expectedVersion, reason, payload } = entry;
  return sameFacts({ operationId, actorId, recordedAt, expectedVersion, reason, payload }, operation);
}

type Replay = {
  events: Map<string, LedgerEvent>;
  adjustmentRoots: Map<string, string>;
  transactionRoots: Map<string, string>;
  allocationVersions: Map<string, string>;
};

function isEffective(event: LedgerEvent): boolean {
  return event.status === 'posted' || event.status === 'imported';
}

export function transactionReference(replay: Replay, recordId: string, policy: AuditPolicy = {}): FinanceResult<TransactionReference> {
  const event = replay.events.get(recordId);
  if (!event || !isOrdinaryTransaction(event)) return financeFailure('invalid_reference', 'target');
  if (event.status !== 'posted') return financeFailure('inactive_record', 'target');
  const canonical = readTransaction({ ...event, status: event.status }, policy);
  if (!canonical.ok) return canonical;
  return { ok: true, value: { originalId: replay.transactionRoots.get(recordId) ?? recordId, event: canonical.value } };
}

export function adjustmentReference(replay: Replay, recordId: string): FinanceResult<AdjustmentReference> {
  const event = replay.events.get(recordId);
  if (event?.kind !== 'adjustment') return financeFailure('invalid_reference', 'recordId');
  if (!isEffective(event)) return financeFailure('inactive_record', 'recordId');
  return { ok: true, value: {
    recordId, originalId: replay.adjustmentRoots.get(recordId) ?? recordId,
    accountId: event.account, effectiveOn: event.date, delta: event.delta,
  } };
}

export function paymentReference(replay: Replay, paymentId: string, debtId: string): FinanceResult<PaymentReference> {
  const event = replay.events.get(paymentId);
  if (event?.kind !== 'observed_repayment' || event.debtId !== debtId) {
    return financeFailure('invalid_reference', 'paymentId');
  }
  if (!isEffective(event)) return financeFailure('inactive_record', 'paymentId');
  const { account: accountId, date: effectiveOn, observedDebit, allocation } = event;
  const previousAllocation = allocation === undefined ? null : {
    principal: allocation.principal, interest: allocation.interest, admin: allocation.admin, penalty: allocation.penalty,
  };
  return { ok: true, value: {
    paymentId, debtId, accountId, effectiveOn, observedDebit, previousAllocation,
    replaces: replay.allocationVersions.get(paymentId) ?? null,
  } };
}

const zeroEffects = { cashDelta: '0', openingDelta: '0', adjustmentFlowDelta: '0',
  transactionCountDelta: 0, adjustmentCountDelta: 0 } as const;

export function adjustmentEventId(operationId: string): string {
  return 'adjustment.' + operationId;
}

function appendAdjustment(replay: Replay, event: AdjustmentEvent, root: string): FinanceResult<true> {
  if (replay.events.has(event.id)) return financeFailure('duplicate_id', 'recordId');
  replay.events.set(event.id, event);
  replay.adjustmentRoots.set(event.id, root);
  return { ok: true, value: true };
}

function classificationAmounts(split: RepaymentSplit | null, debit: string) {
  return split === null ? { principal: 0n, financingFees: 0n, unclassifiedOutflow: BigInt(debit) } : {
    principal: BigInt(split.principal),
    financingFees: BigInt(split.interest) + BigInt(split.admin) + BigInt(split.penalty),
    unclassifiedOutflow: 0n,
  };
}

/** Materialize one validated operation into an ephemeral projection view. Source events stay intact. */
export function applyAuditPayload(replay: Replay, operation: CanonicalOperation, policy: AuditPolicy = {}): FinanceResult<OperationOutcome> {
  const { operationId, payload } = operation;
  const id = adjustmentEventId(operationId);
  switch (payload.kind) {
    case 'correct_transaction':
    case 'cancel_transaction': {
      const current = transactionReference(replay, payload.target.event.id, policy);
      if (!current.ok) return current;
      if (!sameFacts(payload.target, current.value)) return financeFailure('stale_preview', 'target');
      const { event, originalId } = current.value;
      const replacement = payload.kind === 'correct_transaction' ? payload.replacement : undefined;
      if (replacement && replay.events.has(replacement.id)) return financeFailure('duplicate_id', 'replacement.id');
      const cash = (row: PostedTransaction) => accountPostings(row).reduce((total, posting) => total + posting.delta, 0n);
      replay.events.set(event.id, { ...event, status: 'cancelled' });
      if (replacement) {
        replay.events.set(replacement.id, replacement);
        replay.transactionRoots.set(replacement.id, originalId);
      }
      return { ok: true, value: {
        references: { accountId: event.account, originalRecordId: originalId, previousRecordId: event.id,
          resultingRecordId: replacement?.id ?? null },
        effects: { ...zeroEffects, cashDelta: ((replacement ? cash(replacement) : 0n) - cash(event)).toString(),
          transactionCountDelta: replacement ? 0 : -1 },
      } };
    }
    case 'revise_opening':
      return { ok: true, value: {
        references: { accountId: payload.accountId, originalRecordId: null, previousRecordId: null, resultingRecordId: operationId },
        effects: { ...zeroEffects, cashDelta: payload.delta, openingDelta: payload.delta },
      } };
    case 'reconcile_balance': {
      const event: AdjustmentEvent = {
        kind: 'adjustment', id, account: payload.accountId, date: payload.effectiveOn, delta: payload.delta, status: 'posted',
      };
      const added = appendAdjustment(replay, event, id);
      if (!added.ok) return added;
      return { ok: true, value: {
        references: { accountId: event.account, originalRecordId: id, previousRecordId: null, resultingRecordId: id },
        effects: { ...zeroEffects, cashDelta: event.delta, adjustmentFlowDelta: event.delta, adjustmentCountDelta: 1 },
      } };
    }
    case 'correct_adjustment':
    case 'cancel_adjustment': {
      const current = adjustmentReference(replay, payload.target.recordId);
      if (!current.ok) return current;
      if (!sameFacts(payload.target, current.value)) return financeFailure('stale_preview', 'target');
      const { recordId, originalId, accountId, effectiveOn, delta } = current.value;
      const correcting = payload.kind === 'correct_adjustment';
      const change = adjustmentDelta(delta, correcting ? payload.replacementDelta : '0');
      if (!change.ok) return financeFailure(change.error.code, 'adjustmentFlowDelta', accountId);
      if (correcting) {
        const added = appendAdjustment(replay, {
          kind: 'adjustment', id, account: accountId, date: effectiveOn, delta: payload.replacementDelta, status: 'posted',
        }, originalId);
        if (!added.ok) return added;
      }
      replay.events.set(recordId, { ...replay.events.get(recordId)!, status: 'cancelled' });
      return { ok: true, value: {
        references: { accountId, originalRecordId: originalId, previousRecordId: recordId, resultingRecordId: correcting ? id : null },
        effects: { ...zeroEffects, cashDelta: change.value, adjustmentFlowDelta: change.value,
          adjustmentCountDelta: correcting ? 0 : -1 },
      } };
    }
    case 'confirm_allocation': {
      const current = paymentReference(replay, payload.payment.paymentId, payload.payment.debtId);
      if (!current.ok) return current;
      if (!sameFacts(payload.payment, current.value)) return financeFailure('stale_preview', 'payment');
      const { paymentId, debtId, accountId, observedDebit, previousAllocation, replaces } = current.value;
      const before = classificationAmounts(previousAllocation, observedDebit);
      const after = classificationAmounts(payload.allocation, observedDebit);
      const event = replay.events.get(paymentId) as ObservedPayment;
      replay.events.set(paymentId, { ...event, allocation: { paymentId, debtId, ...payload.allocation } });
      replay.allocationVersions.set(paymentId, operationId);
      return { ok: true, value: {
        references: { accountId, originalRecordId: paymentId, previousRecordId: replaces,
          resultingRecordId: operationId, paymentId, debtId },
        effects: { ...zeroEffects, repaymentClassificationDelta: {
          principal: (after.principal - before.principal).toString(),
          financingFees: (after.financingFees - before.financingFees).toString(),
          unclassifiedOutflow: (after.unclassifiedOutflow - before.unclassifiedOutflow).toString(),
        } },
      } };
    }
  }
}

function validBaseAllocation(event: LedgerEvent): boolean {
  if (event.kind !== 'observed_repayment' || event.allocation === undefined) return true;
  const { allocation } = event;
  return allocation?.paymentId === event.id && allocation.debtId === event.debtId &&
    readSplit(allocation, event.observedDebit).ok;
}

/** Rebuild effective records from the source facts and audit entries, ordered by logical version. */
export function replayOperationAudit(snapshot: AdjustmentSnapshot): FinanceResult<Readonly<{
  replay: Replay;
  entries: ReadonlyMap<string, OperationAuditEntry>;
  baselineOperationIds: ReadonlySet<string>;
}>> {
  if (!validVersion(snapshot.version)) return financeFailure('invalid_audit', 'version');
  if (!Array.isArray(snapshot.audit) || !Array.isArray(snapshot.events)) return financeFailure('invalid_audit', 'audit');
  const replay: Replay = { events: new Map(), adjustmentRoots: new Map(), transactionRoots: new Map(), allocationVersions: new Map() };
  for (const event of snapshot.events) {
    if (!isOpaqueId(event?.id)) return financeFailure('invalid_id', 'events');
    if (replay.events.has(event.id)) return financeFailure('duplicate_id', 'events');
    // A newer classification must never conceal invalid allocation facts from the source.
    if (!validBaseAllocation(event)) return financeFailure('invalid_audit', 'sourceAllocation');
    replay.events.set(event.id, event);
  }

  const { baseline } = snapshot;
  const revisions = baseline?.status === 'confirmed' && Array.isArray(baseline.revisions) ? baseline.revisions : [];
  const byOperation = new Map(revisions.map(revision => [revision?.operationId, revision]));
  const confirmationId = baseline?.status === 'confirmed' ? baseline.confirmation?.operationId : undefined;
  const baselineOperationIds = new Set(byOperation.keys());
  if (confirmationId !== undefined) baselineOperationIds.add(confirmationId);
  const entries = new Map<string, OperationAuditEntry>();
  const ordered = [...snapshot.audit];
  if (ordered.some(entry => !entry || !validVersion(entry.resultingVersion) || !isOpaqueId(entry.operationId))) {
    return financeFailure('invalid_audit', 'audit');
  }
  ordered.sort((a, b) => a.resultingVersion - b.resultingVersion || compareText(a.operationId, b.operationId));

  let lastVersion = 0;
  let lastOpeningVersion = 0;
  let hasDatedHistory = false;
  const accounts = new Map(Array.isArray(snapshot.accounts)
    ? snapshot.accounts.filter(account => account?.id).map(account => [account.id, account]) : []);
  for (const entry of ordered) {
    const operation = canonicalOperation(entry);
    if (!operation.ok || !sameOperation(entry, operation.value) ||
      entry.effectiveOn !== operationDate(operation.value.payload) || entry.effectiveOn < baseline?.date ||
      entry.effectiveOn > snapshot.today || entry.resultingVersion !== entry.expectedVersion + 1 ||
      entry.resultingVersion <= lastVersion || entry.resultingVersion > snapshot.version ||
      entries.has(entry.operationId) || entry.operationId === confirmationId) {
      return financeFailure('invalid_audit', 'audit');
    }
    const payload = operation.value.payload;
    if ((payload.kind === 'revise_opening' || payload.kind === 'reconcile_balance') && payload.delta === '0') {
      return financeFailure('invalid_audit', 'delta');
    }
    if (payload.kind === 'cancel_transaction' || payload.kind === 'correct_transaction') {
      if (replay.events.has(entry.operationId) || validateLedgerEvent(payload.target.event, accounts, snapshot.today)) {
        return financeFailure('invalid_audit', 'transaction');
      }
      if (payload.kind === 'correct_transaction' && (payload.replacement.date < baseline.date ||
        validateLedgerEvent(payload.replacement, accounts, snapshot.today))) {
        return financeFailure('invalid_audit', 'replacement');
      }
    }
    const revision = byOperation.get(entry.operationId);
    if (payload.kind === 'revise_opening') {
      if (hasDatedHistory || !revision || entry.effectiveOn !== baseline.date || revision.version <= lastOpeningVersion ||
        revision.actorId !== entry.actorId || revision.recordedAt !== entry.recordedAt || revision.reason !== entry.reason ||
        revision.accountId !== payload.accountId || revision.before !== payload.recorded ||
        revision.after !== payload.observed || revision.delta !== payload.delta) {
        return financeFailure('invalid_audit', 'openingRevision');
      }
      lastOpeningVersion = revision.version;
    } else {
      if (revision !== undefined) return financeFailure('invalid_audit', 'operationId');
      hasDatedHistory = true;
    }
    const outcome = applyAuditPayload(replay, operation.value);
    if (!outcome.ok || !sameFacts(entry.references, outcome.value.references) ||
      !sameFacts(entry.effects, outcome.value.effects)) {
      return financeFailure('invalid_audit', 'auditOutcome');
    }
    entries.set(entry.operationId, entry);
    lastVersion = entry.resultingVersion;
  }
  return { ok: true, value: { replay, entries, baselineOperationIds } };
}
