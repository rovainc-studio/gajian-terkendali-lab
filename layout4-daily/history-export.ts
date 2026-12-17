import type { Draft, RecordEntry, State } from '../engineering/layout4/finance';
import type { Payment } from '../engineering/layout4/pilot-finance';
import type { PostedTransaction } from '../engineering/m3_1-native/ledger-events';
import { accountPostings, classifyFlows } from '../engineering/m3_1-native/ledger-events';
import type { Category } from '../src/native-preview/categories';
import { budgetLabel } from './category-choices';
import { reportEvents } from './planning-report';

export const kinds = { income: 'Pemasukan', expense: 'Pengeluaran', transfer: 'Transfer' } as const;
export const installmentId = 'expense-installment';
export type Entry = Readonly<{ id: string; draft: Draft; category?: Category; payment?: Payment; event?: PostedTransaction }>;

export async function expenseCorrectionEntry(entry: Entry, readHistory: () => Promise<readonly RecordEntry[]>): Promise<Entry> {
  if (entry.draft.kind !== 'expense' || entry.draft.budgetGroup !== undefined) return entry;
  const budgetGroup = entry.category?.budgetGroup || reportEvents(await readHistory()).metadata.get(entry.id)?.expenseGroup;
  if (budgetGroup === undefined) throw new Error('Pemetaan transaksi asal belum terverifikasi.');
  return { ...entry, draft: { ...entry.draft, budgetGroup } };
}

export function activeEntries(records: readonly RecordEntry[], previous: readonly Entry[] = []) {
  const entries = new Map([...previous].reverse().map(entry => [entry.id, entry] as const));
  for (const { intent, transaction, movement, reclassified } of records) {
    if (intent.kind === 'correct' || intent.kind === 'cancel' || intent.kind === 'reclassify') entries.delete(intent.payload.target.event.id);
    if (intent.kind === 'debt-correct' || intent.kind === 'debt-cancel') entries.delete(intent.payload.target.fact.id);
    const payment = reclassified ?? (movement?.kind === 'observed_repayment' ? movement : undefined);
    if (payment) entries.set(payment.id, { id: payment.id, payment, draft: {
      kind: 'expense', date: payment.date, account: payment.account, amount: payment.observedDebit,
      categoryId: installmentId, fee: '0', note: '',
    } });
    if (transaction && (intent.kind === 'post' || intent.kind === 'correct')) {
      const id = transaction.event.id;
      entries.set(id, { id, event: transaction.event, category: transaction.details.category,
        draft: intent.kind === 'post' ? intent.payload : intent.payload.replacement });
    } else if (transaction && intent.kind === 'reclassify' && transaction.event.kind !== 'transfer') {
      const { id, kind, date, account, amount } = transaction.event;
      const { category, note } = transaction.details;
      entries.set(id, { id, event: transaction.event, category, draft: { kind, date, account, amount, note, categoryId: category.id,
        ...(kind === 'expense' ? { fee: transaction.event.fee ?? '0',
          ...(intent.payload.budgetGroup !== undefined && { budgetGroup: intent.payload.budgetGroup }) } : {}) } });
    }
  }
  return [...entries.values()].reverse();
}

export const historyAccountName = (state: State, id: string) => state.accounts.find(account => account.id === id)?.label ?? id;
export const historyEntryLabel = (state: State, entry: Entry) => entry.payment
  ? 'Cicilan · ' + (state.pilot?.debts.find(row => row.id === entry.payment?.debtId)?.label ?? 'Utang') : entry.draft.observedDebit ? 'Debit belum terklasifikasi' : entry.category?.name ??
  state.categories.find(category => category.id === entry.draft.categoryId)?.name ??
  kinds[entry.draft.kind];

function csvText(value: string) {
  // Classify compatibility characters without rewriting the customer's text.
  const safe = /^[\s\uFEFF]*[=+@-]|^[\p{Zs}\uFEFF]*[\t\r\n]/u.test(value.normalize('NFKC')) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function historyCsv(entries: readonly Entry[], state: State, records: readonly RecordEntry[]) {
  const { metadata } = reportEvents(records);
  const columns = ['Tanggal', 'Jenis transaksi', 'Kategori', 'Rekening transaksi', 'Rekening tujuan transfer',
    'Nominal transaksi (Rp)', 'Nominal diterima (Rp)', 'Biaya tambahan (Rp)', 'Debit teramati (Rp)', 'Catatan',
    'Anggaran pengeluaran', 'Perubahan total kas (Rp)', 'Pengeluaran transaksi (Rp)', 'Biaya transaksi (Rp)'].join(',');
  const csv = entries.map(entry => {
    const { draft, payment } = entry;
    const event = entry.event ?? payment;
    if (!event) throw new Error('Transaksi belum terverifikasi untuk ekspor CSV.');
    const group = metadata.get(entry.id)?.expenseGroup ?? draft.budgetGroup;
    const flows = classifyFlows(event);
    return [
      draft.date, payment ? 'Cicilan' : kinds[draft.kind],
      historyEntryLabel(state, entry),
      historyAccountName(state, draft.account), draft.destination ? historyAccountName(state, draft.destination) : '',
      BigInt(draft.amount), draft.received === undefined ? '' : BigInt(draft.received),
      BigInt(draft.fee ?? '0'), draft.observedDebit !== undefined ? BigInt(draft.observedDebit) : payment ? BigInt(payment.observedDebit) : '',
      draft.note ?? '',
      entry.event?.kind === 'expense' && group !== undefined ? budgetLabel(group) : '',
      accountPostings(event).reduce((total, row) => total + row.delta, 0n),
      flows.ordinaryExpenses ?? 0n, flows.transactionFees ?? 0n,
    ].map(value => typeof value === 'bigint' ? String(value) : csvText(value)).join(',');
  }).join('\r\n');
  return '\uFEFF' + columns + '\r\n' + csv + '\r\n';
}
