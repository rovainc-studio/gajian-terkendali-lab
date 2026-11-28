import type { Transaction } from './ledger';

export const dummyTransactions = [
  { id: 'm1_gaji', kind: 'Pemasukan', amount: 100_000, account: 'Dompet uji', destination: '', fee: 0 },
  { id: 'm1_transfer', kind: 'Transfer', amount: 70_000, account: 'Dompet uji', destination: 'Tabungan uji', fee: 2_500 },
  { id: 'm1_belanja', kind: 'Pengeluaran', amount: 45_000, account: 'Dompet uji', destination: '', fee: 0 },
] as const satisfies readonly Transaction[];
