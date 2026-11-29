import type { ValidationResult } from './result';

export const DEFAULT_BUSINESS_TIME_ZONE = 'Asia/Jakarta';

const MIN_YEAR = 1900;
const MAX_YEAR = 9999;

export type DateErrorCode =
  | 'invalid_date'
  | 'date_out_of_range'
  | 'invalid_time_zone'
  | 'invalid_instant'
  | 'invalid_day_offset'
  | 'invalid_date_range';

export type DateField = 'date' | 'timeZone' | 'instant' | 'days' | 'baseline' | 'today';
export type DateCoverage = 'outside_baseline' | 'covered' | 'future';

export type DateResult<T> = ValidationResult<T, DateErrorCode, DateField>;

function checkCalendarDate(input: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || input.length !== 10) return undefined;

  const year = Number(input.slice(0, 4));
  const month = Number(input.slice(5, 7));
  const day = Number(input.slice(8, 10));
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return year;
}

function withinBusinessYears(year: number): boolean {
  return year >= MIN_YEAR && year <= MAX_YEAR;
}

function readBusinessDate(input: unknown, field: DateField): DateResult<string> {
  if (typeof input !== 'string') return { ok: false, error: { code: 'invalid_date', field } };
  const year = checkCalendarDate(input);
  if (year === undefined) return { ok: false, error: { code: 'invalid_date', field } };
  if (!withinBusinessYears(year)) return { ok: false, error: { code: 'date_out_of_range', field } };
  return { ok: true, value: input };
}

/** Validate the canonical Gregorian date and the supported business year range. */
export function parseBusinessDate(input: unknown): DateResult<string> {
  return readBusinessDate(input, 'date');
}

function businessDateFormatter(timeZone: unknown): DateResult<Intl.DateTimeFormat> {
  if (typeof timeZone === 'string' && /^[A-Za-z]/.test(timeZone)) {
    try {
      return { ok: true, value: new Intl.DateTimeFormat('en-US', {
        timeZone, calendar: 'gregory', numberingSystem: 'latn',
        era: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
      }) };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return { ok: false, error: { code: 'invalid_time_zone', field: 'timeZone' } };
}

/** Validate a named IANA timezone using the runtime's timezone database. */
export function validateBusinessTimeZone(timeZone: unknown): DateResult<string> {
  const formatter = businessDateFormatter(timeZone);
  if (!formatter.ok) return formatter;
  return { ok: true, value: formatter.value.resolvedOptions().timeZone };
}

function readInstant(input: unknown): DateResult<number> {
  if (typeof input === 'number' && Number.isSafeInteger(input) && !Number.isNaN(new Date(input).getTime())) {
    return { ok: true, value: input };
  }
  if (typeof input === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,3}))?Z$/.exec(input);
    if (match?.[0] === input && checkCalendarDate(input.slice(0, 10)) !== undefined) {
      const [, seconds, fraction = ''] = match;
      return { ok: true, value: Date.parse(`${seconds}.${fraction.padEnd(3, '0')}Z`) };
    }
  }
  return { ok: false, error: { code: 'invalid_instant', field: 'instant' } };
}

/** Convert an injected UTC instant (ISO UTC text or epoch milliseconds) to a business date. */
export function resolveBusinessDate(
  instant: unknown, timeZone: unknown = DEFAULT_BUSINESS_TIME_ZONE,
): DateResult<string> {
  const time = readInstant(instant);
  if (!time.ok) return time;
  const formatter = businessDateFormatter(timeZone);
  if (!formatter.ok) return formatter;

  const parts = formatter.value.formatToParts(time.value);
  const era = parts.find(part => part.type === 'era')?.value;
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  if (era !== 'AD' || !withinBusinessYears(Number(year))) {
    return { ok: false, error: { code: 'date_out_of_range', field: 'date' } };
  }
  return parseBusinessDate(`${year}-${month}-${day}`);
}

/** Shift by whole calendar days using UTC calendar fields, independent of zone offsets. */
export function addCalendarDays(input: unknown, days: number): DateResult<string> {
  const date = parseBusinessDate(input);
  if (!date.ok) return date;
  if (!Number.isSafeInteger(days)) return { ok: false, error: { code: 'invalid_day_offset', field: 'days' } };

  const shifted = new Date(`${date.value}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  if (!withinBusinessYears(shifted.getUTCFullYear())) {
    return { ok: false, error: { code: 'date_out_of_range', field: 'date' } };
  }
  return { ok: true, value: shifted.toISOString().slice(0, 10) };
}

/** Classify a date against a validated, inclusive baseline-to-today window. */
export function classifyDateCoverage(
  input: unknown, baseline: unknown, today: unknown,
): DateResult<DateCoverage> {
  const date = readBusinessDate(input, 'date');
  if (!date.ok) return date;
  const start = readBusinessDate(baseline, 'baseline');
  if (!start.ok) return start;
  const end = readBusinessDate(today, 'today');
  if (!end.ok) return end;
  if (start.value > end.value) return { ok: false, error: { code: 'invalid_date_range', field: 'baseline' } };
  if (date.value < start.value) return { ok: true, value: 'outside_baseline' };
  if (date.value > end.value) return { ok: true, value: 'future' };
  return { ok: true, value: 'covered' };
}
