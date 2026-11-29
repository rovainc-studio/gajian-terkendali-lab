import { describe, expect, test } from 'vitest';
import fixture from '../../docs/audit/fixtures/m3_1.json';
import {
  addCalendarDays, classifyDateCoverage, DEFAULT_BUSINESS_TIME_ZONE, parseBusinessDate, resolveBusinessDate,
  validateBusinessTimeZone,
} from '../../engineering/m3_1-native/business-date';
import type { DateErrorCode, DateField } from '../../engineering/m3_1-native/business-date';

const ok = <T>(value: T) => ({ ok: true, value });
const failure = (code: DateErrorCode, field: DateField) => ({ ok: false, error: { code, field } });

describe('T31-06 · oracle tanggal sintetis', () => {
  test.each(fixture.dates)('$id · $operation', ({ operation, instant, zone, input, expected }) => {
    if (operation === 'validate') {
      expect(parseBusinessDate(input)).toEqual(expected === 'valid' ? ok(input) : failure('invalid_date', 'date'));
    } else if (operation === 'resolve') {
      expect(resolveBusinessDate(instant, zone)).toEqual(
        expected === 'invalid' ? failure('invalid_time_zone', 'timeZone') : ok(expected),
      );
    } else {
      throw new Error(`Operasi fixture tidak dikenal: ${operation}`);
    }
  });
});

describe('T31-06 · kalender dan batas tahun', () => {
  test.each(['1900-01-01', '2000-02-29', '9999-12-31'])('tanggal %s valid', input => {
    expect(parseBusinessDate(input)).toEqual(ok(input));
  });

  test.each(['1900-02-29', '2100-02-29', '2024-00-01', '2024-13-01', '2024-01-00', '2024-01-01\n', '10000-01-01', ''])(
    'tanggal %j invalid', input => expect(parseBusinessDate(input)).toEqual(failure('invalid_date', 'date')),
  );

  test('tanggal kanonis sebelum 1900 di luar rentang', () => {
    expect(parseBusinessDate('1899-12-31')).toEqual(failure('date_out_of_range', 'date'));
  });

  test.each([
    { input: '2024-02-28', days: 1, expected: ok('2024-02-29') },
    { input: '2024-02-28', days: 2, expected: ok('2024-03-01') },
    { input: '2024-03-01', days: -1, expected: ok('2024-02-29') },
    { input: '2025-01-01', days: -1, expected: ok('2024-12-31') },
    { input: '2024-04-30', days: 1, expected: ok('2024-05-01') },
    { input: '2024-03-10', days: 1, expected: ok('2024-03-11') },
    { input: '2024-11-03', days: 1, expected: ok('2024-11-04') },
    { input: '1900-01-01', days: -1, expected: failure('date_out_of_range', 'date') },
    { input: '9999-12-31', days: 1, expected: failure('date_out_of_range', 'date') },
    { input: '2024-01-01', days: Number.MAX_SAFE_INTEGER, expected: failure('date_out_of_range', 'date') },
    { input: '2024-01-01', days: 1.1, expected: failure('invalid_day_offset', 'days') },
  ])('tanggal $input digeser $days hari', ({ input, days, expected }) => {
    expect(addCalendarDays(input, days)).toEqual(expected);
  });
});

describe('T31-06 · instan UTC dan zona bisnis', () => {
  test('konfigurasi awal Jakarta dan instan yang sama menghasilkan tanggal sesuai zona', () => {
    expect(DEFAULT_BUSINESS_TIME_ZONE).toBe('Asia/Jakarta');
    const instant = '2024-12-31T17:00:00Z';
    const effectiveDate = resolveBusinessDate(instant);
    expect(effectiveDate).toEqual(ok('2025-01-01'));
    expect(resolveBusinessDate(instant, 'America/Los_Angeles')).toEqual(ok('2024-12-31'));
    expect(resolveBusinessDate(Date.parse(instant))).toEqual(effectiveDate);
    expect(parseBusinessDate(effectiveDate.ok ? effectiveDate.value : undefined)).toEqual(ok('2025-01-01'));
  });

  test.each([
    { instant: '2024-03-11T03:59:59.9Z', expected: '2024-03-10' },
    { instant: '2024-03-11T03:59:59.999Z', expected: '2024-03-10' },
    { instant: '2024-03-11T04:00:00.000Z', expected: '2024-03-11' },
    { instant: '2024-11-04T04:59:59.999Z', expected: '2024-11-03' },
    { instant: '2024-11-04T05:00:00.000Z', expected: '2024-11-04' },
  ])('batas hari New York $instant', ({ instant, expected }) => {
    expect(resolveBusinessDate(instant, 'America/New_York')).toEqual(ok(expected));
  });

  test.each(['Asia/Jakarta', 'America/Los_Angeles', 'UTC', 'Etc/GMT+7'])('zona IANA %s valid', zone => {
    expect(validateBusinessTimeZone(zone)).toEqual(ok(zone));
  });

  test.each([undefined, null, '', '+07:00', 'Asia/Jakarta ', 'Not/A_Zone'])('zona %j invalid', zone => {
    expect(validateBusinessTimeZone(zone)).toEqual(failure('invalid_time_zone', 'timeZone'));
  });

  test.each([
    undefined, '2024-02-29', '2024-03-01T00:00:00', '2024-02-30T00:00:00Z',
    '2024-03-01T24:00:00Z', '2024-03-01T00:00:60Z', '2024-03-01T00:00:00Z\n',
    Number.NaN, 0.5, 8_640_000_000_000_001,
  ])('instan %j invalid', instant => {
    expect(resolveBusinessDate(instant)).toEqual(failure('invalid_instant', 'instant'));
  });

  test.each([
    { instant: '1899-12-31T17:00:00Z', expected: ok('1900-01-01') },
    { instant: '1899-12-31T16:30:00Z', expected: failure('date_out_of_range', 'date') },
    { instant: '9999-12-31T16:59:59Z', expected: ok('9999-12-31') },
    { instant: '9999-12-31T17:00:00Z', expected: failure('date_out_of_range', 'date') },
    { instant: '0000-01-01T00:00:00Z', expected: failure('date_out_of_range', 'date') },
  ])('rentang diperiksa pada tanggal bisnis untuk $instant', ({ instant, expected }) => {
    expect(resolveBusinessDate(instant)).toEqual(expected);
  });
});

describe('cakupan tanggal bisnis', () => {
  test.each([
    { input: '2024-02-28', expected: 'outside_baseline' },
    { input: '2024-02-29', expected: 'covered' },
    { input: '2024-03-01', expected: 'covered' },
    { input: '2024-03-02', expected: 'covered' },
    { input: '2024-03-03', expected: 'future' },
  ])('$input mempunyai cakupan $expected', ({ input, expected }) => {
    expect(classifyDateCoverage(input, '2024-02-29', '2024-03-02')).toEqual(ok(expected));
  });

  test('baseline hari ini mencakup hari yang sama', () => {
    expect(classifyDateCoverage('2024-02-29', '2024-02-29', '2024-02-29')).toEqual(ok('covered'));
  });

  test.each([
    { date: '2025-02-29', baseline: '2024-02-29', today: '2024-03-02', expected: failure('invalid_date', 'date') },
    { date: '2024-02-29', baseline: '', today: '2024-03-02', expected: failure('invalid_date', 'baseline') },
    { date: '2024-02-29', baseline: '2024-02-29', today: '1899-12-31', expected: failure('date_out_of_range', 'today') },
    { date: '2024-02-29', baseline: '2024-03-02', today: '2024-02-29', expected: failure('invalid_date_range', 'baseline') },
  ])('validasi rentang tanggal ($date, $baseline, $today)', ({ date, baseline, today, expected }) => {
    expect(classifyDateCoverage(date, baseline, today)).toEqual(expected);
  });
});
