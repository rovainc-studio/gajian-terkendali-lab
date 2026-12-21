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

const columns = ['Tanggal', 'Jenis transaksi', 'Kategori', 'Rekening transaksi', 'Rekening tujuan transfer',
  'Nominal transaksi (Rp)', 'Nominal diterima (Rp)', 'Biaya tambahan (Rp)', 'Debit teramati (Rp)',
  'Pokok cicilan (Rp)', 'Biaya pembiayaan (Rp)', 'Belum terklasifikasi (Rp)', 'Catatan',
  'Anggaran pengeluaran', 'Perubahan total kas (Rp)', 'Pengeluaran transaksi (Rp)', 'Biaya transaksi (Rp)'];

export function selectEntries(entries: readonly Entry[], from: string, to: string, category: string) {
  return entries.filter(({ draft }) => (!from || draft.date >= from) && (!to || draft.date <= to)
    && (!category || draft.categoryId === category));
}

export function historyReport(entries: readonly Entry[], state: State, records: readonly RecordEntry[], scope: string) {
  const { metadata } = reportEvents(records);
  const categories = new Map<string, bigint>(), budgets = new Map<string, bigint>();
  function add(map: Map<string, bigint>, key: string, amount: bigint) {
    if (amount) map.set(key, (map.get(key) ?? 0n) + amount);
  }
  let income = 0n, expense = 0n, net = 0n, principal = 0n, unknown = 0n, paid = 0n;
  const rows = entries.map(entry => {
    const { draft, payment } = entry;
    const event = entry.event ?? payment;
    if (!event) throw new Error('Transaksi belum terverifikasi.');
    const group = metadata.get(entry.id)?.expenseGroup ?? draft.budgetGroup;
    const budget = event.kind === 'expense' && group !== undefined ? budgetLabel(group) : '';
    const flows = classifyFlows(event);
    const cash = accountPostings(event).reduce((total, row) => total + row.delta, 0n);
    const ordinary = flows.ordinaryExpenses ?? 0n, fee = flows.transactionFees ?? 0n;
    const loanFee = flows.financingFees ?? 0n, capital = flows.principalRepayment ?? 0n;
    const unresolved = flows.unclassifiedOutflow ?? 0n;
    const label = historyEntryLabel(state, entry);
    income += flows.externalIncome ?? 0n;
    expense += ordinary + fee + loanFee;
    principal += capital;
    unknown += unresolved;
    net += cash;
    if (payment) paid += BigInt(payment.observedDebit);
    add(categories, label, ordinary);
    add(categories, 'Biaya transaksi', fee);
    add(categories, 'Biaya pembiayaan', loanFee);
    add(budgets, budget || 'Tanpa pemetaan', ordinary);
    const type = payment ? 'Cicilan' : kinds[draft.kind];
    const account = historyAccountName(state, draft.account);
    const destination = draft.destination ? historyAccountName(state, draft.destination) : '';
    const amount = BigInt(draft.amount);
    const cells = [draft.date, type, label, account, destination, amount,
      draft.received === undefined ? '' : BigInt(draft.received), BigInt(draft.fee ?? '0'),
      draft.observedDebit !== undefined ? BigInt(draft.observedDebit) : payment ? BigInt(payment.observedDebit) : '',
      capital, loanFee, unresolved, draft.note ?? '', budget, cash, ordinary, fee];
    return { cells, type, label, account, destination, amount, cash, draft, payment, capital, loanFee, unresolved };
  });
  if (income - expense - principal - unknown !== net) throw new Error('Arus kas tidak cocok.');
  const summary: [string, bigint][] = [['Pemasukan', income], ['Pengeluaran dan biaya', expense],
    ['Pokok terbayar', principal], ['Belum terklasifikasi', unknown], ['Arus kas bersih', net]];
  return { scope, columns, rows, summary, categories: [...categories].sort((a,b) => Number(b[1]-a[1])), budgets: [...budgets], paid };
}

export type HistoryReport = ReturnType<typeof historyReport>;

export function reportCsv(report: HistoryReport) {
  const lines = report.rows.map(({ cells }) => cells.map(value =>
    typeof value === 'bigint' ? String(value) : csvText(value)).join(','));
  return '\uFEFF' + [columns.join(','), ...lines].join('\r\n') + '\r\n';
}

export function historyCsv(entries: readonly Entry[], state: State, records: readonly RecordEntry[]) {
  return reportCsv(historyReport(entries, state, records, ''));
}
