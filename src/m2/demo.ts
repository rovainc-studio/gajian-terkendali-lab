import { accounts, summarize } from '../finance/ledger';
import type { Transaction } from '../finance/ledger';

export const kinds = ['Pengeluaran', 'Pemasukan', 'Transfer'] as const;
export const accountLabels = { 'Dompet uji': 'Rekening utama', 'Tabungan uji': 'Tabungan' };
export const categories = {
  Pengeluaran: ['Kebutuhan', 'Tagihan rumah', 'Pilihan pribadi'],
  Pemasukan: ['Gaji', 'Pemasukan lain'],
  Transfer: ['Mutasi internal'],
};
export const demoDate = '2026-11-29';
export const rupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
});
const dates = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const shortDate = (date: string) => dates.format(new Date(date + 'T00:00:00Z'));

export type DemoRow = Transaction & { date: string; category: string; note: string };
export type Draft = {
  kind: Transaction['kind']; amount: string; account: Transaction['account'];
  destination: Transaction['account']; fee: string; date: string; category: string; note: string;
};
export const newDraft: Draft = {
  kind: 'Pengeluaran', amount: '', account: accounts[0], destination: accounts[1],
  fee: '', date: demoDate, category: 'Kebutuhan', note: '',
};
const fixture: DemoRow[] = [
  { id: 'm1_demo_gaji', kind: 'Pemasukan', amount: 5_000_000, date: '2026-11-09', category: 'Gaji', note: 'Gaji bulanan' },
  { id: 'm1_demo_pasar', kind: 'Pengeluaran', amount: 740_000, date: '2026-11-10', category: 'Kebutuhan', note: 'Belanja pasar' },
  { id: 'm1_demo_internet', kind: 'Pengeluaran', amount: 350_000, date: '2026-11-14', category: 'Tagihan rumah', note: 'Internet rumah' },
  { id: 'm1_demo_dapur', kind: 'Pengeluaran', amount: 800_000, date: '2026-11-17', category: 'Kebutuhan', note: 'Belanja dapur' },
  { id: 'm1_demo_listrik', kind: 'Pengeluaran', amount: 700_000, date: '2026-11-22', category: 'Tagihan rumah', note: 'Listrik dan air' },
  { id: 'm1_demo_transport', kind: 'Pengeluaran', amount: 560_000, date: '2026-11-24', category: 'Kebutuhan', note: 'Transportasi' },
  { id: 'm1_demo_makan', kind: 'Pengeluaran', amount: 350_000, date: '2026-11-26', category: 'Pilihan pribadi', note: 'Makan bersama' },
  { id: 'm1_demo_tabungan', kind: 'Transfer', amount: 200_000, date: '2026-11-28', category: 'Mutasi internal', note: 'Alokasi tabungan' },
].map(({ kind, ...row }) => ({
  ...row, kind: kind as Transaction['kind'], account: accounts[0],
  destination: kind === 'Transfer' ? accounts[1] : '', fee: 0,
}));

export const reserves = [
  { label: 'Kebutuhan sampai gajian', amount: 800_000 },
  { label: 'Cicilan berikutnya', amount: 500_000 },
  { label: 'Alokasi tabungan', amount: 200_000 },
];
export const reserved = reserves.reduce((sum, item) => sum + item.amount, 0);
const storageKey = 'gt-lab-m2-demo-v1';

export function dateIsValid(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function readDemo(storage: Pick<Storage, 'getItem'>): DemoRow[] {
  const raw = storage.getItem(storageKey);
  if (raw === null) return fixture;
  const rows: DemoRow[] = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.some(row => !dateIsValid(row?.date)
    || !categories[row.kind]?.includes(row.category) || typeof row.note !== 'string')) {
    throw new Error('Data demo tidak dapat dibaca.');
  }
  summarize(rows);
  return rows;
}

export function demoEntry(draft: Draft, id: string): {
  errors: Partial<Record<keyof Draft, string>>; row?: DemoRow;
} {
  const errors: Partial<Record<keyof Draft, string>> = {};
  const amount = Number(draft.amount);
  const fee = draft.kind === 'Transfer' ? Number(draft.fee) : 0;
  if (!/^\d+$/.test(draft.amount) || !Number.isSafeInteger(amount) || amount <= 0) {
    errors.amount = 'Masukkan nominal rupiah bulat lebih dari nol.';
  }
  if (draft.kind === 'Transfer' && draft.account === draft.destination) {
    errors.destination = 'Pilih rekening tujuan yang berbeda.';
  }
  if (draft.kind === 'Transfer' && (!/^\d*$/.test(draft.fee) || !Number.isSafeInteger(fee))) {
    errors.fee = 'Masukkan biaya rupiah bulat, atau kosongkan.';
  }
  if (!dateIsValid(draft.date)) errors.date = 'Pilih tanggal yang valid.';
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    row: {
      id, kind: draft.kind, amount, fee, account: draft.account,
      destination: draft.kind === 'Transfer' ? draft.destination : '',
      date: draft.date, category: draft.category, note: draft.note.trim(),
    },
  };
}

export class DemoConflict extends Error {}

/** Read the current snapshot on every attempt; an acknowledged retry is idempotent. */
export function saveDemo(storage: Pick<Storage, 'getItem' | 'setItem'>, row: DemoRow) {
  const rows = readDemo(storage);
  const existing = rows.find(item => item.id === row.id);
  if (existing) {
    if (JSON.stringify(existing) !== JSON.stringify(row)) throw new DemoConflict();
    return rows;
  }
  const next = [...rows, row];
  summarize(next);
  const snapshot = JSON.stringify(next);
  storage.setItem(storageKey, snapshot);
  if (storage.getItem(storageKey) !== snapshot) throw new Error('Penyimpanan belum terkonfirmasi.');
  return next;
}

export function demoId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const suffix = Array.from(bytes, byte => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join('');
  return 'm1_demo_entry_' + suffix;
}

export function expenditure(rows: DemoRow[]) {
  return [
    ...categories.Pengeluaran.map(label => ({
      label, amount: rows.reduce((sum, row) => sum + (row.kind === 'Pengeluaran' && row.category === label ? row.amount : 0), 0),
    })),
    { label: 'Biaya transaksi', amount: rows.reduce((sum, row) => sum + row.fee, 0) },
  ];
}
