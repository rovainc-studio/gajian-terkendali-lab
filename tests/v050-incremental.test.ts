import { describe, expect, it } from 'vitest';
import { projectAdjustmentLedger } from '../engineering/m3_1-native/adjustment-engine';
import { debtPosition } from '../engineering/m3_1-native/debt-plan';
import { allocate, budgetTotals } from '../engineering/m3_1-native/payday-plan';
import { canonicalJson } from '../src/native-preview/alpha/archive';
import { MemoryCheckpointStore } from '../src/native-preview/alpha/incremental/checkpoint';
import { DummyWorkbook } from '../src/native-preview/alpha/incremental/dummy';
import { row } from '../src/native-preview/alpha/incremental/sheet';
import { seed } from '../src/native-preview/alpha/connected/fixture';
import { captureNative } from '../src/v050/native-intent';
import { applyReviewChange, decodeReview, reviewBatch, sealReview } from '../src/v050/incremental-format';
import type { ReviewChange } from '../src/v050/incremental-format';
import { inspectLayout2ReadOnly, newReviewWorkbook, ReviewIncremental, verifyReviewBackup } from '../src/v050/incremental-mock';
import { controllerFor, effective, planningFacts, recordedAt } from '../src/v050/notebook';
import type { Action, Workspace } from '../src/v050/notebook';
import { binding as oldBinding, fixture as oldFixture } from './native-incremental/fixtures';

const binding = { fileId: 'review-layout-3-fixture', datasetId: 'review-layout-3' };
const account = 'rekening-dummy';
const actorId = 'aktor-sintetis';
const known = { principal: '80000', interest: '10000', admin: '5000', penalty: '5000' };
const change = (id: string, action: Action, reason = 'Bukti sintetis') => ({ id, actorId, recordedAt, reason, action });
const cycle = change('hari-gajian', { kind: 'cycle', day: 31, estimate: '100001' });
const debt = { id: 'utang-a', name: 'Utang contoh', principal: '400000', openedOn: '2025-12-01', firstDue: '2025-12-31',
  hidden: true, installments: 4, monthly: '100000' };
const registration = change('daftarkan-a', { kind: 'register', debt });
const payment = change('debit-a', { kind: 'pay', debtId: debt.id, date: '2026-01-02', account,
  debit: '100000', due: '2026-01-31', split: null });
const position = (state: Workspace) => debtPosition(state.debts[0], effective(state.native), state.prior, state.links, state.native.today);
function tracked(state: Workspace) {
  const p = projectAdjustmentLedger(state.native);
  if (!p.ok || p.value.cashStatus !== 'confirmed') throw new Error('Kas belum terkonfirmasi');
  expect(p.value.reconciliation.difference).toBe('0');
  return p.value.balances.tracked;
}

async function setup() {
  const { target, witness } = await newReviewWorkbook(binding, seed);
  const local = new MemoryCheckpointStore();
  const client = new ReviewIncremental(target, local);
  expect((await client.open()).status).toBe('unpaired');
  await client.pair(witness);
  async function append(change: ReviewChange) {
    const { observed } = await client.open();
    const opened = await client.commit(change, observed);
    expect(opened.status).toBe('verified');
    return opened;
  }
  return { target, witness, client, local, append };
}

describe('Persiapan layout review', () => {
  it('can inspect valid layout 2 read-only, refuses it as a review file, and rechecks file and owner', async () => {
    const entries = await oldFixture(2);
    const legacy = new DummyWorkbook(oldBinding, entries);
    const book = legacy.read(oldBinding);
    expect((await inspectLayout2ReadOnly(oldBinding, book)).status).toBe('unpaired-layout-2-read-only');
    const { version, digest } = entries.at(-1)!;
    expect((await inspectLayout2ReadOnly(oldBinding, book, { ...oldBinding, version, digest })).status).toBe('verified-layout-2-read-only');
    await expect(decodeReview(oldBinding, book)).rejects.toThrow(/layout 2/i);
    const { client, target, witness } = await setup();
    expect(() => target.read({ ...binding, datasetId: 'berbeda' })).toThrow(/terikat/);
    target.simulateOwnership(false);
    await expect(client.commit(cycle, witness)).rejects.toThrow(/Kepemilikan/);
  });

  it('keeps pending across adapter instances and retries only the exact intent after either timeout', async () => {
    const { target, client, local, witness } = await setup();
    await expect(client.commit(cycle, witness, 'before')).rejects.toThrow(/sebelum/);
    expect(local.read()?.pending?.id).toBe(cycle.id);
    const reloaded = new ReviewIncremental(target, local);
    expect((await reloaded.open()).status).toBe('unresolved-before-commit');
    await expect(reloaded.commit({ ...cycle, action: { kind: 'cycle', day: 30, estimate: null } }, witness)).rejects.toThrow(/Retry/);
    const retry = await reloaded.commit(cycle, witness);
    expect(retry.workspace.estimateHistory).toEqual([{ version: 2, from: '2026-01-02', amount: '100001' }]);
    await expect(reloaded.commit(registration, retry.observed, 'after')).rejects.toThrow(/sesudah/);
    expect(local.read()?.pending?.id).toBe(registration.id);
    const readback = await new ReviewIncremental(target, local).commit(registration, retry.observed);
    expect(readback.workspace.debts).toEqual([debt]);
    expect(local.read()?.pending).toBeUndefined();
    expect(tracked(readback.workspace)).toBe('-50000');
  });

  it('rejects duplicate/stale guards atomically and requires conflict review on another device', async () => {
    const { target, client, witness } = await setup();
    const rival = new ReviewIncremental(target, new MemoryCheckpointStore());
    await rival.pair(witness);
    await expect(client.commit(cycle, witness, 'before')).rejects.toThrow(/sebelum/);
    const winning = { ...cycle, id: 'jadwal-perangkat-b', action: { kind: 'cycle', day: 28, estimate: null } as const };
    const written = await rival.commit(winning, witness);
    const unchanged = target.read(binding);
    const verified = await decodeReview(binding, unchanged);
    expect(() => target.apply(reviewBatch(verified.entries.at(-1)!), binding)).toThrow(/Guard/);
    expect(target.read(binding)).toEqual(unchanged);
    const stale = await client.open();
    expect(stale.status).toBe('conflict-review');
    await expect(client.commit(cycle, witness)).rejects.toThrow(/Head berubah/);
    await expect(client.acceptConflict(witness)).rejects.toThrow(/berubah/);
    expect((await client.acceptConflict(written.observed)).workspace.payday[0].day).toBe(28);
  });

  it('rejects backup rollback, cell formulas, layout/binding mismatch, and a resent chain detached from its witness', async () => {
    const { target, client, append, witness } = await setup();
    const previousBook = target.read(binding);
    const previousBackup = await client.exportBackup();
    const later = await append(cycle);
    const raw = await client.exportBackup();
    expect(raw).not.toContain('"snapshot"');
    expect((await verifyReviewBackup(binding, raw, later.observed)).workspace.estimate).toBe('100001');
    await expect(verifyReviewBackup(binding, previousBackup, later.observed)).rejects.toThrow(/Rollback/);
    await expect(verifyReviewBackup(binding, raw.replace('100001', '100002'), later.observed)).rejects.toThrow(/Digest/);
    await expect(verifyReviewBackup({ ...binding, datasetId: 'other' }, raw, later.observed)).rejects.toThrow(/layout lain/);
    await expect(verifyReviewBackup(binding, raw, witness)).rejects.toThrow(/head tepercaya/);
    target.simulateEdit(book => ({ ...book, facts: [...book.facts.slice(0, -1), {
      values: [...row(['2', '0']).values, { userEnteredValue: { formulaValue: '=1+1' } }],
    }] } as unknown as typeof book));
    await expect(client.open()).rejects.toThrow(/Sel formula/i);
    target.simulateEdit(() => previousBook);
    await expect(client.open()).rejects.toThrow(/Rollback/);
  });

  it('rejects a resealed audit receipt differing from the engine', async () => {
    const { target, append } = await setup();
    const registered = await append(registration);
    const posted = await append(payment);
    expect(tracked(registered.workspace)).toBe('-50000');
    const action: Action = { kind: 'allocate', debtId: debt.id, paymentId: payment.id, reason: 'Bukti sintetis', split: known };
    const requested = change('konfirmasi-bukti', action);
    const { receipt } = applyReviewChange(posted.workspace, requested);
    expect(receipt).toBeDefined();
    const forged = await sealReview(binding, posted.observed, { ...requested, kind: 'change',
      expectedVersion: posted.observed.version, receipt: { ...receipt!, reason: 'Diubah' } });
    target.apply(reviewBatch(forged), binding);
    await expect(decodeReview(binding, target.read(binding))).rejects.toThrow(/Receipt/);
  });

  it('replays category history, exact Native fees and K05 correction/cancellation through typed intents', async () => {
    const { append, client } = await setup();
    let { workspace } = await append(cycle);
    const run = async (fn: (c: ReturnType<typeof controllerFor>) => { ok: boolean }, reason?: string) => {
      const c = controllerFor(workspace.native);
      expect(fn(c).ok).toBe(true);
      const command = captureNative(c);
      workspace = (await append(change(command.id, { kind: 'native', command }, reason))).workspace;
    };
    await run(c => c.manageCategory({ action: 'edit', id: 'expense-food', expectedVersion: c.snapshot.version,
      style: { ...c.snapshot.categories.find(category => category.id === 'expense-food')!, budgetGroup: 'needs' } }));
    await run(c => c.post({ id: 'pengeluaran-a', expectedVersion: c.snapshot.version, draft: { kind: 'expense',
      date: '2026-01-02', account, destination: '', categoryId: 'expense-food', note: '=1+1', amount: '10000', fee: '500' } }));
    const debited = tracked(workspace);
    expect(debited).toBe('-60500');
    expect(planningFacts(workspace).actual).toMatchObject({ needs: '10000', unmapped: '500' });
    await run(c => c.manageCategory({ action: 'edit', id: 'expense-food', expectedVersion: c.snapshot.version,
      style: { ...c.snapshot.categories.find(category => category.id === 'expense-food')!, budgetGroup: 'wants' } }));
    expect(planningFacts(workspace).actual?.needs).toBe('10000');
    await run(c => {
      const review = c.startTransactionChange('pengeluaran-a');
      if (!review.ok) throw Error('Target');
      return c.changeTransaction(review.value, 'Koreksi dummy', { ...review.value.draft, amount: '15000', fee: '2500' });
    }, 'Koreksi dummy');
    expect(tracked(workspace)).toBe('-67500');
    expect(planningFacts(workspace).actual).toMatchObject({ needs: '15000', wants: '0', unmapped: '2500' });
    await run(c => {
      const replacement = c.transactions.find(row => row.replacementOf)!;
      const review = c.startTransactionChange(replacement.event.id);
      if (!review.ok) throw Error('Target pengganti');
      return c.changeTransaction(review.value, 'Batal dummy');
    }, 'Batal dummy');
    expect(tracked(workspace)).toBe('-50000');
    await run(c => {
      const preview = c.previewAdjustment({ accountId: account, effectiveOn: c.snapshot.today, observed: '-45000', context: 'running' });
      if (!('confirmation' in preview)) throw Error('Preview penyesuaian');
      return c.adjust(c.adjustmentCommand(c.snapshot.version, preview.confirmation, 'Rekonsiliasi dummy'));
    }, 'Rekonsiliasi dummy');
    expect(tracked(workspace)).toBe('-45000');
    const raw = await client.exportBackup();
    expect(raw).toContain('"reason":"Batal dummy"');
    expect(raw).toContain('"note":"=1+1"');
    expect(raw).not.toContain('"snapshot"');
  });

  it('requires explicit overage and retains historical plan versions and estimate values', async () => {
    const { append } = await setup();
    const initial = await append(cycle);
    const over: Action = { kind: 'budget', preset: 'manual', includeExtra: false, shares: ['40000', '50000', '60000'] };
    expect(budgetTotals('100001', over.shares!)).toEqual({ allocated: '150000', deficit: '49999', remaining: null });
    await expect(append(change('defisit', over))).rejects.toThrow(/Konfirmasi defisit/);
    await append(change('defisit', { ...over, overageAcknowledged: true }));
    const edited = await append(change('estimasi', { kind: 'cycle', day: 30, estimate: '500000' }));
    expect(edited.workspace.estimateHistory.map(entry => entry.amount)).toEqual(['100001', '500000']);
    expect(planningFacts(edited.workspace).plan?.basis.total).toBe('100001');
    const final = await append(change('budget-preset', { kind: 'budget', preset: '60/25/15', includeExtra: false }));
    expect(final.workspace.plans.map(plan => plan.overageAcknowledged)).toEqual([true, false]);
    expect(tracked(final.workspace)).toBe(tracked(initial.workspace));
    for (const preset of ['50/30/20', '60/25/15', '70/20/10'] as const) {
      expect(budgetTotals('7', allocate('7', preset))).toEqual({ allocated: '7', deficit: null, remaining: '0' });
    }
  });

  it('requires allocated principal/interest and explicit schedule links, without treating fees or history as cash', async () => {
    const { append } = await setup();
    await append(cycle);
    await append(registration);
    const historical = await append(change('bukti-lama', { kind: 'history', payment: { id: 'bukti', debtId: debt.id,
      date: '2025-12-30', debit: '100000', split: known } }));
    expect(position(historical.workspace).scheduled[0].status).toBe('late');
    const evidence = await append(change('taut-lama', { kind: 'link', debtId: debt.id, paymentId: 'bukti', due: '2025-12-31' }));
    expect(position(evidence.workspace).scheduled[0]).toMatchObject({ status: 'partial', fulfilled: '90000' });
    expect(tracked(evidence.workspace)).toBe('-50000');
    const debit = await append(payment);
    expect(position(debit.workspace).scheduled[1]).toMatchObject({ status: 'unknown', pending: true, fulfilled: '0' });
    expect(position(debit.workspace).remaining).toBeNull();
    expect(tracked(debit.workspace)).toBe('-150000');
    const corrected = await append(change('bagi', { kind: 'allocate', debtId: debt.id, paymentId: payment.id,
      split: known, reason: 'Bukti sintetis' }));
    expect(position(corrected.workspace).scheduled[1]).toMatchObject({ status: 'partial', fulfilled: '90000' });
    expect(position(corrected.workspace).remaining).toBe('240000');
    const full = await append(change('bagi-ulang', { kind: 'allocate', debtId: debt.id, paymentId: payment.id,
      split: { ...known, interest: '20000', admin: '0', penalty: '0' }, reason: 'Bukti sintetis' }));
    expect(position(full.workspace).scheduled[1].status).toBe('covered');
    const cancelled = effective(full.workspace.native).map(event =>
      event.id === payment.id ? { ...event, status: 'cancelled' as const } : event);
    expect(debtPosition(debt, cancelled, full.workspace.prior, full.workspace.links, '2026-01-02').scheduled[1].status).toBe('planned');
    const unlinked = await append(change('lepas-taut', { kind: 'link', debtId: debt.id, paymentId: payment.id, due: null }));
    expect(position(unlinked.workspace).scheduled[1].status).toBe('planned');
    expect(tracked(unlinked.workspace)).toBe('-150000');
    expect(canonicalJson(unlinked.workspace.native.audit).match(/confirm_allocation/g)).toHaveLength(2);
  });
});
