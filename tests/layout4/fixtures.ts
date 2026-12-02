import { Layout4 } from '../../engineering/layout4/client';
import type { Draft, Intent, Setup } from '../../engineering/layout4/finance';
import type { RequestMeter } from '../../engineering/layout4/mock';
import { MARKER } from '../../engineering/layout4/wire';
import type { Binding } from '../../engineering/layout4/wire';

export const binding: Binding = { marker: MARKER, ownerId: 'dummy-owner', fileId: 'dummy-file', datasetId: 'dummy-ledger' };
export const at = '2026-12-01T10:00:00.000Z';
export const opening: Setup = { id: 'saldo-awal', actorId: 'aktor-sintetis', recordedAt: at, opening: {
  date: '2026-11-01', accounts: [
    { id: 'ops', label: 'Kas operasional', type: 'operational' },
    { id: 'save', label: 'Dana simpanan', type: 'savings' },
  ], balances: [{ accountId: 'ops', amount: '900000' }, { accountId: 'save', amount: '80000' }],
} };
export const clock = () => new Date(at);
export const start = (meter?: RequestMeter, setup = opening) => Layout4.create(binding, setup, meter, clock);
export const expense = (amount = '34567', date = '2026-11-12'): Draft => ({
  kind: 'expense', date, account: 'ops', amount, fee: '23', categoryId: 'expense-food', note: 'Belanja sintetis',
});
export const income = (amount = '1203199', date = '2026-11-15'): Draft => ({
  kind: 'income', date, account: 'ops', amount, categoryId: 'income-salary', note: 'Gaji uji',
});
export const transfer = (amount = '1000', date = '2026-11-24'): Draft => ({
  kind: 'transfer', date, account: 'ops', destination: 'save', amount, fee: '13', categoryId: 'transfer-internal', note: 'Setor',
});
export function post(client: Layout4, id: string, payload = expense()): Intent {
  return { ...client.stamp(id), kind: 'post', payload };
}
export async function fill(client: Layout4, count: number) {
  for (let index = 1; index <= count; index++) await client.commit(post(client, 'fact-' + index, expense('1')));
}
