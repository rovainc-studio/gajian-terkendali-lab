import type { Binding } from '../../src/native-preview/alpha/sheets/schema';
import { initialCategories, ADMIN_CATEGORY } from '../../src/native-preview/categories';
import { tipOf } from '../../src/native-preview/alpha/incremental/sheet';
import { seal } from '../../src/native-preview/alpha/incremental/model';
import type { Checkpoint, Entry, Intent } from '../../src/native-preview/alpha/incremental/model';

export const binding: Binding = { fileId: 'gt2-layout2-dummy', datasetId: 'incremental-test' };
export const at = '2026-12-01T09:00:00.000Z';
export const stamp = (id: string) => ({ id, actorId: 'aktor-sintetis', recordedAt: at });
export const genesis: Intent = { ...stamp('genesis'), kind: 'genesis', payload: { categories: initialCategories } };
export const baseline: Intent = { ...stamp('baseline'), kind: 'baseline', payload: {
  date: '2026-11-01', accounts: [
    { id: 'ops', label: 'Operasional', type: 'operational' },
    { id: 'save', label: 'Tabungan', type: 'savings' },
  ], balances: [{ accountId: 'ops', amount: '-100000' }, { accountId: 'save', amount: '200000' }],
} };

export function post(index: number, alternate = false): Extract<Intent, { kind: 'post' }> {
  const id = 'post-' + index;
  const date = '2026-11-' + String(1 + (index * 7 % 28)).padStart(2, '0');
  const common = { id, date, account: 'ops', status: 'posted' } as const;
  const paid = index % 3 === 0;
  const event = paid
    ? { ...common, kind: 'transfer', sent: '1010', received: '1010', fee: alternate ? '26' : '25', destination: 'save' } as const
    : index % 3 === 1 ? { ...common, kind: 'income', amount: alternate ? '1240000' : '1230000' } as const
      : { ...common, kind: 'expense', amount: alternate ? '2220' : '2200', fee: '0' } as const;
  const category = initialCategories.find(c => c.id === (event.kind === 'transfer' ? 'transfer-internal'
    : event.kind === 'expense' ? 'expense-food' : 'income-salary'))!;
  const feeCategory = initialCategories.find(c => c.id === ADMIN_CATEGORY)!;
  return { ...stamp(id), recordedAt: new Date(Date.parse(at) + index * 1000).toISOString(), kind: 'post', payload: { event, details: {
    category, note: '=1+1 📒 synthetic', ...(paid ? { feeCategory } : {}),
  } } };
}

export async function add(entries: Entry[], intent: Intent) {
  const entry = await seal(binding.datasetId, entries.at(-1) ?? null, intent);
  entries.push(entry);
  return entry;
}

export async function fixture(mutations = 1) {
  const entries: Entry[] = [];
  await add(entries, genesis);
  await add(entries, baseline);
  for (let index = 1; index < mutations; index++) await add(entries, post(index));
  return entries;
}

export const checkpoint = (entry: Entry): Checkpoint => ({ ...binding, ...tipOf(entry) });

export function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: object }) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}
