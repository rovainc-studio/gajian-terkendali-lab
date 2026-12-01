import { check } from '../archive';
import { IncrementalAlpha } from '../incremental/adapter';
import { MemoryCheckpointStore, verifyBackup } from '../incremental/checkpoint';
import type { Checkpoint } from '../incremental/model';
import { same, seal } from '../incremental/model';
import { decodeBook } from '../incremental/sheet';
import type { Binding } from '../sheets/schema';
import { correction, income, seed } from './fixture';
import { ConnectedGoogle, DummyApiError } from './transport';
import { indexedProofStore } from './idb';

export type ConnectedTarget = Awaited<ReturnType<ConnectedGoogle['open']>>;

async function expectRefusal(operation: () => Promise<unknown>, verify: (error: unknown) => boolean, label: string) {
  try {
    await operation();
  } catch (error) {
    if (verify(error)) return;
    throw error;
  }
  throw new Error(label + ' semestinya ditolak.');
}
const duplicate = (error: unknown) => error instanceof DummyApiError &&
  error.service === 'Sheets' && error.method === 'POST' && [400, 409].includes(error.status);

export async function race(binding: Binding, target: ConnectedTarget, head: Checkpoint) {
  const stores = [new MemoryCheckpointStore(), new MemoryCheckpointStore()];
  for (const store of stores) check(store.compareAndSet(undefined, { accepted: head }), 'Fixture sesi tidak siap.');
  const clients = stores.map(store => new IncrementalAlpha(binding, target, store));
  const a = await clients[0].prepare(income(head.version + 1), head);
  const b = await clients[1].prepare(income(head.version + 1, true), head);
  for (const [index, plan] of [a, b].entries()) {
    check(stores[index].compareAndSet(plan.state, { accepted: head, pending: plan.pending }), 'Pending fixture berubah.');
  }
  const replies = await target.race(a.batch, b.batch);
  check(replies.filter(reply => reply.status === 'fulfilled').length === 1, 'Balapan harus memiliki tepat satu pemenang.');
  const winner = replies[0].status === 'fulfilled' ? 0 : 1;
  const loser = replies[1 - winner];
  check(loser.status === 'rejected' && duplicate(loser.reason), 'Google tidak mengembalikan penolakan guard yang diharapkan.');
  const accepted = await clients[winner].open();
  const conflicted = await clients[1 - winner].open();
  const before = await decodeBook(binding, await target.read(binding));
  check(accepted.status === 'verified' && accepted.observed.version === head.version + 1 &&
    conflicted.status === 'conflict-review', 'Readback balapan tidak cocok.');
  await expectRefusal(() => target.apply([a, b][winner].batch), duplicate, 'Pengiriman ulang guard');
  const after = await decodeBook(binding, await target.read(binding));
  check(same(after.entries, before.entries) && after.factRows === before.factRows, 'Batch duplikat mengubah isi workbook.');
  return 'Dua POST satu head: satu berhasil, HTTP ' + (loser.reason as DummyApiError).status +
    ' untuk lawan. Kirim ulang batch pemenang ditolak tanpa perubahan workbook.';
}

export async function recovery(google: ConnectedGoogle) {
  const { binding, proof, target, rollbackScratch } = await google.create(seed, true);
  const store = new MemoryCheckpointStore();
  const adapter = new IncrementalAlpha(binding, target, store);
  await adapter.pair(proof);
  const oldBackup = await adapter.exportBackup();
  const intent = income(2, false, true);
  const saved = await adapter.commit(intent, proof);
  const current = saved.checkpoint!;
  const raw = await adapter.exportBackup();
  const verified = await verifyBackup(binding, raw, current);
  check(verified.snapshot.version === 2 && verified.projection.cashStatus === 'confirmed' &&
    verified.projection.reconciliation.difference === '0', 'Cadangan dummy gagal rekonsiliasi.');
  await expectRefusal(() => verifyBackup(binding, oldBackup, current),
    error => error instanceof Error && error.message.includes('Rollback'), 'Cadangan lama');
  const entry = await seal(binding.datasetId, proof, intent);
  await rollbackScratch!(entry);
  const rolledBack = await decodeBook(binding, await target.read(binding));
  check(same(rolledBack.tip, { version: proof.version, digest: proof.digest }), 'Fixture rollback server tidak tepat.');
  await expectRefusal(() => adapter.open(), error => error instanceof Error && error.message.includes('Rollback'), 'Histori mundur');
  const unpaired = new IncrementalAlpha(binding, target, new MemoryCheckpointStore());
  check((await unpaired.open()).status === 'unverified-first-open', 'Perangkat baru tidak boleh mengesahkan histori.');
  return 'File uji terpisah: cadangan terbaru valid, rollback server ditolak oleh checkpoint, perangkat baru belum terverifikasi.';
}

export const diagnosticSteps = [
  'Simpan dan buka ulang dari Sheets',
  'Koreksi transaksi dan audit',
  'Timeout dan retry identik',
  'Konflik dua klien dalam sesi ini',
  'Verifikasi cadangan dan recovery',
] as const;

type Reading = { version: number; cash: string; difference: string };
export type DiagnosticResult = {
  label: typeof diagnosticSteps[number]; passed: boolean; detail: string; before?: Reading; after?: Reading;
};

function reading(opened: Awaited<ReturnType<IncrementalAlpha['open']>>): Reading {
  check(opened.projection.cashStatus === 'confirmed', 'Kas fixture belum terkonfirmasi.');
  check(opened.projection.reconciliation.difference === '0', 'Rekonsiliasi fixture tidak cocok.');
  return { version: opened.observed.version, cash: opened.projection.balances.tracked,
    difference: opened.projection.reconciliation.difference };
}

export async function runDiagnostics(google: ConnectedGoogle, report: (row: DiagnosticResult) => void) {
  let index = 0;
  let before: Reading | undefined;
  try {
    const { binding, proof, target } = await google.create(seed);
    const store = indexedProofStore(binding);
    const adapter = new IncrementalAlpha(binding, target, store);
    await adapter.pair(proof);
    let head = await adapter.open();
    before = reading(head);
    const saved = await adapter.commit(income(2), proof);
    const reopenedTarget = await google.open(binding);
    const reopened = await new IncrementalAlpha(binding, reopenedTarget, store).open();
    check(reopened.status === 'verified' && same(saved.observed, reopened.observed) &&
      reading(reopened).cash === '12345628901', 'Readback simpan atau buka ulang tidak cocok.');
    report({ label: diagnosticSteps[index++], passed: true, before, after: reading(reopened),
      detail: 'Commit dan pembacaan baru cocok pada sesi OAuth yang sama.' });

    before = reading(reopened);
    head = await adapter.commit(correction(reopened.snapshot), reopened.checkpoint!);
    check(head.snapshot.audit.length === 1 && reading(head).cash === '200000', 'Hasil koreksi K05 tidak cocok.');
    report({ label: diagnosticSteps[index++], passed: true, before, after: reading(head),
      detail: 'Receipt K05 tersimpan dan histori sumber terjaga.' });

    before = reading(head);
    const exact = income(head.observed.version + 1);
    const noSend = new IncrementalAlpha(binding, { read: target.read, apply: () => {
      throw new Error('Putus sebelum kirim (injeksi uji).');
    } }, store);
    await expectRefusal(() => noSend.commit(exact, head.checkpoint!), error =>
      error instanceof Error && error.message === 'Putus sebelum kirim (injeksi uji).', 'Putus sebelum kirim');
    check((await adapter.open()).status === 'unresolved-before-commit', 'Pending tidak bertahan sebelum retry.');
    await expectRefusal(() => adapter.commit(income(head.observed.version + 1, true),
      head.checkpoint!), error => error instanceof Error && error.message.includes('Retry hanya'), 'Payload berbeda');
    head = await adapter.commit(exact, head.checkpoint!);
    const dropAck = new IncrementalAlpha(binding, { read: target.read, apply: async batch => {
      await target.apply(batch);
      throw new Error('Respons diabaikan (injeksi uji).');
    } }, store);
    await expectRefusal(() => dropAck.commit(income(head.observed.version + 1, true), head.checkpoint!),
      error => error instanceof Error && error.message === 'Respons diabaikan (injeksi uji).', 'Respons hilang');
    const recovered = await adapter.open();
    check(recovered.status === 'verified' && recovered.observed.version === head.observed.version + 1,
      'Readback respons hilang tidak menemukan commit.');
    head = recovered;
    report({ label: diagnosticSteps[index++], passed: true, before, after: reading(head),
      detail: 'Payload berbeda ditolak. Retry identik dan readback sesudah respons diabaikan cocok.' });

    before = reading(head);
    const contention = await race(binding, target, head.checkpoint!);
    head = await adapter.open();
    report({ label: diagnosticSteps[index++], passed: true, before, after: reading(head), detail: contention });

    before = reading(head);
    const verified = await verifyBackup(binding, await adapter.exportBackup(), head.checkpoint!);
    const note = await recovery(google);
    check(verified.tip.version === head.observed.version, 'Versi cadangan tidak cocok.');
    report({ label: diagnosticSteps[index], passed: true, before, after: reading(head), detail: note });
  } catch (error) {
    report({ label: diagnosticSteps[index], passed: false, before,
      detail: error instanceof Error ? error.message : 'Jalankan ulang setelah memeriksa sesi.' });
  }
}
