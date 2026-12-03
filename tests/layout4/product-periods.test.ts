import { expect, it } from 'vitest';
import { comparablePeriods } from '../../engineering/m3_1-native/payday-plan';

it('compares equal elapsed days when the selected period includes today and has full previous coverage', () => {
  expect(comparablePeriods({ start: '2026-12-01', end: '2027-01-01' }, '2026-11-01', '2026-12-05')).toEqual({
    days: 5, current: { start: '2026-12-01', end: '2026-12-06' }, previous: { start: '2026-11-26', end: '2026-12-01' },
  });
  expect(comparablePeriods({ start: '2026-12-01', end: '2026-12-08' }, '2026-11-24', '2026-12-14')).toMatchObject({ days: 7 });
  expect(comparablePeriods({ start: '2026-12-01', end: '2026-12-08' }, '2026-11-25', '2026-12-14')).toBeUndefined();
  expect(comparablePeriods({ start: '2026-12-01', end: '2026-12-08' }, '2026-11-01', '2026-11-30')).toBeUndefined();
});
