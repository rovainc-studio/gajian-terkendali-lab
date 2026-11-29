import { describe, expect, test } from 'vitest';
import fixture from '../../docs/audit/fixtures/m3_1.json';
import {
  adjustmentDelta, applyCredit, applyDebit, calculateDebit, parseIdr, roundIdr, sumIdr,
} from '../../engineering/m3_1-native/money';
import type { IdrKind, MoneyErrorCode, MoneyField } from '../../engineering/m3_1-native/money';

const max = '9007199254740991';
const min = '-9007199254740991';
const aboveMax = '9007199254740992';
const belowMin = '-9007199254740992';

const ok = <T>(value: T) => ({ ok: true, value });
const failure = (code: MoneyErrorCode, field: MoneyField) => ({ ok: false, error: { code, field } });

function permutations<T>(values: readonly T[]): T[][] {
  if (values.length === 0) return [[]];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, position) => position !== index)).map(rest => [value, ...rest]));
}

describe('T31-01 / T31-02 · oracle uang sintetis', () => {
  test.each(fixture.money)('$id · $operation', row => {
    const { operation, expected } = row;
    switch (operation) {
      case 'parse': {
        const kinds: Record<string, IdrKind> = { opening: 'signed', principal: 'positive', fee: 'nonnegative' };
        const kind = kinds[row.field ?? ''];
        if (!kind) throw new Error(`Field fixture tidak dikenal: ${row.field}`);
        const result = parseIdr(row.input, kind);
        if (expected === 'invalid') {
          expect(result).toMatchObject({ ok: false, error: { code: expect.stringMatching(/^invalid_/), field: 'amount' } });
        } else if (expected === 'missing' || expected === 'overflow') {
          expect(result).toEqual(failure(expected, 'amount'));
        } else {
          expect(result).toEqual(ok(expected));
        }
        break;
      }
      case 'sum': {
        if (!row.terms) throw new Error('Fixture tidak memiliki terms.');
        for (const terms of permutations(row.terms)) {
          expect(sumIdr(terms)).toEqual(expected === 'overflow' ? failure('overflow', 'total') : ok(expected));
        }
        break;
      }
      case 'round': {
        if (row.numerator === undefined || row.denominator === undefined) {
          throw new Error('Fixture tidak memiliki rasio lengkap.');
        }
        const result = roundIdr(BigInt(row.numerator), BigInt(row.denominator));
        expect(result).toEqual(expected === 'invalid' ? failure('division_by_zero', 'denominator') : ok(expected));
        break;
      }
      case 'debit': {
        expect(expected).toBe('overflow');
        const field = row.id === 'MONEY-24' ? 'debit' : 'balance';
        expect(applyDebit(row.opening, row.principal, row.fee)).toEqual(failure('overflow', field));
        break;
      }
      default:
        throw new Error(`Operasi fixture tidak dikenal: ${operation}`);
    }
  });
});

describe('T31-01 · validasi dan aritmetika eksak', () => {
  test.each([undefined, null, ''])('nilai kosong %j dibedakan dari nol', input => {
    expect(parseIdr(input)).toEqual(failure('missing', 'amount'));
    expect(parseIdr('0')).toEqual(ok('0'));
  });

  test.each(['+1', '1,000', 'Rp1', '１', '0\n', '-12\r\n', ' ', '--1', 0, 1n, true])(
    'format %s ditolak',
    input => expect(parseIdr(input)).toEqual(failure('invalid_format', 'amount')),
  );

  test.each([aboveMax, belowMin, '9'.repeat(100)])('nominal %s melampaui batas', input => {
    expect(parseIdr(input)).toEqual(failure('overflow', 'amount'));
  });

  test.each([
    { input: '-1', kind: 'positive' },
    { input: '0', kind: 'positive' },
    { input: '-1', kind: 'nonnegative' },
  ] as const)('tanda $input tidak sesuai $kind', ({ input, kind }) => {
    expect(parseIdr(input, kind)).toEqual(failure('invalid_sign', 'amount'));
  });

  test.each([
    { terms: [min, '-3', max], expected: ok('-3') },
    { terms: [max, min, max, min], expected: ok('0') },
    { terms: [max, min, ''], expected: failure('missing', 'terms') },
    { terms: [aboveMax, min, ''], expected: failure('overflow', 'terms') },
    { terms: ['1.2', '', aboveMax], expected: failure('invalid_format', 'terms') },
    { terms: [], expected: ok('0') },
  ])('permutasi $terms menghasilkan $expected', ({ terms, expected }) => {
    for (const order of permutations(terms)) expect(sumIdr(order)).toEqual(expected);
  });

  test.each([
    { numerator: 5n, denominator: -2n, expected: ok('-3') },
    { numerator: -5n, denominator: -2n, expected: ok('3') },
    { numerator: -7n, denominator: 3n, expected: ok('-2') },
    { numerator: -1n, denominator: 3n, expected: ok('0') },
    { numerator: BigInt(max) * 2n, denominator: 2n, expected: ok(max) },
    { numerator: BigInt(max) * 2n + 1n, denominator: 2n, expected: failure('overflow', 'rounded') },
    { numerator: BigInt(min) * 2n - 1n, denominator: 2n, expected: failure('overflow', 'rounded') },
  ])('pembulatan $numerator/$denominator', ({ numerator, denominator, expected }) => {
    expect(roundIdr(numerator, denominator)).toEqual(expected);
  });
});

describe('T31-02 · nilai atomik dan saldo', () => {
  test.each([
    { opening: max, principal: max, fee: '0', expected: ok({ debit: max, balance: '0' }) },
    { opening: '0', principal: max, fee: '0', expected: ok({ debit: max, balance: min }) },
    { opening: '-10', principal: '20', fee: '3', expected: ok({ debit: '23', balance: '-33' }) },
    { opening: '', principal: '20', fee: '0', expected: failure('missing', 'balance') },
    { opening: '0', principal: '0', fee: '0', expected: failure('invalid_sign', 'principal') },
    { opening: '0', principal: '20', fee: '', expected: failure('missing', 'fee') },
    { opening: '0', principal: '20', fee: '-1', expected: failure('invalid_sign', 'fee') },
    { opening: '0', principal: '20', fee: '1.5', expected: failure('invalid_format', 'fee') },
  ])('debit pokok $principal dan biaya $fee dari $opening', ({ opening, principal, fee, expected }) => {
    expect(applyDebit(opening, principal, fee)).toEqual(expected);
  });

  test('debit atomik bisa divalidasi sebelum agregasi saldo akhir hari', () => {
    expect(calculateDebit(max, '0')).toEqual(ok(max));
    expect(calculateDebit(max, '1')).toEqual(failure('overflow', 'debit'));
  });

  test.each([
    { opening: '0', credit: max, expected: ok({ credit: max, balance: max }) },
    { opening: min, credit: max, expected: ok({ credit: max, balance: '0' }) },
    { opening: min, credit: '0', expected: ok({ credit: '0', balance: min }) },
    { opening: max, credit: '1', expected: failure('overflow', 'balance') },
    { opening: min, credit: aboveMax, expected: failure('overflow', 'credit') },
    { opening: '0', credit: '', expected: failure('missing', 'credit') },
    { opening: '0', credit: '-1', expected: failure('invalid_sign', 'credit') },
  ])('kredit $credit ke saldo $opening', ({ opening, credit, expected }) => {
    expect(applyCredit(opening, credit)).toEqual(expected);
  });

  test.each([
    { recorded: '-8500', observed: '-8000', expected: ok('500') },
    { recorded: '12000', observed: '11000', expected: ok('-1000') },
    { recorded: '-8500', observed: '-8500', expected: ok('0') },
    { recorded: '0', observed: min, expected: ok(min) },
    { recorded: min, observed: max, expected: failure('overflow', 'delta') },
    { recorded: max, observed: min, expected: failure('overflow', 'delta') },
    { recorded: '0', observed: '', expected: failure('missing', 'observed') },
  ])('selisih dari $recorded ke $observed', ({ recorded, observed, expected }) => {
    expect(adjustmentDelta(recorded, observed)).toEqual(expected);
  });
});
