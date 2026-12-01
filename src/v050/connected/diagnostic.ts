import { debtPosition } from '../../../engineering/m3_1-native/debt-plan';
import { check } from '../../native-preview/alpha/archive';
import { cancelReason, correctReason, postNote } from '../../native-preview/alpha/connected/presets';
import { same } from '../../native-preview/alpha/incremental/model';
import { ReviewIncremental, verifyReviewBackup } from '../incremental';
import { captureNative } from '../native-intent';
import { controllerFor, effective, exampleDisbursement, planningFacts, today } from '../notebook';
import type { Action, Workspace } from '../notebook';
import { changeFor } from './fixture';
import type { V050Google } from './google';
import { historicalDay, paymentOptions, profiles } from './presets';
import { connectedProofStore } from './proof-store';

export const diagnosticLabels = [
  'Bootstrap privat dan baca balik',
  'Siklus, estimasi dan defisit',
  'Rekening, kategori, transfer dan koreksi K05',
  'Utang, bukti lama, debit dan jadwal',
  'Buka ulang, rekonsiliasi dan cadangan',
] as const;

function cash(workspace: Workspace) {
  const balance = controllerFor(workspace.native).projection;
  check(balance.ok && balance.value.cashStatus === 'confirmed' && balance.value.reconciliation.difference === '0',
    'Rekonsiliasi kas belum terkonfirmasi.');
  return BigInt(balance.value.balances.tracked);
}

export async function verifyConnectedDummy(google: V050Google, passed: (index: number) => void,
  store = connectedProofStore) {
  const fixture = await google.create();
  let adapter = new ReviewIncremental(fixture.target, store(fixture.binding));
  let opened = await adapter.pair(fixture.proof);
  check(opened.status === 'verified' && cash(opened.workspace) === 6297500n, 'Saldo fixture berbeda.');
  passed(0);

  const append = async (action: Action, id?: string) => {
    opened = await adapter.commit(changeFor(action, id), opened.observed);
    check(opened.status === 'verified', 'Commit belum terverifikasi.');
    return opened.workspace;
  };
  const applyNative = async (mutate: (controller: ReturnType<typeof controllerFor>) => { ok: boolean }) => {
    const working = controllerFor(opened.workspace.native);
    check(mutate(working).ok, 'Perintah skenario Native gagal.');
    return append({ kind: 'native', command: captureNative(working) });
  };

  await append({ kind: 'cycle', day: 31, estimate: '7000000' });
  const planned = await append({ kind: 'budget', preset: 'manual', includeExtra: false,
    shares: ['3600000', '3600000', '3600000'], overageAcknowledged: true });
  check(planningFacts(planned).plan?.overageAcknowledged && planned.payday.at(-1)?.day === 31 &&
    planned.estimateHistory.at(-1)?.amount === '7000000' && cash(planned) === 6297500n, 'Rencana atau siklus berbeda.');
  passed(1);

  await applyNative(c => c.manageAccount({ kind: 'open', label: 'Dompet uji kedua', type: 'operational', expectedVersion: c.snapshot.version }));
  const newAccount = opened.workspace.native.accounts.at(-1)!;
  await applyNative(c => c.manageCategory({ action: 'create', kind: 'expense', expectedVersion: c.snapshot.version,
    style: { name: 'Kategori uji A', color: 'sage', icon: 'list', budgetGroup: 'needs' } }));
  const tx = 'gt2-' + crypto.randomUUID();
  await applyNative(c => c.post({ id: tx, expectedVersion: c.snapshot.version, draft: { kind: 'transfer',
    date: today, account: 'rekening-awal', destination: newAccount.id, categoryId: 'transfer-internal', amount: '100000', fee: '2500', note: postNote } }));
  check(cash(opened.workspace) === 6295000n, 'Biaya transfer berbeda.');
  await applyNative(c => {
    const review = c.startTransactionChange(tx);
    check(review.ok, 'Transaksi koreksi tidak ditemukan.');
    return c.changeTransaction(review.value, correctReason, { ...review.value.draft, amount: '150000', fee: '0' });
  });
  check(cash(opened.workspace) === 6297500n, 'Koreksi transfer berbeda.');
  await applyNative(c => {
    const record = c.transactions.find(row => row.replacementOf?.references.originalRecordId === tx);
    check(record, 'Transaksi pengganti tidak ditemukan.');
    const review = c.startTransactionChange(record.event.id);
    check(review.ok, 'Pembatalan belum bisa ditinjau.');
    return c.changeTransaction(review.value, cancelReason);
  });
  check(cash(opened.workspace) === 6297500n, 'Pembatalan transfer berbeda.');
  passed(2);

  const debt = { ...profiles[0], id: 'utang-' + crypto.randomUUID(), openedOn: today, hidden: false };
  await append({ kind: 'register', debt });
  check(cash(opened.workspace) === 6297500n, 'Registrasi berefek pada kas.');
  await append({ kind: 'history', payment: { id: 'bukti-' + crypto.randomUUID(), debtId: 'laptop',
    date: historicalDay, ...paymentOptions[2] } });
  check(cash(opened.workspace) === 6297500n, 'Bukti historis berefek pada kas.');
  const disbursement = exampleDisbursement(debt);
  await append({ kind: 'disburse', debtId: debt.id, account: 'rekening-awal', date: today, ...disbursement });
  const debitId = 'gt2-' + crypto.randomUUID();
  await append({ kind: 'pay', debtId: debt.id, account: 'rekening-awal', date: today, debit: '325000', due: today, split: null }, debitId);
  const position = () => debtPosition(debt, effective(opened.workspace.native), opened.workspace.prior, opened.workspace.links, today);
  const paid = cash(opened.workspace);
  check(position().scheduled[0].status === 'unknown' && paid === 6297500n + BigInt(disbursement.net) - 325000n,
    'Debit belum terbagi atau jumlah kas berbeda.');
  await append({ kind: 'allocate', debtId: debt.id, paymentId: debitId, split: paymentOptions[0].split,
    reason: 'Rincian tagihan sintetis telah dikonfirmasi' });
  check(position().scheduled[0].status === 'covered' && cash(opened.workspace) === paid, 'Alokasi mengubah kas atau bukti jadwal tidak lengkap.');
  await append({ kind: 'link', debtId: debt.id, paymentId: debitId, due: null });
  check(position().scheduled[0].status === 'planned' && cash(opened.workspace) === paid, 'Tautan jadwal atau kas berbeda.');
  passed(3);

  const expected = opened.observed;
  adapter = new ReviewIncremental(await google.open(fixture.binding), store(fixture.binding));
  opened = await adapter.open();
  check(opened.status === 'verified' && same(opened.observed, expected) && cash(opened.workspace) === paid, 'Buka ulang menghasilkan head berbeda.');
  const backup = await adapter.exportBackup();
  const recovery = await verifyReviewBackup(fixture.binding, backup, expected);
  check(cash(recovery.workspace) === paid, 'Cadangan tidak merekonsiliasi kas.');
  passed(4);
  return { adapter, opened, binding: fixture.binding };
}
