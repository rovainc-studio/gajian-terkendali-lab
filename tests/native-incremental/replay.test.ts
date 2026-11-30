import { describe, expect, it } from 'vitest';
import { PreviewController } from '../../src/native-preview/controller';
import type { TransactionDraft } from '../../src/native-preview/controller';
import { applyFinanceOperation, reviewAdjustmentRecord } from '../../engineering/m3_1-native/adjustment-engine';
import type { FinanceOperation } from '../../engineering/m3_1-native/adjustment-engine';
import { canonicalJson } from '../../src/native-preview/alpha/archive';
import { DummyWorkbook } from '../../src/native-preview/alpha/incremental/dummy';
import { decodeBook, makeBatch, verifyChain } from '../../src/native-preview/alpha/incremental/sheet';
import type { Entry, Intent } from '../../src/native-preview/alpha/incremental/model';
import { add, at, baseline, binding, fixture, genesis, post, stamp, unwrap } from './fixtures';

async function referenceHistory() {
  const controller = new PreviewController(() => new Date(at));
  const entries: Entry[] = [];
  await add(entries, genesis);
  const capture = async () => {
    const revision = controller.exportArchive().revisions.at(-1)!;
    const head = stamp(revision.id);
    switch (revision.kind) {
      case 'baseline': {
        const p = revision.payload as Extract<Intent, { kind: 'baseline' }>['payload'];
        const accounts = p.accounts.map(({ id, label, type }) => ({ id, label, type }));
        await add(entries, { ...head, kind: revision.kind, payload: { accounts, date: p.date, balances: p.balances } });
        break;
      }
      case 'operation': {
        const p = revision.payload as Extract<Intent, { kind: 'operation' }>['payload'];
        await add(entries, { ...head, kind: revision.kind, payload: { ...p, receipt: controller.snapshot.audit.at(-1)! } });
        break;
      }
      case 'post': {
        const { event, details } = revision.payload as Extract<Intent, { kind: 'post' }>['payload'];
        await add(entries, { ...head, kind: revision.kind, payload: { event, details } });
        break;
      }
      default: await add(entries, { ...head, kind: revision.kind, payload: revision.payload } as Intent);
    }
  };

  controller.setSetupDate('2026-11-01');
  unwrap(controller.addAccount('Tabungan awal', 'savings'));
  const savings = controller.setup.accounts[1].id;
  controller.setOpening('rekening-awal', '-100000');
  controller.setOpening(savings, '1000000');
  unwrap(controller.confirmSetup(0));
  await capture();

  const v = () => controller.snapshot.version;
  async function balance(context: 'opening' | 'running', observed: string) {
    const preview = controller.previewAdjustment({ context, accountId: 'rekening-awal',
      effectiveOn: context === 'opening' ? '2026-11-01' : '2026-11-30', observed });
    if (!('confirmation' in preview)) throw new Error(JSON.stringify(preview));
    unwrap(controller.adjust(controller.adjustmentCommand(preview.expectedVersion, preview.confirmation, 'Revisi uji')));
    await capture();
  }
  await balance('opening', '-120000');
  unwrap(controller.manageAccount({ kind: 'open', expectedVersion: v(), label: 'Tabungan baru', type: 'savings' }));
  await capture();
  unwrap(controller.manageAccount({ kind: 'rename', expectedVersion: v(), id: savings, label: 'Dana cadangan' }));
  await capture();
  unwrap(controller.manageAccount({ kind: 'visibility', expectedVersion: v(), id: savings, hidden: true }));
  await capture();
  unwrap(controller.manageAccount({ kind: 'visibility', expectedVersion: v(), id: savings, hidden: false }));
  await capture();

  const style = { name: 'Kategori uji', icon: 'wallet', color: 'sage', budgetGroup: 'needs' } as const;
  unwrap(controller.manageCategory({ action: 'create', expectedVersion: v(), kind: 'expense', style }));
  await capture();
  const category = controller.snapshot.categories.at(-1)!;
  const record = async (id: string, fields: Partial<TransactionDraft>) => {
    unwrap(controller.post({ id, expectedVersion: v(), draft: { kind: 'income', account: 'rekening-awal',
      destination: '', date: '2026-11-15', amount: '12345678901', fee: '', note: '=1+1 📒',
      categoryId: 'income-salary', ...fields } }));
    await capture();
  };
  await record('inc', {});
  await record('spend', { kind: 'expense', categoryId: category.id, amount: '10000' });
  await record('transfer', { kind: 'transfer', categoryId: 'transfer-internal', destination: savings, amount: '20000', fee: '50' });
  unwrap(controller.manageCategory({ action: 'edit', expectedVersion: v(), id: category.id, style: { ...style, name: 'Nama baru' } }));
  await capture();
  unwrap(controller.manageCategory({ action: 'archive', expectedVersion: v(), id: category.id }));
  await capture();
  const expense = unwrap(controller.startTransactionChange('spend'));
  unwrap(controller.changeTransaction(expense, 'Perbaiki belanja', { ...expense.draft, amount: '12500', note: 'Uji koreksi' }));
  await capture();
  unwrap(controller.manageCategory({ action: 'restore', expectedVersion: v(), id: category.id }));
  await capture();
  const transfer = unwrap(controller.startTransactionChange('transfer'));
  unwrap(controller.changeTransaction(transfer, 'Perbaiki fee dan tanggal', {
    ...transfer.draft, amount: '22000', fee: '100', date: '2026-11-20',
  }));
  await capture();
  const income = unwrap(controller.startTransactionChange('inc'));
  unwrap(controller.changeTransaction(income, 'Batalkan pemasukan uji'));
  await capture();
  await balance('running', '-200000');

  return { controller, entries };
}

describe('financial replay from canonical deltas', () => {
  it('reconstructs baseline, account and category history, transfers, adjustments, corrections and cancellation like layout 1', async () => {
    const { controller, entries } = await referenceHistory();
    const workbook = new DummyWorkbook(binding, entries);
    const opened = await decodeBook(binding, workbook.read(binding));
    expect(opened.snapshot).toEqual(controller.snapshot);
    expect(opened.projection).toEqual(unwrap(controller.projection));
    expect(opened.projection).toMatchObject({ reconciliation: { difference: '0' } });
    const corrected = [...opened.snapshot.transactionDetails.values()].find(details => details.note === 'Uji koreksi');
    expect(corrected?.category).toMatchObject({ name: 'Kategori uji' });
    expect(opened.snapshot.audit.map(entry => entry.reason)).toEqual([
      'Revisi uji', 'Perbaiki belanja', 'Perbaiki fee dan tanggal', 'Batalkan pemasukan uji', 'Revisi uji',
    ]);
  });

  it('retains original balances and audit facts across K05 adjustment correction and cancellation', async () => {
    const { controller, entries } = await referenceHistory();
    let source = controller.snapshot;
    async function record(operationId: string, payload: FinanceOperation['payload']) {
      const head = stamp(operationId);
      const command = { operationId, actorId: head.actorId, expectedVersion: source.version, recordedAt: at,
        reason: 'K05 penyesuaian sintetis', payload };
      const result = unwrap(applyFinanceOperation(source, command));
      if (result.status !== 'applied') throw new Error('Fixture audit gagal.');
      source = { ...source, ...result.snapshot };
      await add(entries, { ...head, kind: 'operation', payload: { command, receipt: result.receipt } });
      return result.receipt;
    }
    const originalId = source.audit.find(entry => entry.payload.kind === 'reconcile_balance')!.references.resultingRecordId!;
    const before = source.events;
    const review = unwrap(reviewAdjustmentRecord(source, originalId));
    const replacementDelta = (BigInt(review.target.delta) + 1n).toString();
    const correction = await record('correction-adjustment', { kind: 'correct_adjustment',
      target: review.target, replacementDelta });
    const current = unwrap(reviewAdjustmentRecord(source, correction.references.resultingRecordId!));
    await record('cancel-adjustment', { kind: 'cancel_adjustment', target: current.target });
    const reopened = await verifyChain(binding, entries);
    expect(reopened.snapshot).toEqual(source);
    expect(reopened.snapshot.events).toEqual(before);
    expect(reopened.snapshot.audit.slice(-2).map(row => row.payload.kind)).toEqual(['correct_adjustment', 'cancel_adjustment']);
  });

  it('fails closed on a newly rehashed post with counterfeit historical category or invalid audit receipt', async () => {
    const { entries } = await referenceHistory();
    const spendIndex = entries.findIndex(row => row.intent.id === 'spend');
    const spend = entries[spendIndex].intent as Extract<Intent, { kind: 'post' }>;
    const forged = entries.slice(0, spendIndex);
    await add(forged, { ...spend, payload: { ...spend.payload, details: { ...spend.payload.details,
      category: { ...spend.payload.details.category, name: 'Fakta palsu' },
    } } });
    await expect(verifyChain(binding, forged)).rejects.toThrow('kategori historis');
    const index = entries.findIndex(row => row.intent.kind === 'operation');
    const audit = entries[index].intent as Extract<Intent, { kind: 'operation' }>;
    const invalid = entries.slice(0, index);
    await add(invalid, { ...audit, payload: { ...audit.payload, receipt: { ...audit.payload.receipt, reason: 'Palsu' } } });
    await expect(verifyChain(binding, invalid)).rejects.toThrow('Receipt');
  });

  it('rejects a backdated posting whose intermediate historical close overflows even if the final balance fits', async () => {
    const base = baseline as Extract<Intent, { kind: 'baseline' }>;
    const entries: Entry[] = [];
    await add(entries, genesis);
    await add(entries, { ...base, payload: { ...base.payload,
      balances: [{ accountId: 'ops', amount: '9007199254740891' }, { accountId: 'save', amount: '0' }] } });
    await add(entries, post(2)); // Expense on November 15, so the final head would still fit.
    const earlier = post(1);
    await add(entries, { ...earlier, recordedAt: post(3).recordedAt, payload: { ...earlier.payload, event: {
      kind: 'income', status: 'posted', id: earlier.id, account: 'ops', date: '2026-11-01', amount: '200',
    } } });
    await expect(verifyChain(binding, entries)).rejects.toThrow('Saldo harian');
  });

  it('rejects duplicate operation IDs, numeric rupiah, missing baseline, and out-of-scope dates after hashing', async () => {
    const entries = await fixture(2);
    await add(entries, post(1, true));
    await expect(verifyChain(binding, entries)).rejects.toThrow('ID operasi');
    const numeric = post(1);
    Reflect.set(numeric.payload.event, 'amount', 1234);
    const prefix = await fixture();
    await add(prefix, numeric);
    await expect(verifyChain(binding, prefix)).rejects.toThrow('Posting');
    const other = await fixture();
    const future = post(2);
    Reflect.set(future.payload.event, 'date', '2026-10-31');
    await add(other, future);
    await expect(verifyChain(binding, other)).rejects.toThrow('Posting');
    const draft: Entry[] = [];
    await add(draft, genesis);
    await add(draft, post(1));
    await expect(verifyChain(binding, draft)).rejects.toThrow('Baseline');
  });

  it('keeps Unicode codepoints intact when chunking cell payloads and bounds batch bytes', async () => {
    const template = post(1);
    const prefix = canonicalJson(template).indexOf('=1+1');
    const large = { ...template, payload: { ...template.payload, details: { ...template.payload.details,
      note: 'a'.repeat(20_000 - prefix - 1) + '📒' } } };
    const entries = await fixture();
    const row = await add(entries, large);
    const batch = makeBatch(row);
    const fragments = batch.requests[1].appendCells.rows.map(cells => cells.values[2].userEnteredValue.stringValue);
    expect(fragments[0]).toHaveLength(19_999);
    expect(fragments[1].startsWith('📒')).toBe(true);
    expect(fragments.join('')).toBe(canonicalJson(large));
    const huge = { ...large, payload: { ...large.payload, details: { ...large.payload.details, note: '🔢'.repeat(600_000) } } };
    expect(() => makeBatch({ ...row, intent: huge })).toThrow('terlalu besar');
  });
});
