import { describe, expect, it } from 'vitest';
import { projectAdjustmentLedger } from '../engineering/m3_1-native/adjustment-engine';
import { PreviewController } from '../src/native-preview/controller';
import type { TransactionDraft } from '../src/native-preview/controller';

const today = '2026-11-30'; // Still Sunday UTC.
const baseline = '2026-11-28';
const operational = 'rekening-awal';
const now = () => new Date('2026-11-29T17:05:00.000Z');
const baseDraft: TransactionDraft = {
  kind: 'income', account: operational, date: today, destination: '', amount: '50000', fee: '',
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
    id: controller.newId(), expectedVersion: controller.snapshot.version, draft: { ...baseDraft, ...change },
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
