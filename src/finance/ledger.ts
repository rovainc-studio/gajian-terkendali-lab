export const accounts = ['Dompet uji', 'Tabungan uji'] as const;
type Account = (typeof accounts)[number];
type Kind = 'Pemasukan' | 'Pengeluaran' | 'Transfer';

export type Transaction = Readonly<{
  id: string;
  kind: Kind;
  amount: number;
  account: Account;
  destination: Account | '';
  fee: number;
}>;

export function parseTransaction(row: unknown): Transaction {
  if (!Array.isArray(row) || row.length !== 6) throw new Error('Jumlah kolom tidak sesuai.');
  const [id, kind, amount, account, destination, fee] = row;
  if (
    typeof id !== 'string' || !/^m1_[a-z_]+$/.test(id) ||
    (kind !== 'Pemasukan' && kind !== 'Pengeluaran' && kind !== 'Transfer') ||
    !Number.isSafeInteger(amount) || amount <= 0 ||
    !accounts.includes(account) ||
    !Number.isSafeInteger(fee) || fee < 0 ||
    (kind === 'Pemasukan' && fee !== 0) ||
    (kind === 'Transfer' ? !accounts.includes(destination) || destination === account : destination !== '')
  ) {
    throw new Error('ID, rekening, jenis atau nominal transaksi tidak valid.');
  }
  return { id, kind, amount, account, destination, fee };
}

export function transactionCells(tx: Transaction) {
  return [tx.id, tx.kind, tx.amount, tx.account, tx.destination, tx.fee] as const;
}

export function summarize(transactions: readonly Transaction[]) {
  const balances: Record<Account, number> = { 'Dompet uji': 0, 'Tabungan uji': 0 };
  const seen = new Set<string>();
  let income = 0;
  let expense = 0;
  for (const input of transactions) {
    const tx = parseTransaction(transactionCells(input));
    if (seen.has(tx.id)) throw new Error('ID transaksi ganda.');
    seen.add(tx.id);
    if (tx.kind === 'Pemasukan') {
      balances[tx.account] += tx.amount;
      income += tx.amount;
    } else {
      balances[tx.account] -= tx.amount + tx.fee;
      expense += tx.fee;
      if (tx.kind === 'Transfer' && tx.destination) balances[tx.destination] += tx.amount;
      if (tx.kind === 'Pengeluaran') expense += tx.amount;
    }
    if (![income, expense, ...Object.values(balances)].every(Number.isSafeInteger)) {
      throw new Error('Jumlah rupiah melampaui rentang integer aman.');
    }
  }
  return { balances, income, expense, cash: income - expense, count: seen.size };
}
