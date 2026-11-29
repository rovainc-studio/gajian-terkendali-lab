import type { ValidationFailure, ValidationResult } from './result';

const MAX_IDR = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_IDR_DIGITS = MAX_IDR.toString().length;

export type IdrKind = 'signed' | 'positive' | 'nonnegative';
export type MoneyErrorCode =
  | 'missing'
  | 'invalid_format'
  | 'invalid_sign'
  | 'overflow'
  | 'invalid_rational'
  | 'division_by_zero';

export type MoneyField =
  | 'amount' | 'terms' | 'total' | 'balance' | 'principal' | 'fee' | 'debit' | 'credit'
  | 'recorded' | 'observed' | 'delta' | 'numerator' | 'denominator' | 'rounded';

export type MoneyResult<T> = ValidationResult<T, MoneyErrorCode, MoneyField>;
type AmountErrorCode = 'missing' | 'invalid_format' | 'invalid_sign' | 'overflow';

function checkRange(amount: bigint, field: MoneyField): ValidationResult<bigint, 'overflow', MoneyField> {
  if (amount < -MAX_IDR || amount > MAX_IDR) return { ok: false, error: { code: 'overflow', field } };
  return { ok: true, value: amount };
}

function readIdr(
  input: unknown, kind: IdrKind, field: MoneyField,
): ValidationResult<bigint, AmountErrorCode, MoneyField> {
  if (input === '' || input === null || input === undefined) {
    return { ok: false, error: { code: 'missing', field } };
  }
  if (typeof input !== 'string' || /^(?:0|-?[1-9][0-9]*)$/.exec(input)?.[0] !== input) {
    return { ok: false, error: { code: 'invalid_format', field } };
  }
  const digits = input.startsWith('-') ? input.length - 1 : input.length;
  if (digits > MAX_IDR_DIGITS) return { ok: false, error: { code: 'overflow', field } };

  const bounded = checkRange(BigInt(input), field);
  if (!bounded.ok) return bounded;
  const amount = bounded.value;
  if ((kind === 'positive' && amount <= 0n) || (kind === 'nonnegative' && amount < 0n)) {
    return { ok: false, error: { code: 'invalid_sign', field } };
  }
  return bounded;
}

function formatIdr(result: MoneyResult<bigint>): MoneyResult<string> {
  return result.ok ? { ok: true, value: result.value.toString() } : result;
}

/** Parse canonical whole IDR. Empty input and an explicitly entered zero have different outcomes. */
export function parseIdr(input: unknown, kind: IdrKind = 'signed'): MoneyResult<string> {
  return formatIdr(readIdr(input, kind, 'amount'));
}

const termErrorPriority: Record<AmountErrorCode, number> = {
  invalid_format: 0,
  invalid_sign: 1,
  overflow: 2,
  missing: 3,
};

/** Sum signed IDR exactly with one range check on the final total. An empty sum is zero. */
export function sumIdr(terms: readonly unknown[]): MoneyResult<string> {
  let total = 0n;
  let error: ValidationFailure<AmountErrorCode, MoneyField> | undefined;
  for (const term of terms) {
    const amount = readIdr(term, 'signed', 'terms');
    if (amount.ok) {
      total += amount.value;
    } else if (!error || termErrorPriority[amount.error.code] < termErrorPriority[error.error.code]) {
      error = amount;
    }
  }
  return error ?? formatIdr(checkRange(total, 'total'));
}

function readDebit(principal: unknown, fee: unknown): MoneyResult<bigint> {
  const amount = readIdr(principal, 'positive', 'principal');
  if (!amount.ok) return amount;
  const cost = readIdr(fee, 'nonnegative', 'fee');
  if (!cost.ok) return cost;
  return checkRange(amount.value + cost.value, 'debit');
}

/** Validate principal and fee and return the bounded atomic debit before applying it to a balance. */
export function calculateDebit(principal: unknown, fee: unknown): MoneyResult<string> {
  return formatIdr(readDebit(principal, fee));
}

/** Subtract one validated debit. A failure returns no debit or balance. */
export function applyDebit(
  opening: unknown, principal: unknown, fee: unknown,
): MoneyResult<Readonly<{ debit: string; balance: string }>> {
  const balance = readIdr(opening, 'signed', 'balance');
  if (!balance.ok) return balance;
  const debit = readDebit(principal, fee);
  if (!debit.ok) return debit;
  const closing = formatIdr(checkRange(balance.value - debit.value, 'balance'));
  if (!closing.ok) return closing;
  return { ok: true, value: { debit: debit.value.toString(), balance: closing.value } };
}

/** Add one explicit, nonnegative credit. A failure returns no credit or balance. */
export function applyCredit(
  opening: unknown, credit: unknown,
): MoneyResult<Readonly<{ credit: string; balance: string }>> {
  const balance = readIdr(opening, 'signed', 'balance');
  if (!balance.ok) return balance;
  const amount = readIdr(credit, 'nonnegative', 'credit');
  if (!amount.ok) return amount;
  const closing = formatIdr(checkRange(balance.value + amount.value, 'balance'));
  if (!closing.ok) return closing;
  return { ok: true, value: { credit: amount.value.toString(), balance: closing.value } };
}

/** Return the exact signed change from a recorded balance to an observed balance. */
export function adjustmentDelta(recorded: unknown, observed: unknown): MoneyResult<string> {
  const before = readIdr(recorded, 'signed', 'recorded');
  if (!before.ok) return before;
  const after = readIdr(observed, 'signed', 'observed');
  if (!after.ok) return after;
  return formatIdr(checkRange(after.value - before.value, 'delta'));
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/** Round an exact derived rational to whole IDR, with midpoints away from zero. */
export function roundIdr(numerator: bigint, denominator: bigint): MoneyResult<string> {
  if (typeof numerator !== 'bigint') return { ok: false, error: { code: 'invalid_rational', field: 'numerator' } };
  if (typeof denominator !== 'bigint') return { ok: false, error: { code: 'invalid_rational', field: 'denominator' } };
  if (denominator === 0n) return { ok: false, error: { code: 'division_by_zero', field: 'denominator' } };

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const direction = (numerator < 0n) === (denominator < 0n) ? 1n : -1n;
  const rounded = absolute(remainder) * 2n >= absolute(denominator) ? quotient + direction : quotient;
  return formatIdr(checkRange(rounded, 'rounded'));
}
