import { statusAt } from './account-registry';
import { parseBusinessDate } from './business-date';
import { isOpaqueId } from './finance-validation';
import { parseIdr } from './money';
import type { Account } from './account-registry';
import type { DateErrorCode } from './business-date';
import type { IdrKind, MoneyErrorCode } from './money';

type EventHeader = Readonly<{
  id: string;
  date: string;
  status: 'posted' | 'imported' | 'cancelled' | 'quarantined';
}>;
type FromAccount = Readonly<{ account: string }>;
type BetweenAccounts = FromAccount & Readonly<{ destination: string }>;
type DebtReference = Readonly<{ debtId: string }>;
type RepaymentSplit = Readonly<{ principal: string; interest: string; admin: string; penalty: string }>;
type ConfirmedAllocation = RepaymentSplit & DebtReference & Readonly<{ paymentId: string }>;

export type LedgerEvent = EventHeader & (
  | (FromAccount & Readonly<{ kind: 'income' | 'fee'; amount: string }>)
  | (FromAccount & Readonly<{ kind: 'expense'; amount: string; fee?: string }>)
  | (BetweenAccounts & Readonly<{
    kind: 'transfer'; sent: string; received?: string; fee?: string; observedDebit?: string;
  }>)
  | (BetweenAccounts & Readonly<{
    kind: 'combined_transfer'; storedPrincipal: string; storedCombinedFee: string;
  }>)
  | (FromAccount & DebtReference & Readonly<{
    kind: 'disbursement'; gross: string; observedNet: string; withheldFee: string;
  }>)
  | (FromAccount & DebtReference & Readonly<{ kind: 'financing_fee'; amount: string }>)
  | (FromAccount & DebtReference & RepaymentSplit & Readonly<{ kind: 'repayment'; observedDebit?: string }>)
  | (FromAccount & DebtReference & Readonly<{
    kind: 'observed_repayment'; observedDebit: string; allocation?: ConfirmedAllocation;
  }>)
  | (FromAccount & Readonly<{ kind: 'adjustment'; delta: string }>)
  | (DebtReference & Readonly<{ kind: 'debt_registration'; obligation: string }>)
  | Readonly<{ kind: 'allocation'; amount: string }>
);

export type OrdinaryTransaction = Extract<LedgerEvent, { kind: 'expense' | 'transfer' }> |
  (Extract<LedgerEvent, { kind: 'income' | 'fee' }> & { kind: 'income' });
export type PostedTransaction = OrdinaryTransaction & { status: 'posted' };

export function isOrdinaryTransaction(event: LedgerEvent): event is OrdinaryTransaction {
  return event.kind === 'income' || event.kind === 'expense' || event.kind === 'transfer';
}

export type EventIssueCode = DateErrorCode | MoneyErrorCode | 'invalid_id' | 'duplicate_id' |
  'invalid_status' | 'invalid_kind' | 'unknown_account' | 'account_not_open' | 'account_archived' |
  'same_account' | 'received_exceeds_sent' | 'cash_fact_conflict' | 'invalid_allocation_reference' |
  'future' | 'zero_adjustment';
export type EventIssue = Readonly<{
  code: EventIssueCode; field: string; eventId?: string; accountId?: string; date?: string;
}>;

type AmountField = readonly [field: string, value: unknown, kind: IdrKind, optional?: boolean];

function amountIssue(fields: readonly AmountField[]): Pick<EventIssue, 'code' | 'field'> | undefined {
  for (const [field, value, kind, optional] of fields) {
    if (optional && value === undefined) continue;
    const result = parseIdr(value, kind);
    if (!result.ok) return { code: result.error.code, field };
  }
}


function financingCosts(split: RepaymentSplit): bigint {
  return BigInt(split.interest) + BigInt(split.admin) + BigInt(split.penalty);
}

function splitFields(split: RepaymentSplit, prefix = ''): AmountField[] {
  return [
    [prefix + 'principal', split.principal, 'nonnegative'],
    [prefix + 'interest', split.interest, 'nonnegative'],
    [prefix + 'admin', split.admin, 'nonnegative'],
    [prefix + 'penalty', split.penalty, 'nonnegative'],
  ];
}

function validateAmounts(event: LedgerEvent): Pick<EventIssue, 'code' | 'field'> | undefined {
  switch (event.kind) {
    case 'income':
    case 'fee':
    case 'financing_fee':
    case 'allocation':
      return amountIssue([['amount', event.amount, 'positive']]);
    case 'expense':
      return amountIssue([
        ['amount', event.amount, 'positive'],
        ['fee', event.fee, 'nonnegative', true],
      ]);
    case 'debt_registration':
      return amountIssue([['obligation', event.obligation, 'positive']]);
    case 'transfer': {
      const issue = amountIssue([
        ['sent', event.sent, 'positive'],
        ['received', event.received, 'nonnegative', true],
        ['fee', event.fee, 'nonnegative', true],
        ['observedDebit', event.observedDebit, 'nonnegative', true],
      ]);
      if (issue) return issue;
      if (event.received !== undefined && BigInt(event.received) > BigInt(event.sent)) {
        return { code: 'received_exceeds_sent', field: 'received' };
      }
      if (event.received !== '0' && event.observedDebit !== undefined &&
        BigInt(event.observedDebit) !== BigInt(event.sent) + BigInt(event.fee ?? '0')) {
        return { code: 'cash_fact_conflict', field: 'observedDebit' };
      }
      break;
    }
    case 'combined_transfer':
      return amountIssue([
        ['storedPrincipal', event.storedPrincipal, 'positive'],
        ['storedCombinedFee', event.storedCombinedFee, 'nonnegative'],
      ]);
    case 'disbursement': {
      const issue = amountIssue([
        ['gross', event.gross, 'positive'],
        ['observedNet', event.observedNet, 'nonnegative'],
        ['withheldFee', event.withheldFee, 'nonnegative'],
      ]);
      if (issue) return issue;
      if (BigInt(event.observedNet) + BigInt(event.withheldFee) !== BigInt(event.gross)) {
        return { code: 'cash_fact_conflict', field: 'observedNet' };
      }
      break;
    }
    case 'repayment': {
      const issue = amountIssue([
        ...splitFields(event),
        ['observedDebit', event.observedDebit, 'positive', true],
      ]);
      if (issue) return issue;
      const debit = BigInt(event.principal) + financingCosts(event);
      if (debit === 0n) return { code: 'invalid_sign', field: 'debit' };
      if (event.observedDebit !== undefined && BigInt(event.observedDebit) !== debit) {
        return { code: 'cash_fact_conflict', field: 'observedDebit' };
      }
      break;
    }
    case 'observed_repayment': {
      const issue = amountIssue([['observedDebit', event.observedDebit, 'positive']]);
      if (issue || event.allocation === undefined) return issue;
      const allocation = event.allocation;
      if (allocation?.paymentId !== event.id || allocation.debtId !== event.debtId) {
        return { code: 'invalid_allocation_reference', field: 'allocation' };
      }
      const splitIssue = amountIssue(splitFields(allocation, 'allocation.'));
      if (splitIssue) return splitIssue;
      if (BigInt(allocation.principal) + financingCosts(allocation) !== BigInt(event.observedDebit)) {
        return { code: 'cash_fact_conflict', field: 'allocation' };
      }
      break;
    }
    case 'adjustment':
      return amountIssue([['delta', event.delta, 'signed']]) ??
        (event.delta === '0' ? { code: 'zero_adjustment', field: 'delta' } : undefined);
    default:
      return { code: 'invalid_kind', field: 'kind' };
  }
}

export function validateLedgerEvent(
  event: LedgerEvent, accounts: ReadonlyMap<string, Account>, today: string,
): EventIssue | undefined {
  if (!isOpaqueId(event?.id)) return { code: 'invalid_id', field: 'id' };
  const eventId = event.id;
  const date = parseBusinessDate(event.date);
  if (!date.ok) return { code: date.error.code, field: 'date', eventId };
  const metadata = { eventId, date: date.value };
  const booked = event.status === 'posted' || event.status === 'imported';
  if (!booked && event.status !== 'cancelled' && event.status !== 'quarantined') {
    return { code: 'invalid_status', field: 'status', ...metadata };
  }
  const issue = validateAmounts(event);
  if (issue) return { ...issue, ...metadata };
  if (event.kind === 'disbursement' || event.kind === 'repayment' || event.kind === 'observed_repayment' ||
    event.kind === 'debt_registration' || event.kind === 'financing_fee') {
    if (!isOpaqueId(event.debtId)) return { code: 'invalid_id', field: 'debtId', ...metadata };
  }

  if (event.kind !== 'allocation' && event.kind !== 'debt_registration') {
    const references = [['account', event.account]];
    if (event.kind === 'transfer' || event.kind === 'combined_transfer') {
      if (event.account === event.destination) return { code: 'same_account', field: 'destination', ...metadata };
      references.push(['destination', event.destination]);
    }
    for (const [field, id] of references) {
      const account = accounts.get(id);
      if (!account) {
        return { code: 'unknown_account', field, ...metadata, ...(isOpaqueId(id) ? { accountId: id } : {}) };
      }
      if (booked) {
        const status = statusAt(account, event.date);
        if (status === 'not_open' || status === 'archived') {
          const code = status === 'not_open' ? 'account_not_open' : 'account_archived';
          return { code, field, accountId: id, ...metadata };
        }
      }
    }
  }
  if (booked && event.date > today) return { code: 'future', field: 'date', ...metadata };

  for (const { accountId, delta } of accountPostings(event)) {
    if (!parseIdr(delta.toString()).ok) return { code: 'overflow', field: 'posting', accountId, ...metadata };
  }
}

export type AccountPosting = Readonly<{ accountId: string; delta: bigint }>;

export function accountPostings(event: LedgerEvent): readonly AccountPosting[] {
  switch (event.kind) {
    case 'income':
      return [{ accountId: event.account, delta: BigInt(event.amount) }];
    case 'expense':
      return [{ accountId: event.account, delta: -BigInt(event.amount) - BigInt(event.fee ?? '0') }];
    case 'fee':
    case 'financing_fee':
      return [{ accountId: event.account, delta: -BigInt(event.amount) }];
    case 'transfer':
      if (event.received === '0') {
        return event.observedDebit === undefined || event.observedDebit === '0'
          ? [] : [{ accountId: event.account, delta: -BigInt(event.observedDebit) }];
      }
      return [
        { accountId: event.account, delta: -BigInt(event.sent) - BigInt(event.fee ?? '0') },
        { accountId: event.destination, delta: BigInt(event.received ?? event.sent) },
      ];
    case 'combined_transfer':
      return [
        { accountId: event.account, delta: -BigInt(event.storedPrincipal) - BigInt(event.storedCombinedFee) },
        { accountId: event.destination, delta: BigInt(event.storedPrincipal) },
      ];
    case 'disbursement':
      return [{ accountId: event.account, delta: BigInt(event.observedNet) }];
    case 'repayment':
      return [{
        accountId: event.account,
        delta: event.observedDebit === undefined
          ? -BigInt(event.principal) - financingCosts(event) : -BigInt(event.observedDebit),
      }];
    case 'observed_repayment':
      return [{ accountId: event.account, delta: -BigInt(event.observedDebit) }];
    case 'adjustment':
      return [{ accountId: event.account, delta: BigInt(event.delta) }];
    case 'allocation':
    case 'debt_registration':
      return [];
  }
}

export const flowFields = [
  'externalIncome', 'ordinaryExpenses', 'transactionFees', 'combinedTransferFees', 'financingFees',
  'loanDisbursement', 'principalRepayment', 'unclassifiedOutflow', 'signedAdjustments',
] as const;
export type FlowField = typeof flowFields[number];
export type BaseFlows<T> = Record<FlowField, T>;

/** The cash bridge classifies source facts directly, without reading any account postings. */
export function classifyFlows(event: LedgerEvent): Partial<BaseFlows<bigint>> {
  switch (event.kind) {
    case 'income':
      return { externalIncome: BigInt(event.amount) };
    case 'expense':
      return { ordinaryExpenses: BigInt(event.amount), transactionFees: BigInt(event.fee ?? '0') };
    case 'fee':
      return { transactionFees: BigInt(event.amount) };
    case 'transfer':
      return event.received === '0'
        ? { unclassifiedOutflow: BigInt(event.observedDebit ?? '0') }
        : { transactionFees: BigInt(event.sent) - BigInt(event.received ?? event.sent) + BigInt(event.fee ?? '0') };
    case 'combined_transfer':
      return { transactionFees: BigInt(event.storedCombinedFee), combinedTransferFees: BigInt(event.storedCombinedFee) };
    case 'disbursement':
      return { loanDisbursement: BigInt(event.gross), financingFees: BigInt(event.withheldFee) };
    case 'financing_fee':
      return { financingFees: BigInt(event.amount) };
    case 'repayment':
      return { principalRepayment: BigInt(event.principal), financingFees: financingCosts(event) };
    case 'observed_repayment':
      return event.allocation === undefined
        ? { unclassifiedOutflow: BigInt(event.observedDebit) }
        : { principalRepayment: BigInt(event.allocation.principal), financingFees: financingCosts(event.allocation) };
    case 'adjustment':
      return { signedAdjustments: BigInt(event.delta) };
    case 'allocation':
    case 'debt_registration':
      return {};
  }
}
