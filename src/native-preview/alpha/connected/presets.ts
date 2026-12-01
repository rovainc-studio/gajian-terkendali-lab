import type { AccountType } from '../../../../engineering/m3_1-native/account-registry';
import type { TransactionKind } from '../../controller';

export const fixtureBaseline = '2026-01-01';
export const fixtureDay = '2026-01-02';
export const fixtureClock = (version: number) => () =>
  new Date(Date.parse(fixtureDay + 'T00:02:00.000Z') + version * 1_000);
export const opening = { operational: '-50000', savings: '200000' } as const;
export const savingsLabel = 'Tabungan contoh';
export const accountNames: Record<AccountType, readonly string[]> = {
  operational: ['Dompet contoh', 'Dompet uji kedua'], savings: [savingsLabel, 'Cadangan contoh'],
};
export const categoryNames = ['Kategori uji A', 'Kategori uji B', 'Kategori uji C'] as const;
export const amounts: Record<TransactionKind, readonly string[]> = {
  income: ['250000', '12345678901'], expense: ['35000', '75000'], transfer: ['100000', '150000'],
};
export const fees = ['0', '2500'] as const;
export const observations = ['-100000', '150000', '500000'] as const;
export const postNote = 'Catatan transaksi sintetis';
export const correctReason = 'Koreksi transaksi sintetis';
export const cancelReason = 'Pembatalan transaksi sintetis';
export const adjustmentReason = 'Penyesuaian saldo sintetis';
