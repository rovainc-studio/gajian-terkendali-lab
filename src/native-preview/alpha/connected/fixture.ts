import { applyFinanceOperation, reviewTransactionRecord, transactionEventId } from '../../../../engineering/m3_1-native/adjustment-engine';
import { initialCategories } from '../../categories';
import type { PreviewSnapshot } from '../../controller';
import { check } from '../archive';
import type { Intent } from '../incremental/model';

const beginning = Date.parse('2026-01-02T00:00:00.000Z');
const stamp = (id: string, version: number) => ({
  id, actorId: 'aktor-sintetis', recordedAt: new Date(beginning + version * 1000).toISOString(),
});
const account = 'rekening-dummy';
export const seed = [
  { ...stamp('genesis', 0), kind: 'genesis', payload: { categories: initialCategories } },
  { ...stamp('baseline-dummy', 1), kind: 'baseline', payload: { date: '2026-01-01',
    accounts: [{ id: account, label: 'Rekening uji', type: 'operational' }],
    balances: [{ accountId: account, amount: '-50000' }],
  } },
] as const satisfies readonly [Intent, Intent];

export function income(version: number, alternative = false, sentinel = false): Extract<Intent, { kind: 'post' }> {
  const id = sentinel ? 'rollback-sentinel' : (alternative ? 'pendapatan-b-' : 'pendapatan-a-') + version;
  const category = initialCategories.find(item => item.id === 'income-salary')!;
  return { ...stamp(id, version), kind: 'post', payload: {
    event: { id, date: '2026-01-02', status: 'posted', account, kind: 'income', amount: alternative ? '150000' : '12345678901' },
    details: { category, note: '=1+1 · fixture sintetis' },
  } };
}

export function correction(snapshot: PreviewSnapshot): Intent {
  const latest = [...snapshot.events].reverse().find(event => {
    const review = reviewTransactionRecord(snapshot, event.id);
    return event.kind === 'income' && review.ok;
  });
  check(latest, 'Simpan pemasukan uji sebelum mengoreksi.');
  const review = reviewTransactionRecord(snapshot, latest.id);
  check(review.ok && review.value.target.event.kind === 'income', 'Referensi koreksi tidak tersedia.');
  const details = snapshot.transactionDetails.get(latest.id);
  check(details, 'Kategori historis transaksi tidak tersedia.');
  const head = stamp('koreksi-' + (snapshot.version + 1), snapshot.version + 1);
  const command = {
    operationId: head.id, actorId: head.actorId, recordedAt: head.recordedAt,
    expectedVersion: snapshot.version, reason: 'Koreksi nominal sintetis', payload: {
      kind: 'correct_transaction', target: review.value.target, replacement: {
        ...review.value.target.event, id: transactionEventId(head.id), amount: '250000',
      },
    },
  } as const;
  const result = applyFinanceOperation(snapshot, command);
  check(result.ok && result.value.status === 'applied', 'Engine menolak koreksi sintetis.');
  return { ...head, kind: 'operation', payload: { command, receipt: result.value.receipt, details } };
}
