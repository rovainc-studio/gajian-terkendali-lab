import { describe, expect, it } from 'vitest';
import { projectAdjustmentLedger } from '../engineering/m3_1-native/adjustment-engine';
import { PreviewController } from '../src/native-preview/controller';
import type { TransactionDraft } from '../src/native-preview/controller';
import { attest, canonicalJson, validateArchive, verifyArchive } from '../src/native-preview/alpha/archive';
import type { Archive } from '../src/native-preview/alpha/archive';
import { MemoryAlphaAdapter } from '../src/native-preview/alpha/memory-adapter';
import { readSheetText, sheetTextCell } from '../src/native-preview/alpha/sheet-literals';
import type { StoredAlpha } from '../src/native-preview/alpha/memory-adapter';

const clock = () => new Date('2026-11-30T17:10:00.000Z');
const today = '2026-12-01';
const earlier = '2026-11-29';
const nextDay = '2026-11-30';
const operational = 'rekening-awal';
const style = { name: 'Uji Kebutuhan', icon: 'wallet', color: 'sage', budgetGroup: 'needs' } as const;

function value<T>(result: { ok: true; value: T } | { ok: false; error: unknown }) {
  if (!result.ok) throw new Error('Fixture rejected: ' + JSON.stringify(result.error));
  return result.value;
}

function setup() {
  const controller = new PreviewController(clock);
  controller.setSetupDate('2026-11-28');
  value(controller.addAccount('Tabungan', 'savings'));
  const savings = controller.setup.accounts[1].id;
  controller.setOpening(operational, '100000');
  controller.setOpening(savings, '20000');
  value(controller.confirmSetup(0));
  return { controller, savings };
}

function post(controller: PreviewController, fields: Partial<TransactionDraft> = {}) {
  const draft: TransactionDraft = { kind: 'income', date: earlier, account: operational,
    destination: '', amount: '50000', fee: '', categoryId: 'income-salary', note: 'Catatan sintetis', ...fields };
  const command = { id: controller.newId(), expectedVersion: controller.snapshot.version, draft };
  value(controller.post(command));
  return command;
}

function fixture() {
  const { controller, savings } = setup();
  const income = post(controller);
  post(controller, { kind: 'expense', amount: '10000', categoryId: 'expense-food' });
  const transfer = post(controller, { kind: 'transfer', amount: '40000', fee: '2000', destination: savings,
    categoryId: 'transfer-internal', note: 'Transfer asli' });
  return { controller, savings, transfer, income };
}

function fullHistory() {
  const { controller, savings, income, transfer } = fixture();
  const version = () => controller.snapshot.version;
  value(controller.manageAccount({ kind: 'open', expectedVersion: version(), label: 'Rekening uji', type: 'operational' }));
  value(controller.manageAccount({ kind: 'rename', expectedVersion: version(), id: savings, label: 'Simpanan' }));
  value(controller.manageAccount({ kind: 'visibility', expectedVersion: version(), id: savings, hidden: true }));
  value(controller.manageCategory({ action: 'create', expectedVersion: version(), kind: 'expense', style }));
  const category = controller.snapshot.categories.at(-1)!;
  const expense = controller.transactions.find(row => row.event.kind === 'expense')!;
  const review = value(controller.startTransactionChange(expense.event.id));
  value(controller.changeTransaction(review, 'Kategori dan rekening diperbaiki', {
    ...review.draft, account: savings, categoryId: category.id, amount: '12000', date: nextDay, note: 'Catatan pengganti',
  }));
  value(controller.manageCategory({ action: 'archive', expectedVersion: version(), id: category.id }));
  value(controller.changeTransaction(value(controller.startTransactionChange(income.id)), 'Pemasukan ganda'));
  const adjustment = controller.previewAdjustment({ context: 'running', accountId: operational, effectiveOn: today, observed: '55000' });
  if (!('confirmation' in adjustment)) throw new Error('Adjustment fixture failed.');
  value(controller.adjust(controller.adjustmentCommand(adjustment.expectedVersion, adjustment.confirmation, 'Cocokkan kas uji')));
  return { controller, savings, transfer };
}

async function reopen(stored: StoredAlpha) {
  const controller = new PreviewController(clock);
  await controller.restore(stored);
  return controller;
}

describe('K05 transaction changes', () => {
  it('corrects transfer nominal, accounts, date and fee without modifying either source record', () => {
    const { controller, savings, transfer } = fixture();
    const source = controller.snapshot.events;
    const review = value(controller.startTransactionChange(transfer.id));
    const draft = { ...review.draft, account: savings, destination: operational, amount: '20000', fee: '1000', date: nextDay };
    const corrected = value(controller.changeTransaction(review, 'Perbaiki transfer', draft));
    expect(corrected.status).toBe('applied');
    if (corrected.status !== 'applied') throw new Error('Missing receipt.');
    const replacement = corrected.receipt.references.resultingRecordId!;
    expect(controller.snapshot.events).toEqual(source);
    expect(controller.transactions.find(row => row.event.id === transfer.id)).toMatchObject({
      event: { status: 'cancelled', sent: '40000', fee: '2000' },
      changedBy: { reason: 'Perbaiki transfer', references: { originalRecordId: transfer.id, resultingRecordId: replacement } },
      details: { note: 'Transfer asli' },
    });
    expect(controller.transactions.find(row => row.event.id === replacement)).toMatchObject({
      event: { status: 'posted', sent: '20000', fee: '1000', date: nextDay, account: savings, destination: operational },
      details: { note: 'Transfer asli', feeCategory: { id: 'expense-admin' } },
    });
    expect(value(projectAdjustmentLedger(controller.snapshot, earlier))).toMatchObject({
      balances: { operational: '140000', savings: '20000', tracked: '160000' },
    });
    expect(value(controller.projection)).toMatchObject({
      balances: { operational: '160000', savings: '-1000', tracked: '159000' },
      flows: { externalIncome: '50000', economicExpenses: '11000', transactionFees: '1000' },
      counts: { transactions: 3 }, reconciliation: { difference: '0' },
    });
    expect(value(controller.changeTransaction(review, 'Perbaiki transfer', draft)).status).toBe('replayed');
    expect(controller.changeTransaction(review, 'Perbaiki transfer', { ...draft, note: 'Muatan berbeda' }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });

    const cancel = value(controller.startTransactionChange(replacement));
    expect(value(controller.changeTransaction(cancel, 'Pembatalan pengganti')).status).toBe('applied');
    expect(value(controller.changeTransaction(cancel, 'Pembatalan pengganti')).status).toBe('replayed');
    expect(controller.startTransactionChange(replacement)).toMatchObject({ ok: false, error: { code: 'inactive_record' } });
    expect(controller.startTransactionChange(transfer.id)).toMatchObject({ ok: false, error: { code: 'inactive_record' } });
    expect(controller.changeTransaction(review, 'Pembatalan pengganti')).toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(value(controller.projection)).toMatchObject({
      balances: { operational: '140000', savings: '20000', tracked: '160000' },
      flows: { economicExpenses: '10000', transactionFees: '0' }, counts: { transactions: 2 },
      reconciliation: { difference: '0' },
    });
    expect(controller.snapshot.baseline).toMatchObject({ firstCommittedHistory: { id: source[0].id } });
  });

  it.each([
    [{ date: '2026-11-27' }, 'outside_baseline'],
    [{ date: '2026-12-02' }, 'future'],
    [{ account: 'missing' }, 'unknown_account'],
    [{ destination: operational }, 'same_account'],
    [{ amount: '9007199254740991', fee: '2000' }, 'overflow'],
    [{ categoryId: 'expense-food' }, 'invalid_category'],
  ] as const)('rejects invalid replacement %j atomically', (patch, code) => {
    const { controller, transfer } = fixture();
    const review = value(controller.startTransactionChange(transfer.id));
    const before = controller.exportArchive();
    expect(controller.changeTransaction(review, 'Koreksi uji', { ...review.draft, ...patch }))
      .toMatchObject({ ok: false, error: { code } });
    expect(controller.exportArchive()).toEqual(before);
  });

  it('rejects a stale competing change and keeps first-history lock after cancelling the first post', () => {
    const { controller } = setup();
    const income = post(controller);
    const first = value(controller.startTransactionChange(income.id));
    const other = value(controller.startTransactionChange(income.id));
    value(controller.changeTransaction(first, 'Ganda'));
    expect(controller.changeTransaction(other, 'Perubahan bersaing', { ...other.draft, amount: '1' }))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(value(controller.post(income))).toBe('replayed');
    expect(value(controller.projection)).toMatchObject({ counts: { transactions: 0 }, reconciliation: { difference: '0' } });
    expect(controller.snapshot.baseline).toMatchObject({ firstCommittedHistory: { id: income.id } });
  });
});

describe('Private Alpha stage A archive and storage', () => {
  it('round-trips all mutation kinds, integer strings and Map metadata through a fresh controller', async () => {
    const { controller, savings } = fullHistory();
    const archive = controller.exportArchive();
    expect(new Set(archive.revisions.map(row => row.kind))).toEqual(new Set(['genesis', 'baseline', 'account', 'category', 'post', 'operation']));
    const adapter = new MemoryAlphaAdapter();
    const saved = await adapter.save(archive, null);
    const opened = await reopen(await adapter.open());
    expect(await adapter.open()).toEqual(saved);
    expect(opened.snapshot.transactionDetails).toBeInstanceOf(Map);
    expect(opened.snapshot).toEqual(controller.snapshot);
    expect(opened.transactions).toEqual(controller.transactions);
    expect(opened.exportArchive()).toEqual(archive);
    expect(value(opened.projection)).toMatchObject({
      balances: { operational: '55000', savings: '48000', tracked: '103000' },
      flows: { externalIncome: '0', economicExpenses: '14000', transactionFees: '2000', signedAdjustments: '-3000' },
      reconciliation: { difference: '0' },
    });
    expect(opened.snapshot.accounts.find(row => row.id === savings)?.label).toBe('Simpanan');
    expect(opened.transactions.find(row => row.replacementOf)?.details).toMatchObject({
      note: 'Catatan pengganti', category: { name: style.name, budgetGroup: 'needs' },
    });
  });

  it('rejects missing first/middle/tail revisions, reorder, duplicates, metadata loss, and inconsistent head', async () => {
    const { controller } = fullHistory();
    const archive = controller.exportArchive();
    const witness = await attest(archive);
    const rows = archive.revisions;
    for (const index of [0, 1, Math.floor(rows.length / 2), rows.length - 1]) {
      const missing = { ...archive, revisions: rows.filter((_, position) => position !== index) };
      await expect(verifyArchive(canonicalJson(missing), witness)).rejects.toThrow();
    }
    const reversed = { ...archive, revisions: [...rows].reverse() };
    const duplicate = { ...archive, revisions: [rows[0], rows[0], ...rows.slice(2)] };
    const head = { ...witness, headVersion: witness.headVersion + 1 };
    await expect(verifyArchive(canonicalJson(reversed), witness)).rejects.toThrow();
    await expect(verifyArchive(canonicalJson(duplicate), witness)).rejects.toThrow();
    await expect(verifyArchive(canonicalJson(archive), head)).rejects.toThrow();
    await expect(verifyArchive(canonicalJson(archive), undefined as never)).rejects.toThrow();
    const modified = (transform: (last: { audit: unknown[]; transactionDetails: unknown[] }) => void) => {
      const candidate = structuredClone(archive) as Archive;
      transform(candidate.revisions.at(-1)!.snapshot as { audit: unknown[]; transactionDetails: unknown[] });
      return candidate;
    };
    await expect(verifyArchive(canonicalJson(modified(last => last.transactionDetails.pop())), witness)).rejects.toThrow();
    for (const index of [0, 1, 2]) {
      const missingReceipt = modified(last => { last.audit.splice(index, 1); });
      await expect(attest(missingReceipt)).rejects.toThrow();
    }
    expect(() => validateArchive(modified(last => {
      const details = last.transactionDetails.at(-1) as [string, { note: string }];
      details[1].note = 'Perubahan tidak disahkan';
    }))).toThrow();
    await expect(verifyArchive(canonicalJson(archive) + '\n', witness)).rejects.toThrow();
    await expect(verifyArchive('{broken', witness)).rejects.toThrow(/JSON rusak/);
  });

  it('rejects syntactically valid self-consistent earlier state when the trusted head is later', async () => {
    const { controller } = fixture();
    const adapter = new MemoryAlphaAdapter();
    const before = await adapter.save(controller.exportArchive(), null);
    post(controller, { amount: '1000000001', note: '=1+1 <sintetis>' });
    const latest = await adapter.save(controller.exportArchive(), adapter.head);
    const head = adapter.head!;
    expect(latest.raw).toContain('=1+1 <sintetis>');
    adapter.simulateWorkbookLoss(before.raw);
    await expect(adapter.open()).rejects.toThrow(/kepala|versi/i);
    await expect(adapter.recover(before.raw, head)).rejects.toThrow();
    adapter.simulateWorkbookLoss();
    await expect(adapter.open()).rejects.toThrow();
    expect(await adapter.recover(latest.raw, head)).toEqual(latest);
    expect(value((await reopen(latest)).projection)).toMatchObject({ flows: { externalIncome: '1000050001' } });
  });

  it('simulates lost response, partial attempt and two stale writers without losing committed data', async () => {
    const { controller } = fixture();
    const adapter = new MemoryAlphaAdapter();
    const start = await adapter.save(controller.exportArchive(), null);
    const startHead = adapter.head!;
    const second = await reopen(start);
    const left = post(controller, { amount: '9000' });
    post(second, { amount: '14000' });
    await expect(adapter.save(controller.exportArchive(), startHead, 'before_commit')).rejects.toThrow(/sebelum commit/);
    expect(await adapter.open()).toEqual(start);
    await expect(adapter.save(controller.exportArchive(), startHead, 'after_commit')).rejects.toThrow(/respons hilang/);
    const applied = await adapter.open();
    expect(await adapter.save(controller.exportArchive(), startHead)).toEqual(applied);
    await expect(adapter.save(second.exportArchive(), startHead)).rejects.toThrow(/kepala|payload/i);
    await expect(adapter.save(second.exportArchive(), adapter.head)).rejects.toThrow(/payload/i);
    const opened = await reopen(applied);
    expect(value(opened.post(left))).toBe('replayed');
    expect(opened.post({ ...left, draft: { ...left.draft, note: 'Muatan lain' } })).toMatchObject({
      ok: false, error: { code: 'operation_conflict' },
    });
    const rival = await reopen(applied);
    post(opened, { amount: '100' });
    post(rival, { amount: '200' });
    const competingHead = adapter.head;
    const outcomes = await Promise.allSettled([adapter.save(opened.exportArchive(), competingHead),
      adapter.save(rival.exportArchive(), competingHead)]);
    expect(outcomes.map(row => row.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await adapter.open()).witness.headVersion).toBe(applied.witness.headVersion + 1);
  });
});

describe('Proposed Sheets literal-cell boundary', () => {
  it('round-trips exact integer strings, dates and formula-looking notes as text', () => {
    for (const text of ['0', '-9007199254740991', '2026-12-01', '=1+1', '+1+1', '-1+1', '@TEST', '']) {
      const cell = sheetTextCell(text);
      expect(cell.userEnteredValue).toEqual({ stringValue: text });
      expect(readSheetText(cell)).toBe(text);
    }
    expect(() => readSheetText({ userEnteredValue: { formulaValue: '=1+1' }, formattedValue: '2' })).toThrow();
    expect(() => readSheetText({ userEnteredValue: { numberValue: 1 } })).toThrow();
    expect(() => readSheetText({ formattedValue: '1' })).toThrow();
  });
});
