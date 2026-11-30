import { describe, expect, it } from 'vitest';
import { projectAdjustmentLedger } from '../engineering/m3_1-native/adjustment-engine';
import { defaultCategory } from '../src/native-preview/categories';
import { PreviewController } from '../src/native-preview/controller';
import type { TransactionDraft } from '../src/native-preview/controller';

const today = '2026-11-30'; // Still Sunday UTC.
const baseline = '2026-11-28';
const operational = 'rekening-awal';
const now = () => new Date('2026-11-29T17:05:00.000Z');
const baseDraft: TransactionDraft = {
  kind: 'income', account: operational, date: today, destination: '', amount: '50000', fee: '', categoryId: defaultCategory('income'), note: '',
};

function openFixture(controller = new PreviewController(now)) {
  controller.setSetupDate(baseline);
  expect(controller.addAccount('Tabungan', 'savings').ok).toBe(true);
  const savings = controller.setup.accounts[1].id;
  controller.setOpening(operational, '100000');
  controller.setOpening(savings, '20000');
  expect(controller.confirmSetup(controller.snapshot.version).ok).toBe(true);
  return { controller, savings };
}

function post(controller: PreviewController, change: Partial<TransactionDraft> = {}) {
  return controller.post({
    id: controller.newId(), expectedVersion: controller.snapshot.version, draft: { ...baseDraft, categoryId: defaultCategory(change.kind ?? baseDraft.kind), ...change },
  });
}

function bookFixture() {
  const { controller, savings } = openFixture();
  expect(post(controller).ok).toBe(true);
  expect(post(controller, { kind: 'expense', amount: '30000' }).ok).toBe(true);
  expect(post(controller, { kind: 'transfer', amount: '40000', destination: savings, fee: '2000' }).ok).toBe(true);
  return { controller, savings };
}

function confirmed(controller: PreviewController) {
  const result = controller.projection;
  if (!result.ok || result.value.cashStatus !== 'confirmed') throw new Error('Saldo belum terkonfirmasi');
  return result.value;
}

function review(controller: PreviewController, context: 'running' | 'opening', observed: string) {
  const preview = controller.previewAdjustment({
    context, accountId: operational, observed, effectiveOn: context === 'opening' ? baseline : today,
  });
  if (!('confirmation' in preview)) throw new Error(preview.issues[0]?.code);
  return controller.adjustmentCommand(preview.expectedVersion, preview.confirmation, 'Selisih contoh');
}

describe('Native Finance Preview controller', () => {
  it('keeps blank openings missing and supports exact zero and signed IDR at business dates', () => {
    const controller = new PreviewController(now);
    expect(controller.setup.date).toBe(today);
    expect(controller.projection).toMatchObject({ ok: true, value: { cashStatus: 'missing' } });
    expect(controller.confirmSetup(0)).toMatchObject({ ok: false, error: { code: 'missing' } });
    expect(controller.setup.openings[operational]).toBeUndefined();

    controller.setOpening(operational, '0');
    expect(controller.confirmSetup(0).ok).toBe(true);
    expect(confirmed(controller).balances.tracked).toBe('0');
    expect(controller.confirmSetup(0)).toMatchObject({ ok: false, error: { code: 'stale_version' } });

    controller.reset();
    controller.setOpening(operational, '-9.007.199.254.740.991');
    expect(controller.confirmSetup(controller.snapshot.version).ok).toBe(true);
    expect(confirmed(controller).balances.tracked).toBe('-9007199254740991');
  });

  it('applies the 50 account limit and keeps the draft after a rejected addition', () => {
    const controller = new PreviewController(now);
    for (let index = 1; index < 50; index++) {
      expect(controller.addAccount('Rekening ' + index, 'savings').ok).toBe(true);
    }
    expect(controller.addAccount('Rekening 51', 'savings')).toMatchObject({ ok: false, error: { code: 'active_limit' } });
    expect(controller.setup.accounts).toHaveLength(50);
    for (const account of controller.setup.accounts) controller.setOpening(account.id, '0');
    expect(controller.confirmSetup(0).ok).toBe(true);
    expect(confirmed(controller).balances.accounts).toHaveLength(50);
  });

  it.each([['1,50', 'invalid_format'], ['9007199254740992', 'overflow']])(
    'rejects setup amount %s and retains the draft', (amount, code) => {
      const controller = new PreviewController(now);
      controller.setOpening(operational, amount);
      expect(controller.confirmSetup(0)).toMatchObject({ ok: false, error: { code } });
      expect(controller.setup.openings[operational]).toBe(amount);
      expect(controller.snapshot.version).toBe(0);
    },
  );

  it('publishes the independent cash fixture and locks committed history', () => {
    const { controller } = bookFixture();
    expect(confirmed(controller)).toMatchObject({
      balances: { operational: '78000', savings: '60000', tracked: '138000' },
      flows: { externalIncome: '50000', economicExpenses: '32000', signedAdjustments: '0' },
      reconciliation: { byAccount: '138000', byExternalCash: '138000', difference: '0' },
    });
    expect(controller.snapshot.baseline).toMatchObject({ firstCommittedHistory: { id: controller.snapshot.events[0].id } });
    expect(controller.previewAdjustment({ context: 'opening', accountId: operational, observed: '1', effectiveOn: baseline }))
      .toMatchObject({ status: 'review_context' });
  });

  it.each([
    [{ amount: '1.2' }, 'invalid_format'],
    [{ amount: '9007199254740992' }, 'overflow'],
    [{ kind: 'expense', amount: '9007199254740991', fee: '1' }, 'overflow'],
    [{ kind: 'transfer', destination: operational }, 'same_account'],
    [{ account: 'absent' }, 'unknown_account'],
    [{ date: '2026-11-27' }, 'outside_baseline'],
    [{ date: '2026-12-01' }, 'future'],
  ] as const)('rejects %j with %s without publishing any part', (change, code) => {
    const { controller } = openFixture();
    const before = controller.snapshot;
    expect(post(controller, change)).toMatchObject({ ok: false, error: { code } });
    expect(controller.snapshot).toEqual(before);
    expect(confirmed(controller).balances.tracked).toBe('120000');
  });

  it('keeps partial-cash and invalid sources from publishing official amounts', () => {
    const { controller } = bookFixture();
    const snapshot = controller.snapshot;
    const partial = projectAdjustmentLedger({ ...snapshot, historyCoverage: 'partial' });
    expect(partial).toMatchObject({ ok: true, value: { cashStatus: 'partial' } });
    if (partial.ok) expect(partial.value).not.toHaveProperty('balances');
    const invalid = projectAdjustmentLedger({ ...snapshot, events: [...snapshot.events, snapshot.events[0]] });
    expect(invalid).toMatchObject({ ok: false, error: { code: 'duplicate_id' } });
  });

  it('applies a running adjustment once and reproduces totals by replaying source and audit', () => {
    const { controller } = bookFixture();
    const command = review(controller, 'running', '75000');
    expect(command.payload.delta).toBe('-3000');
    expect(controller.adjust(command)).toMatchObject({
      ok: true, value: { status: 'applied', receipt: { reason: 'Selisih contoh', recordedAt: now().toISOString() } },
    });
    const after = controller.snapshot;
    expect(controller.adjust(command)).toMatchObject({ ok: true, value: { status: 'replayed' } });
    expect(controller.adjust({ ...command, reason: 'Alasan lain' }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(controller.snapshot).toEqual(after);
    expect(confirmed(controller)).toMatchObject({
      balances: { operational: '75000', savings: '60000', tracked: '135000' },
      flows: { externalIncome: '50000', economicExpenses: '32000', signedAdjustments: '-3000' },
    });
    expect(projectAdjustmentLedger({ ...after, events: [...after.events], audit: [...after.audit] }))
      .toEqual(controller.projection);
  });

  it('revises an opening before history and rejects a stale reviewed version after a post', () => {
    const { controller } = openFixture();
    const revised = review(controller, 'opening', '110000');
    expect(controller.adjust(revised)).toMatchObject({
      ok: true, value: { status: 'applied', receipt: { payload: { kind: 'revise_opening', delta: '10000' } } },
    });
    expect(confirmed(controller).balances.tracked).toBe('130000');
    const stale = review(controller, 'opening', '115000');
    expect(post(controller).ok).toBe(true);
    const after = controller.snapshot;
    expect(controller.adjust(stale)).toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(controller.snapshot).toEqual(after);
  });

  it('does not mutate for equal balances, unconfirmed previews or a failed candidate', () => {
    const { controller } = bookFixture();
    const before = controller.snapshot;
    expect(controller.adjust(review(controller, 'running', '78000'))).toMatchObject({
      ok: true, value: { status: 'already_matches' },
    });
    const command = review(controller, 'running', '75000');
    expect(controller.adjust({ ...command, reason: ' ' })).toMatchObject({ ok: false });
    expect(controller.adjust({ ...command, payload: { ...command.payload, recorded: '77000', delta: '-2000' } }))
      .toMatchObject({ ok: false, error: { code: 'stale_preview' } });
    expect(controller.snapshot).toEqual(before);
  });

  it('keeps a backdated adjustment separate from an expense and its fee', () => {
    const { controller } = openFixture();
    expect(post(controller, { kind: 'expense', date: baseline, amount: '5000', fee: '1000' }).ok).toBe(true);
    expect(post(controller).ok).toBe(true);
    const preview = controller.previewAdjustment({ context: 'running', accountId: operational,
      observed: '90000', effectiveOn: baseline });
    expect(preview).toMatchObject({
      status: 'dated_reconciliation', delta: '-4000', warnings: ['backdated'],
      totals: {
        effective: { before: { tracked: '114000' }, after: { tracked: '110000' } },
        latest: { before: { tracked: '164000' }, after: { tracked: '160000' } },
      },
    });
    if (!('confirmation' in preview)) throw new Error('Pratinjau belum terkonfirmasi');
    const command = controller.adjustmentCommand(preview.expectedVersion, preview.confirmation, 'Selisih pada tanggal awal');
    expect(controller.adjust(command).ok).toBe(true);
    expect(confirmed(controller)).toMatchObject({
      balances: { tracked: '160000' },
      flows: { externalIncome: '50000', economicExpenses: '6000', signedAdjustments: '-4000' },
    });
  });

  it('deduplicates a transaction retry, rejects reuse or stale version, and separates reset versions', () => {
    const { controller } = openFixture();
    const { version } = controller.snapshot;
    const command = { id: controller.newId(), expectedVersion: version, draft: baseDraft };
    expect(controller.post(command)).toMatchObject({ ok: true, value: 'applied' });
    expect(controller.post(command)).toMatchObject({ ok: true, value: 'replayed' });
    expect(controller.post({ ...command, draft: { ...baseDraft, amount: '1' } }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(controller.post({ ...command, id: controller.newId() }))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(controller.snapshot.events).toHaveLength(1);
    controller.reset();
    expect(controller.post(command)).toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(controller.snapshot.events).toHaveLength(0);
    expect(controller.snapshot.audit).toHaveLength(0);
    expect(controller.setup.accounts).toHaveLength(1);
  });
});

describe('Account management in the confirmed preview', () => {
  it('rejects opening on the baseline day and admits it after Jakarta midnight', () => {
    let instant = '2026-11-29T16:59:00.000Z';
    const controller = new PreviewController(() => new Date(instant));
    const command = { kind: 'open', label: 'Harian', type: 'operational' } as const;
    expect(controller.manageAccount({ ...command, expectedVersion: 0 })).toMatchObject({ ok: false, error: { code: 'missing' } });
    controller.setOpening(operational, '100000');
    expect(controller.confirmSetup(0).ok).toBe(true);
    const before = controller.snapshot;
    const requested = { ...command, expectedVersion: before.version };
    expect(controller.accountOpening.earliest).toEqual({ ok: true, value: today });
    expect(controller.manageAccount(requested)).toMatchObject({ ok: false, error: { code: 'invalid_date_range', field: 'openedOn' } });
    expect(controller.snapshot).toEqual(before);

    instant = '2026-11-29T17:00:00.000Z';
    expect(controller.manageAccount(requested).ok).toBe(true);
    const after = controller.snapshot;
    const opened = after.accounts.find(account => account.label === 'Harian')!;
    expect(opened).toMatchObject({ openedOn: today, type: 'operational' });
    expect(after.baseline).toMatchObject({
      date: before.baseline.date, initialBalances: [{ accountId: operational, amount: '100000' }],
      laterOpenings: [{ accountId: opened.id, amount: '0' }],
      accountOpeningVersions: [{ accountId: opened.id, openedOn: today }],
      firstCommittedHistory: null,
    });
    if (before.baseline.status !== 'confirmed' || after.baseline.status !== 'confirmed') throw new Error('Expected confirmation');
    expect(after.baseline.confirmation).toEqual(before.baseline.confirmation);
    expect(after.events).toEqual([]);
    expect(after.audit).toEqual([]);
    expect(confirmed(controller).balances.tracked).toBe('100000');
    expect(controller.transactionAccounts(before.baseline.date).some(row => row.account.id === opened.id)).toBe(false);
    expect(controller.previewAdjustment({ context: 'running', accountId: opened.id, observed: '0', effectiveOn: today }))
      .toMatchObject({ status: 'already_matches', recorded: '0' });
  });

  it('rejects duplicate or blank labels and stale management without partial writes', () => {
    const { controller, savings } = openFixture();
    const before = controller.snapshot;
    const expectedVersion = before.version;
    expect(controller.manageAccount({ kind: 'open', expectedVersion, label: ' ', type: 'operational' }))
      .toMatchObject({ ok: false, error: { code: 'invalid_label' } });
    expect(controller.manageAccount({ kind: 'open', expectedVersion, label: '  tAbUnGaN ', type: 'operational' }))
      .toMatchObject({ ok: false, error: { code: 'duplicate_label' } });
    expect(controller.manageAccount({ kind: 'rename', expectedVersion, id: savings, label: 'Operasional' }))
      .toMatchObject({ ok: false, error: { code: 'duplicate_label' } });
    expect(controller.snapshot).toEqual(before);
    expect(controller.manageAccount({ kind: 'rename', expectedVersion, id: savings, label: 'Cadangan' }).ok).toBe(true);
    const renamed = controller.snapshot;
    expect(controller.manageAccount({ kind: 'visibility', expectedVersion, id: savings, hidden: true }))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(controller.manageAccount({ kind: 'open', expectedVersion, label: 'Bertabrakan', type: 'savings' }))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(controller.snapshot).toEqual(renamed);
  });

  it('counts hidden accounts toward the post-setup 50-account cap', () => {
    const controller = new PreviewController(now);
    controller.setSetupDate(baseline);
    for (let index = 1; index < 49; index++) {
      expect(controller.addAccount('Contoh ' + index, 'savings').ok).toBe(true);
    }
    for (const account of controller.setup.accounts) controller.setOpening(account.id, '0');
    expect(controller.confirmSetup(0).ok).toBe(true);
    expect(controller.manageAccount({ kind: 'visibility', id: operational, hidden: true, expectedVersion: controller.snapshot.version }).ok).toBe(true);
    expect(controller.manageAccount({ kind: 'open', label: 'Rekening 50', type: 'operational', expectedVersion: controller.snapshot.version }).ok).toBe(true);
    const before = controller.snapshot;
    expect(controller.registry).toMatchObject({ ok: true, value: { activeCount: 50 } });
    expect(controller.manageAccount({ kind: 'open', label: 'Rekening 51', type: 'savings', expectedVersion: before.version }))
      .toMatchObject({ ok: false, error: { code: 'active_limit' } });
    expect(controller.snapshot).toEqual(before);
    expect(confirmed(controller).balances.tracked).toBe('0');
  });

  it('keeps IDs, source events and adjustment receipts after rename and same-day hide/unhide', () => {
    const { controller } = bookFixture();
    const adjustment = review(controller, 'running', '75000');
    expect(controller.adjust(adjustment).ok).toBe(true);
    const booked = controller.snapshot;
    const from = confirmed(controller);
    const rename = controller.manageAccount({ kind: 'rename', expectedVersion: booked.version, id: operational, label: 'Harian' });
    expect(rename.ok).toBe(true);
    for (const [hidden, status] of [[true, 'hidden'], [false, 'active']] as const) {
      expect(controller.manageAccount({ kind: 'visibility', id: operational, hidden, expectedVersion: controller.snapshot.version }).ok).toBe(true);
      expect(controller.transactionAccounts(today)).toContainEqual(expect.objectContaining({
        status, account: expect.objectContaining({ id: operational, label: 'Harian', openedOn: baseline }),
      }));
      expect(controller.registry).toMatchObject({ ok: true, value: { activeCount: 2 } });
      expect(controller.snapshot.events).toEqual(booked.events);
      expect(controller.snapshot.audit).toEqual(booked.audit);
      expect(controller.snapshot.baseline).toEqual(booked.baseline);
      expect(confirmed(controller)).toMatchObject({
        balances: { operational: from.balances.operational, savings: from.balances.savings, tracked: from.balances.tracked },
        flows: from.flows, reconciliation: from.reconciliation,
      });
    }
    expect(controller.adjust(adjustment)).toMatchObject({ ok: true, value: { status: 'replayed' } });
  });

  it('posts a fee once to a later zero-opening account and rejects a transfer before opening', () => {
    const { controller } = bookFixture();
    expect(controller.manageAccount({ kind: 'open', label: 'Cadangan', type: 'savings', expectedVersion: controller.snapshot.version }).ok).toBe(true);
    const destination = controller.snapshot.accounts.find(account => account.label === 'Cadangan')!.id;
    expect(confirmed(controller).balances.accounts).toContainEqual(expect.objectContaining({ accountId: destination, balance: '0' }));
    expect(controller.transactionAccounts(today)).toContainEqual(expect.objectContaining({ account: expect.objectContaining({ id: destination }) }));
    expect(controller.transactionAccounts(baseline).some(row => row.account.id === destination)).toBe(false);

    const before = controller.snapshot;
    const transfer = { kind: 'transfer', destination, amount: '10000', fee: '1000' } as const;
    expect(post(controller, { ...transfer, date: baseline })).toMatchObject({ ok: false, error: { code: 'account_not_open', field: 'destination' } });
    expect(controller.snapshot).toEqual(before);
    expect(post(controller, transfer).ok).toBe(true);
    const result = confirmed(controller);
    expect(result).toMatchObject({
      balances: { operational: '67000', savings: '70000', tracked: '137000' },
      flows: { externalIncome: '50000', economicExpenses: '33000', transactionFees: '3000' },
      reconciliation: { byAccount: '137000', byExternalCash: '137000', difference: '0' },
    });
    expect(result.balances.accounts).toContainEqual(expect.objectContaining({ accountId: destination, balance: '10000' }));
    expect(controller.snapshot.events).toHaveLength(before.events.length + 1);
  });
});

describe('Transaction category metadata', () => {
  const style = { name: 'Contoh Khusus', icon: 'book', color: 'lilac', budgetGroup: 'needs' } as const;

  it('keeps the documented legacy inventory and the K03 additions', () => {
    const { controller } = openFixture();
    const categories = controller.snapshot.categories;
    expect(categories.filter(row => row.kind === 'income').map(row => row.name)).toEqual([
      'Gaji', 'Freelance', 'Bonus', 'Hadiah', 'Lainnya',
    ]);
    expect(categories.filter(row => row.kind === 'expense').map(row => row.name)).toEqual([
      'Jajan', 'Makan', 'Transportasi', 'Belanja', 'Kebutuhan Rumah', 'Kebutuhan Anak', 'Cicilan',
      'Internet', 'Listrik', 'Sedekah', 'Kesehatan', 'Pendidikan', 'Hiburan', 'Biaya Admin', 'Lainnya',
    ]);
    expect(categories.filter(row => row.kind === 'transfer').map(row => row.name)).toEqual(['Transfer Internal']);
    expect(new Set(categories.map(row => row.id)).size).toBe(categories.length);
  });

  it('validates names per kind, keeps archived IDs reserved and rejects stale category writes', () => {
    const { controller } = openFixture();
    const before = controller.snapshot;
    expect(controller.manageCategory({ action: 'create', kind: 'expense', expectedVersion: before.version,
      style: { ...style, name: '  mAKAn ' } })).toMatchObject({ ok: false, error: { code: 'duplicate_label' } });
    expect(controller.manageCategory({ action: 'create', kind: 'expense', expectedVersion: before.version,
      style: { ...style, name: ' ' } })).toMatchObject({ ok: false, error: { code: 'invalid_label' } });
    expect(controller.manageCategory({ action: 'archive', expectedVersion: before.version, id: defaultCategory('expense') }))
      .toMatchObject({ ok: false });
    expect(controller.snapshot).toEqual(before);
    expect(controller.manageCategory({ action: 'create', kind: 'income', expectedVersion: before.version,
      style: { ...style, name: 'Makan', budgetGroup: '' } }).ok).toBe(true);
    expect(controller.manageCategory({ action: 'archive', expectedVersion: before.version, id: 'expense-food' }))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(controller.manageCategory({ action: 'archive', expectedVersion: controller.snapshot.version, id: 'expense-food' }).ok).toBe(true);
    expect(controller.manageCategory({ action: 'create', kind: 'expense', expectedVersion: controller.snapshot.version,
      style: { ...style, name: 'Makan' } })).toMatchObject({ ok: false, error: { code: 'duplicate_label' } });
  });

  it('snapshots the label, icon, color and budget mapping for past records and preserves audit through category edits', () => {
    const { controller } = bookFixture();
    const adjustment = review(controller, 'running', '75000');
    expect(controller.adjust(adjustment).ok).toBe(true);
    expect(controller.manageCategory({ action: 'create', kind: 'expense', expectedVersion: controller.snapshot.version, style }).ok).toBe(true);
    const id = controller.snapshot.categories.at(-1)!.id;
    const draft: TransactionDraft = { ...baseDraft, kind: 'expense', categoryId: id, note: '  Bukti sintetis  ', amount: '5000' };
    const command = { id: controller.newId(), expectedVersion: controller.snapshot.version, draft };
    expect(controller.post(command).ok).toBe(true);
    const recorded = controller.snapshot;
    expect(controller.manageCategory({ action: 'edit', expectedVersion: recorded.version, id,
      style: { ...style, name: 'Nama Baru', icon: 'shield', color: 'sage', budgetGroup: 'wants' } }).ok).toBe(true);
    expect(post(controller, { ...draft, amount: '1000', note: 'Setelah perubahan' }).ok).toBe(true);
    expect(controller.manageCategory({ action: 'archive', expectedVersion: controller.snapshot.version, id }).ok).toBe(true);

    const archived = controller.snapshot;
    expect(post(controller, draft)).toMatchObject({ ok: false, error: { code: 'archived_category' } });
    expect(controller.post(command)).toMatchObject({ ok: true, value: 'replayed' });
    expect(controller.post({ ...command, draft: { ...draft, note: 'Catatan berbeda' } }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(controller.post({ ...command, draft: { ...draft, categoryId: 'expense-food' } }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(controller.snapshot).toEqual(archived);
    expect(controller.snapshot.audit).toEqual(recorded.audit);
    expect(controller.transactions.slice(0, 2).map(row => row.details)).toMatchObject([
      { category: { id, name: 'Nama Baru', icon: 'shield', color: 'sage', budgetGroup: 'wants' } },
      { category: { id, ...style }, note: 'Bukti sintetis' },
    ]);
    expect(confirmed(controller)).toMatchObject({ balances: { tracked: '129000' },
      flows: { economicExpenses: '38000', signedAdjustments: '-3000' }, reconciliation: { difference: '0' } });
    expect(controller.manageCategory({ action: 'restore', expectedVersion: archived.version, id }).ok).toBe(true);
    expect(controller.snapshot.categories.find(row => row.id === id)).toMatchObject({ archived: false });
  });

  it('rejects wrong categories or overlong notes atomically and posts a billion-rupiah amount exactly', () => {
    const { controller, savings } = openFixture();
    const before = controller.snapshot;
    expect(post(controller, { categoryId: 'expense-food' })).toMatchObject({ ok: false, error: { code: 'invalid_category' } });
    expect(post(controller, { note: 'x'.repeat(121) })).toMatchObject({ ok: false, error: { code: 'invalid_note' } });
    expect(controller.snapshot).toEqual(before);
    expect(post(controller, { amount: '1000000001', categoryId: 'income-salary' }).ok).toBe(true);
    expect(post(controller, { kind: 'transfer', destination: savings, amount: '500000000', fee: '10000000' }).ok).toBe(true);
    expect(confirmed(controller)).toMatchObject({
      balances: { tracked: '990120001', operational: '490100001', savings: '500020000' },
      flows: { economicExpenses: '10000000', externalIncome: '1000000001' },
      reconciliation: { difference: '0' },
    });
    expect(controller.transactions[0].details).toMatchObject({
      category: { id: 'transfer-internal' }, feeCategory: { id: 'expense-admin', budgetGroup: '' },
    });
    controller.reset();
    expect(controller.transactions).toEqual([]);
    expect(controller.snapshot.transactionDetails.size).toBe(0);
  });
});
