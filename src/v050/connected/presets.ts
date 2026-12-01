import type { RepaymentSplit } from '../../../engineering/m3_1-native/adjustment-engine';

export const profiles = [
  { name: 'Kamera contoh', principal: '1800000', firstDue: '2026-01-02', installments: 6, monthly: '320000' },
  { name: 'Dana pendidikan contoh', principal: '3000000', firstDue: '2026-01-31', installments: 8, monthly: null },
];
export const paymentOptions: { debit: string; split: RepaymentSplit }[] = [
  { debit: '325000', split: { principal: '300000', interest: '20000', admin: '5000', penalty: '0' } },
  { debit: '580000', split: { principal: '500000', interest: '60000', admin: '20000', penalty: '0' } },
  { debit: '150000', split: { principal: '120000', interest: '20000', admin: '5000', penalty: '5000' } },
  { debit: '325000', split: { principal: '290000', interest: '25000', admin: '10000', penalty: '0' } },
  { debit: '580000', split: { principal: '490000', interest: '65000', admin: '20000', penalty: '5000' } },
  { debit: '150000', split: { principal: '115000', interest: '25000', admin: '5000', penalty: '5000' } },
];

export const salaryOptions = ['5000000', '5800000', '7000000'];
export const shareOptions = ['0', '900000', '1400000', '3600000'];
export const historicalDay = '2025-10-12';
