import { expect, test } from 'vitest';
import { dummyTransactions } from '../src/finance/dummy';
import { parseTransaction, summarize, transactionCells } from '../src/finance/ledger';

test('pokok mutasi netral, fee dibebankan sekali dan saldo negatif dipertahankan', () => {
  expect(summarize(dummyTransactions)).toEqual({
    balances: { 'Dompet uji': -17_500, 'Tabungan uji': 70_000 },
    income: 100_000, expense: 47_500, cash: 52_500, count: 3,
  });
  expect(summarize([{ ...dummyTransactions[1], fee: 0 }])).toEqual({
    balances: { 'Dompet uji': -70_000, 'Tabungan uji': 70_000 },
    income: 0, expense: 0, cash: 0, count: 1,
  });
});

test('saldo kas konsolidasi dapat bernilai negatif', () => {
  expect(summarize([dummyTransactions[2]]).cash).toBe(-45_000);
});

test('ID ganda, nominal pecahan, rekening asing dan transfer ke rekening sendiri ditolak', () => {
  const transfer = dummyTransactions[1];
  expect(() => summarize([transfer, transfer])).toThrow('ID transaksi ganda');
  expect(() => summarize([{ ...transfer, amount: 0.5 }])).toThrow();
  expect(() => summarize([{ ...transfer, destination: transfer.account }])).toThrow();
  expect(() => parseTransaction(transactionCells(transfer).map(cell => cell === transfer.account ? 'Rekening asing' : cell))).toThrow();
});

test('akumulasi melampaui integer aman ditolak', () => {
  expect(() => summarize([
    { ...dummyTransactions[0], amount: Number.MAX_SAFE_INTEGER },
    { ...dummyTransactions[0], id: 'm1_bonus', amount: 1 },
  ])).toThrow('rentang integer aman');
});
