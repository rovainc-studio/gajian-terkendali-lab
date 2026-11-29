import { describe, expect, test } from 'vitest';
import fixture from '../../docs/audit/fixtures/m3_1.json';
import {
  applyFinanceOperation, previewBalanceAdjustment, projectAdjustmentLedger, reviewAdjustmentRecord,
  reviewDebtPayment, validateOperationAudit,
} from '../../engineering/m3_1-native/adjustment-engine';
import { confirmBaseline, createBaselineDraft, markCommittedHistory } from '../../engineering/m3_1-native/baseline';
import type { Account } from '../../engineering/m3_1-native/account-registry';
import type {
  AdjustmentSnapshot, FinanceOperation, OperationPayload, RepaymentSplit,
} from '../../engineering/m3_1-native/adjustment-engine';
import type { LedgerEvent } from '../../engineering/m3_1-native/ledger-projection';

const bank = 'acct-bank';
const wallet = 'acct-wallet';
const savings = 'acct-savings';
const baselineDate = '2024-02-29';
const observedDate = '2024-03-02';
const today = '2024-03-05';
const recordedAt = '2024-03-05T09:00:00Z';
const max = fixture.maxIdr;

function value<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function account(id: string): Account {
  return { id, label: id, type: id === savings ? 'savings' : 'operational', openedOn: '2024-02-27', order: 0, statusChanges: [] };
}

function snapshot(
  opening: Readonly<Record<string, string>> = { [bank]: '10000' },
  events: readonly LedgerEvent[] = [],
  accounts = Object.keys(opening).map(account),
  through = today,
): AdjustmentSnapshot {
  const draft = value(createBaselineDraft(baselineDate, Object.entries(opening).map(([accountId, amount]) => ({ accountId, amount }))));
  const confirmed = value(confirmBaseline(accounts, draft, {
    operationId: 'setup', actorId: 'owner', recordedAt, expectedVersion: draft.version, payload: draft, today: through,
  }));
  const first = events.find(event => event.status !== 'quarantined');
  const baseline = first && first.status !== 'quarantined'
    ? value(markCommittedHistory(confirmed, { id: first.id, status: first.status })) : confirmed;
  return { version: 0, accounts, events, baseline, today: through, historyCoverage: 'complete', audit: [] };
}

function row(id: string, amount = '500', date = baselineDate, accountId = bank) {
  return { kind: 'income', status: 'posted', id, account: accountId, date, amount } as const;
}

function projection(state: AdjustmentSnapshot, asOf = state.today) {
  const result = value(projectAdjustmentLedger(state, asOf));
  if (result.cashStatus !== 'confirmed') throw new Error(JSON.stringify(result));
  expect(result.reconciliation).toEqual({
    byAccount: result.balances.tracked, byExternalCash: result.balances.tracked, difference: '0',
  });
  return result;
}

function preview(state: AdjustmentSnapshot, observed?: unknown, effectiveOn = observedDate, accountId = bank) {
  return previewBalanceAdjustment(state, { context: 'running', accountId, effectiveOn, observed });
}

function openingPreview(state: AdjustmentSnapshot, observed?: unknown) {
  return previewBalanceAdjustment(state, { context: 'opening', accountId: bank, effectiveOn: baselineDate, observed });
}

function operation(operationId: string, payload: OperationPayload, expectedVersion: number): FinanceOperation {
  return { operationId, actorId: 'owner', recordedAt, expectedVersion, reason: 'Saldo dan catatan sudah diperiksa', payload };
}

function confirmPreview(state: AdjustmentSnapshot, observed: string, operationId: string, date = observedDate) {
  const result = preview(state, observed, date);
  if (!('confirmation' in result)) throw new Error(JSON.stringify(result));
  return operation(operationId, result.confirmation, result.expectedVersion);
}

function applied(state: AdjustmentSnapshot, request: FinanceOperation) {
  const result = value(applyFinanceOperation(state, request));
  if (result.status !== 'applied') throw new Error('Kandidat perubahan diperlukan');
  return result;
}

function error(result: ReturnType<typeof applyFinanceOperation>, code: string, field?: string) {
  expect(result).toMatchObject({ ok: false, error: { code, ...(field === undefined ? {} : { field }) } });
}

const cancelled = { ...row('cancelled'), status: 'cancelled' } as const;

describe('Preview dan konfirmasi saldo', () => {
  test.each([
    ['10500', '500', 'dated_reconciliation', 1],
    ['8700', '-1300', 'dated_reconciliation', 1],
    ['10000', '0', 'already_matches', 0],
  ] as const)('saldo aktual %s menghasilkan delta %s', (observed, delta, status, count) => {
    const before = snapshot(undefined, [cancelled]);
    const result = preview(before, observed);
    expect(result).toMatchObject({
      status, delta, accountId: bank, effectiveOn: observedDate, expectedVersion: before.version,
      recorded: '10000', observed, warnings: ['backdated'], issues: [],
      totals: {
        effective: { before: { account: '10000', tracked: '10000' }, after: { account: observed, tracked: observed, signedAdjustments: delta } },
        latest: { after: { account: observed, tracked: observed } }, opening: null,
      },
    });
    const after = value(applyFinanceOperation(before, confirmPreview(before, observed, 'reconcile')));
    expect(after.snapshot.audit).toHaveLength(count);
    expect(after.snapshot.events).toBe(before.events);
    expect(projection(after.snapshot)).toMatchObject({
      balances: { tracked: observed }, counts: { transactions: 0, adjustments: count },
      flows: { externalIncome: '0', economicExpenses: '0', signedAdjustments: delta },
    });
    if (count === 0) expect(after.snapshot).toBe(before);
  });

  test('menampilkan perubahan saldo awal, sekali, sebelum histori', () => {
    const before = snapshot({ [bank]: '10000', [savings]: '2500' });
    const result = openingPreview(before, '10500');
    expect(result).toMatchObject({
      status: 'opening_revision', recorded: '10000', observed: '10500', delta: '500',
      totals: { opening: { before: { operational: '10000', savings: '2500', tracked: '12500' },
        after: { operational: '10500', savings: '2500', tracked: '13000' } } },
    });
    if (!('confirmation' in result)) throw new Error('Pratinjau revisi diperlukan');
    const request = operation('revise-initial', result.confirmation, result.expectedVersion);
    const after = applied(before, request);
    expect(after.snapshot.baseline).toMatchObject({
      initialBalances: [{ accountId: bank, amount: '10000' }, { accountId: savings, amount: '2500' }],
      revisions: [{ accountId: bank, before: '10000', after: '10500', delta: '500' }],
      firstCommittedHistory: null,
    });
    expect(after.receipt).toMatchObject({ expectedVersion: 0, resultingVersion: 1, actorId: 'owner',
      recordedAt: '2024-03-05T09:00:00.000Z', effectiveOn: baselineDate, payload: result.confirmation,
      effects: { cashDelta: '500', openingDelta: '500', adjustmentFlowDelta: '0', adjustmentCountDelta: 0 } });
    expect(projection(after.snapshot)).toMatchObject({ balances: { tracked: '13000' }, counts: { transactions: 0, adjustments: 0 } });
    expect(value(applyFinanceOperation(after.snapshot, request))).toEqual({ ...after, status: 'replayed' });
  });

  test('pembatalan dan histori impor sebelum baseline sama-sama mengunci revisi awal', () => {
    const fresh = snapshot();
    const open = openingPreview(fresh, '10500');
    if (!('confirmation' in open)) throw new Error('Pratinjau revisi diperlukan');
    const request = operation('old-opening', open.confirmation, open.expectedVersion);
    for (const event of [cancelled, { ...row('imported', '12', '2024-02-28'), status: 'imported' } as const]) {
      const locked = snapshot(undefined, [event]);
      expect(openingPreview(locked, '10500')).toMatchObject({ status: 'review_context', delta: null });
      error(applyFinanceOperation(locked, request), 'review_context');
      expect(projection(locked).balances.tracked).toBe('10000');
    }
  });

  test('penyesuaian pertama pada hari setelah baseline memasang pengunci yang tetap setelah batal', () => {
    const before = snapshot();
    expect(preview(before, '10100', baselineDate)).toMatchObject({ status: 'review_context' });
    const first = applied(before, confirmPreview(before, '10100', 'first-history'));
    const { target } = value(reviewAdjustmentRecord(first.snapshot, 'adjustment.first-history'));
    const after = applied(first.snapshot, operation('cancel-first', { kind: 'cancel_adjustment', target }, first.snapshot.version));
    expect(after.snapshot.baseline).toMatchObject({ firstCommittedHistory: { id: 'adjustment.first-history', status: 'posted' } });
    expect(openingPreview(after.snapshot, '10100').status).toBe('review_context');
    expect(projection(after.snapshot).counts.adjustments).toBe(0);
  });

  test('saldo kosong tidak diganti nol, dan fakta yang tersedia tetap muncul', () => {
    const before = snapshot();
    expect(openingPreview(before)).toMatchObject({
      status: 'missing', recorded: '10000', observed: null, delta: null,
      issues: [{ code: 'missing', field: 'observed', accountId: bank }],
    });
    const noOpening = { ...before, baseline: value(createBaselineDraft(baselineDate, [{ accountId: bank }])) };
    expect(openingPreview(noOpening, '0')).toMatchObject({
      status: 'missing', recorded: null, observed: '0', delta: null, issues: [{ code: 'missing', field: 'recorded' }],
    });
    expect(openingPreview(before, '01')).toMatchObject({ status: 'invalid', issues: [{ code: 'invalid_format', field: 'observed' }] });
  });

  test('histori lengkap eksplisit diperlukan dan debit yang hilang menahan mutasi', () => {
    const before = snapshot(undefined, [cancelled]);
    const request = confirmPreview(before, '12000', 'review');
    for (const [historyCoverage, status, code] of [
      [undefined, 'missing', 'missing_history'], ['partial', 'partial', 'partial_history'],
    ] as const) {
      const incomplete = { ...before, historyCoverage };
      expect(preview(incomplete, '12000')).toMatchObject({ status, recorded: null, observed: '12000', issues: [{ code }] });
      error(applyFinanceOperation(incomplete, request), code);
      expect(value(projectAdjustmentLedger(incomplete)).cashStatus).toBe('partial');
    }
    const incompleteCash = snapshot({ [bank]: '10000', [savings]: '0' }, [{
      kind: 'transfer', id: 'unknown-debit', account: bank, destination: savings, date: observedDate,
      status: 'posted', sent: '400', received: '0',
    }]);
    expect(preview(incompleteCash, '12000')).toMatchObject({ status: 'partial', issues: [{ code: 'partial_cash' }] });
    error(applyFinanceOperation(incompleteCash, request), 'partial_cash');
  });

  test('prabaseline, tanggal mendatang, ID ganda, dan saldo invalid tetap ditolak', () => {
    const before = snapshot(undefined, [cancelled]);
    const request = confirmPreview(before, '12000', 'review');
    expect(preview(before, '90', '2024-02-28')).toMatchObject({ status: 'invalid', issues: [{ code: 'outside_baseline' }] });
    expect(preview(before, '90', '2024-03-06')).toMatchObject({ status: 'invalid', issues: [{ code: 'future' }] });
    const conflicting = { ...before, events: [cancelled, cancelled] };
    expect(preview(conflicting, '90')).toMatchObject({ status: 'invalid', issues: [{ code: 'duplicate_id' }] });
    error(applyFinanceOperation(conflicting, request), 'duplicate_id');
  });

  test('checkpoint CASH-JOURNEY cocok setelah dua penyesuaian yang dikonfirmasi', () => {
    const scenario = fixture.ledgers[0];
    const seed = scenario.events.filter(event => event.kind !== 'adjustment') as LedgerEvent[];
    let state = snapshot(Object.fromEntries(scenario.accounts.map(entry => [entry.id, entry.opening])), seed,
      scenario.accounts.map(entry => account(entry.id)), scenario.today);
    for (const record of scenario.events) {
      if (record.kind !== 'adjustment' || !('predicted' in record) || record.predicted === undefined) continue;
      const reviewed = preview(state, record.observed, record.date, record.account);
      expect(reviewed.recorded).toBe(record.predicted);
      if (!('confirmation' in reviewed)) throw new Error(JSON.stringify(reviewed));
      state = applied(state, { ...operation(record.id, reviewed.confirmation, reviewed.expectedVersion),
        reason: record.reason, recordedAt: record.recordedAt }).snapshot;
    }
    for (const checkpoint of scenario.checkpoints.filter(checkpoint => checkpoint.id === 'financing' || checkpoint.id === 'reconciled')) {
      const expected = checkpoint.expected;
      expect(expected).toHaveProperty('accounts');
      if (expected.accounts === undefined) throw new Error('Fixture saldo diperlukan');
      const ledger = projection(state, checkpoint.asOf);
      expect(Object.fromEntries(ledger.balances.accounts.map(entry => [entry.accountId, entry.balance]))).toEqual(expected.accounts);
      expect(ledger.balances).toMatchObject({ operational: expected.operational, savings: expected.savings, tracked: expected.cash });
      expect(ledger.flows).toMatchObject({ externalIncome: expected.income, loanDisbursement: expected.disbursementGross,
        economicExpenses: expected.expenses, totalFees: expected.fees, principalRepayment: expected.repaidPrincipal,
        signedAdjustments: expected.adjustments });
      expect(ledger.counts).toEqual({ transactions: expected.count, adjustments: expected.adjustmentCount });
    }
  });

  test('kas lengkap dengan klasifikasi parsial tetap bisa ditinjau', () => {
    const before = paymentSnapshot();
    const result = preview(before, '27000');
    expect(result).toMatchObject({ status: 'dated_reconciliation', recorded: '28000', warnings: ['backdated', 'classification_partial'] });
    const after = applied(before, confirmPreview(before, '27000', 'known-balance'));
    expect(projection(after.snapshot)).toMatchObject({ balances: { tracked: '27000' }, classificationStatus: 'partial' });
  });
});

describe('Versi, replay dan perubahan histori', () => {
  test('retry asli memakai receipt awal setelah ada perubahan terbaru', () => {
    const seed = snapshot(undefined, [cancelled]);
    const request = confirmPreview(seed, '10400', 'apply');
    const first = applied(seed, request);
    const second = applied(first.snapshot, confirmPreview(first.snapshot, '10800', 'next'));
    const retried = value(applyFinanceOperation(second.snapshot, { ...request, recordedAt: Date.parse(recordedAt) }));
    expect(retried).toEqual({ status: 'replayed', snapshot: second.snapshot, receipt: first.receipt });
    expect(retried.snapshot).toBe(second.snapshot);
    expect(second.snapshot.audit).toHaveLength(2);
    const conflicting = confirmPreview(seed, '10500', 'apply');
    error(applyFinanceOperation(second.snapshot, conflicting), 'operation_conflict', 'operationId');
    error(applyFinanceOperation(second.snapshot, { ...request, reason: 'Alasan lain' }), 'operation_conflict');
    error(applyFinanceOperation(seed, { ...request, operationId: 'setup' }), 'operation_conflict');
    expect(projection(second.snapshot).balances.tracked).toBe('10800');
  });

  test('versi usang dan before-image yang berbeda diblokir', () => {
    const seed = snapshot(undefined, [row('income')]);
    const request = confirmPreview(seed, '10501', 'review');
    error(applyFinanceOperation({ ...seed, version: 1 }, request), 'stale_version', 'expectedVersion');
    const changed = { ...seed, events: [...seed.events, row('earlier', '100')] };
    error(applyFinanceOperation(changed, request), 'stale_preview', 'recorded');
    expect(seed.audit).toEqual([]);
    expect(projection(changed).balances.tracked).toBe('10600');
  });

  test('delta tetap setelah posting bertanggal mundur dan audit boleh diurutkan ulang', () => {
    const seed = snapshot(undefined, [row('income')]);
    const request = confirmPreview(seed, '10700', 'fixed');
    const first = applied(seed, request);
    const backdated = { ...first.snapshot, version: 2, events: [...first.snapshot.events, row('new-past', '100')] };
    expect(projection(backdated, observedDate)).toMatchObject({
      balances: { tracked: '10800' }, flows: { signedAdjustments: '200' },
    });
    const earlier = confirmPreview(backdated, '10400', 'earlier', baselineDate);
    const latest = applied(backdated, { ...earlier, recordedAt: '2024-03-01T09:00:00Z' });
    const reversed = { ...latest.snapshot, audit: [...latest.snapshot.audit].reverse(),
      accounts: [...latest.snapshot.accounts].reverse(), events: [...latest.snapshot.events].reverse() };
    expect(projection(reversed)).toEqual(projection(latest.snapshot));
    expect(value(validateOperationAudit(reversed)).map(entry => [entry.operationId, entry.resultingVersion]))
      .toEqual([['fixed', 1], ['earlier', 3]]);
    expect(value(applyFinanceOperation(reversed, request))).toMatchObject({ status: 'replayed', receipt: first.receipt });
  });

  test('versi yang sama, versi lompat dalam receipt, waktu invalid dan efek audit salah ditolak', () => {
    const seed = snapshot(undefined, [cancelled]);
    const first = applied(seed, confirmPreview(seed, '10400', 'one'));
    const next = applied(first.snapshot, confirmPreview(first.snapshot, '10500', 'two'));
    for (const entry of [
      { ...next.receipt, expectedVersion: 0, resultingVersion: 1 },
      { ...next.receipt, expectedVersion: 0 },
      { ...next.receipt, recordedAt: '2024-02-30T01:00:00Z' },
      { ...next.receipt, effects: { ...next.receipt.effects, cashDelta: '0' } },
      { ...next.receipt, effectiveOn: '2024-03-01' },
    ]) {
      const corrupted = { ...next.snapshot, audit: [entry, first.receipt] };
      expect(validateOperationAudit(corrupted)).toMatchObject({ ok: false, error: { code: 'invalid_audit' } });
      expect(projectAdjustmentLedger(corrupted)).toMatchObject({ ok: false });
    }
  });

  test('audit revisi awal harus cocok dengan revisi baseline', () => {
    const seed = snapshot();
    const reviewed = openingPreview(seed, '10500');
    if (!('confirmation' in reviewed)) throw new Error('Pratinjau pembukaan diperlukan');
    const opened = applied(seed, operation('open-revision', reviewed.confirmation, reviewed.expectedVersion));
    expect(validateOperationAudit({ ...opened.snapshot, baseline: seed.baseline })).toMatchObject({
      ok: false, error: { code: 'invalid_audit', field: 'openingRevision' },
    });
    const dated = applied(opened.snapshot, confirmPreview(opened.snapshot, '10600', 'dated'));
    const reversedChronology = { ...dated.snapshot, audit: [
      { ...dated.receipt, expectedVersion: 0, resultingVersion: 1 },
      { ...opened.receipt, expectedVersion: 1, resultingVersion: 2 },
    ] };
    expect(validateOperationAudit(reversedChronology)).toMatchObject({ ok: false, error: { code: 'invalid_audit' } });
  });
});

describe('Rantai koreksi, arsip dan batas rupiah', () => {
  test('koreksi berulang dan pembatalan menyimpan fakta asli dengan satu revisi efektif', () => {
    const source = { kind: 'adjustment', status: 'imported', id: 'original', account: bank, date: observedDate, delta: '300' } as const;
    const seed = snapshot(undefined, [source]);
    expect(projection(seed).balances.tracked).toBe('10300');
    let target = value(reviewAdjustmentRecord(seed, source.id)).target;
    const firstRequest = operation('replace-1', { kind: 'correct_adjustment', target, replacementDelta: '-200' }, seed.version);
    const first = applied(seed, firstRequest);
    expect(first.receipt.references).toMatchObject({ originalRecordId: source.id, previousRecordId: source.id, resultingRecordId: 'adjustment.replace-1' });
    error(applyFinanceOperation(first.snapshot, { ...firstRequest, operationId: 'duplicate', expectedVersion: first.snapshot.version }), 'inactive_record');
    expect(projection(first.snapshot)).toMatchObject({ balances: { tracked: '9800' }, counts: { adjustments: 1 } });
    target = value(reviewAdjustmentRecord(first.snapshot, 'adjustment.replace-1')).target;
    const second = applied(first.snapshot, operation('replace-2', { kind: 'correct_adjustment', target, replacementDelta: '80' }, first.snapshot.version));
    expect(second.receipt.references).toMatchObject({ originalRecordId: source.id, previousRecordId: 'adjustment.replace-1' });
    expect(projection(second.snapshot)).toMatchObject({ balances: { tracked: '10080' }, counts: { adjustments: 1 } });
    target = value(reviewAdjustmentRecord(second.snapshot, 'adjustment.replace-2')).target;
    const last = applied(second.snapshot, operation('cancel', { kind: 'cancel_adjustment', target }, second.snapshot.version));
    expect(last.snapshot.events).toBe(seed.events);
    expect(last.snapshot.events).toEqual([source]);
    expect(last.snapshot.audit).toHaveLength(3);
    expect(last.receipt.effects).toMatchObject({ cashDelta: '-80', adjustmentCountDelta: -1 });
    expect(projection(last.snapshot)).toMatchObject({ balances: { tracked: '10000' }, counts: { transactions: 0, adjustments: 0 } });
    expect(projection(last.snapshot, baselineDate).balances.tracked).toBe('10000');
  });

  test('tautan putus, akar berbeda, status inkompatibel, dan siklus ditolak', () => {
    const seed = snapshot(undefined, [cancelled]);
    const first = applied(seed, confirmPreview(seed, '10400', 'root'));
    const { target } = value(reviewAdjustmentRecord(first.snapshot, 'adjustment.root'));
    const clone = (targetId: string, originalId = target.originalId) =>
      operation('cycle', { kind: 'correct_adjustment', target: { ...target, recordId: targetId, originalId },
        replacementDelta: '200' }, first.snapshot.version);
    error(applyFinanceOperation(first.snapshot, clone('missing')), 'invalid_reference');
    error(applyFinanceOperation(first.snapshot, clone('adjustment.cycle')), 'invalid_reference');
    error(applyFinanceOperation(first.snapshot, clone('adjustment.root', 'other-root')), 'stale_preview');
    const fixed = applied(first.snapshot, clone('adjustment.root'));
    const forged = { ...fixed.receipt, payload: { ...clone('adjustment.cycle').payload } };
    expect(validateOperationAudit({ ...fixed.snapshot, audit: [forged, first.receipt] })).toMatchObject({ ok: false });
    const quarantined = snapshot(undefined, [{ kind: 'adjustment', status: 'quarantined', id: 'quarantine',
      account: bank, date: observedDate, delta: '1300' }]);
    expect(reviewAdjustmentRecord(quarantined, 'quarantine')).toMatchObject({ ok: false, error: { code: 'inactive_record' } });
    const outside = snapshot(undefined, [{ kind: 'adjustment', status: 'imported', id: 'outside',
      account: bank, date: '2024-02-28', delta: '1300' }]);
    expect(reviewAdjustmentRecord(outside, 'outside')).toMatchObject({ ok: false, error: { code: 'outside_baseline' } });
  });

  test('batas arsip historis tetap nol setelah pemulihan', () => {
    const archived: Account = { ...account(bank), statusChanges: [
      { status: 'archived', effectiveOn: '2024-03-03',
        evidence: { status: 'confirmed', accountId: bank, amount: '0', asOf: observedDate } },
      { status: 'active', effectiveOn: '2024-03-04' },
    ] };
    const seed = snapshot({ [bank]: '10000' }, [cancelled]);
    const reconciled = applied(seed, confirmPreview(seed, '0', 'zero-before-archive'));
    const restored = { ...reconciled.snapshot, version: 2, accounts: [archived] };
    expect(projection(restored).coverage.archiveBoundaries).toMatchObject([{ status: 'verified', evidenceAsOf: observedDate }]);
    expect(preview(restored, '1')).toMatchObject({ status: 'invalid', issues: [{ code: 'archive_boundary_conflict' }] });
    const { target } = value(reviewAdjustmentRecord(restored, 'adjustment.zero-before-archive'));
    error(applyFinanceOperation(restored, operation('cancel', { kind: 'cancel_adjustment', target }, restored.version)), 'archive_boundary_conflict');
    error(applyFinanceOperation(restored, operation('replace', { kind: 'correct_adjustment', target, replacementDelta: '-9999' },
      restored.version)), 'archive_boundary_conflict');
    const current = applied(restored, confirmPreview(restored, '1', 'after-restore', today));
    expect(projection(current.snapshot)).toMatchObject({ balances: { tracked: '1' },
      coverage: { archiveBoundaries: [{ status: 'verified' }] } });
  });

  test('saldo dan arus memakai penjumlahan eksak dan mengungkap overflow antarhari', () => {
    const seed = snapshot({ [bank]: max, [wallet]: '-1' }, [cancelled]);
    expect(preview(seed, '-' + max)).toMatchObject({ status: 'invalid', issues: [{ code: 'overflow', field: 'delta' }] });
    expect(previewBalanceAdjustment(seed, { context: 'running', accountId: wallet, effectiveOn: observedDate, observed: '1' }))
      .toMatchObject({ status: 'invalid', issues: [{ code: 'overflow', field: 'operational' }] });
    const exact = snapshot({ [bank]: max, [wallet]: '1', [savings]: '-' + max }, [cancelled],
      [account(bank), { ...account(wallet), type: 'savings' }, account(savings)]);
    const fine = applied(exact, confirmPreview(exact, '9007199254740990', 'exact'));
    expect(projection(fine.snapshot).balances).toMatchObject({ operational: '9007199254740990', savings: '-9007199254740990', tracked: '0' });

    const event = (id: string, delta: string, date: string): LedgerEvent =>
      ({ kind: 'adjustment', status: 'posted', account: bank, id, delta, date });
    const staged = snapshot({ [bank]: '-' + max }, [
      event('forward', max, '2024-03-03'), event('offset', '-' + max, '2024-03-04'),
    ]);
    const rejected = applyFinanceOperation(staged, confirmPreview(staged, '-9007199254740990', 'one-rupiah'));
    error(rejected, 'overflow', 'signedAdjustments');
    expect(projection(staged).balances.tracked).toBe('-' + max);
  });

  test('overflow versi menahan perubahan, tetapi validasi Rp0 tidak membuat versi baru', () => {
    const seed = { ...snapshot(undefined, [cancelled]), version: Number.MAX_SAFE_INTEGER };
    error(applyFinanceOperation(seed, confirmPreview(seed, '10001', 'overflow')), 'version_overflow');
    expect(value(applyFinanceOperation(seed, confirmPreview(seed, '10000', 'unchanged')))).toEqual({
      status: 'already_matches', snapshot: seed,
    });
  });
});

const repayment = fixture.repaymentPolicy;
const observedPayment = {
  kind: 'observed_repayment', id: repayment.payment.id, debtId: repayment.payment.debtRef,
  account: repayment.payment.account, date: repayment.payment.date, status: 'posted', observedDebit: repayment.payment.observedDebit,
} as const;

function paymentSnapshot() {
  return snapshot({ [bank]: repayment.opening }, [observedPayment]);
}

function allocationView(state: AdjustmentSnapshot) {
  const ledger = projection(state);
  const event = ledger.coverage.events.find(entry => entry.eventId === observedPayment.id);
  const confirmed = event?.treatment === 'effective';
  return {
    allocation: confirmed ? 'confirmed' : 'unconfirmed', cash: ledger.balances.tracked,
    unclassifiedDebit: ledger.flows.unclassifiedOutflow,
    confirmedPrincipal: confirmed ? ledger.flows.principalRepayment : null,
    confirmedFee: confirmed ? ledger.flows.financingFees : null,
    count: ledger.counts.transactions,
  };
}

describe('Alokasi pembayaran utang', () => {
  test('oracle pembayaran debit tunggal dan percobaan alokasi independen', () => {
    let state = paymentSnapshot();
    expect(allocationView(state)).toEqual(repayment.expected);
    const attempted = new Map<string, FinanceOperation>();
    const resultNames = new Map<string, string>([
      ['invalid_reference', 'invalid_reference'], ['missing', 'invalid_allocation'],
      ['allocation_mismatch', 'invalid_allocation'], ['operation_conflict', 'conflict'], ['stale_version', 'refresh_preview'],
    ]);
    for (const attempt of repayment.attempts) {
      const input = attempt.input;
      const original = attempted.get(input.operationId);
      const reviewed = value(reviewDebtPayment(state, observedPayment.id, observedPayment.debtId));
      const allocation = { principal: input.principal, interest: input.interest, admin: input.admin, penalty: input.penalty } as RepaymentSplit;
      const previous = original?.payload.kind === 'confirm_allocation' ? original.payload.payment : reviewed.payment;
      const request = operation(input.operationId, { kind: 'confirm_allocation', payment: { ...previous,
        debtId: input.debtRef, paymentId: input.paymentId, replaces: input.replaces ?? null }, allocation }, input.version);
      attempted.set(input.operationId, request);
      const before = state;
      const outcome = applyFinanceOperation(state, request);
      let result: string | undefined;
      if (outcome.ok) {
        state = outcome.value.snapshot;
        result = outcome.value.status === 'applied' ? 'confirmed' : outcome.value.status;
      } else {
        result = resultNames.get(outcome.error.code);
        expect(state).toBe(before);
      }
      expect({ result, ...allocationView(state) }, attempt.id).toEqual(attempt.expected);
    }
    expect(state.events).toEqual([observedPayment]);
    expect(state.audit.map(entry => entry.references)).toMatchObject([
      { paymentId: observedPayment.id, debtId: observedPayment.debtId, previousRecordId: null, resultingRecordId: 'al-1' },
      { paymentId: observedPayment.id, debtId: observedPayment.debtId, previousRecordId: 'al-1', resultingRecordId: 'al-2' },
    ]);
    expect(state.audit[1].effects).toMatchObject({
      cashDelta: '0', transactionCountDelta: 0, repaymentClassificationDelta: { principal: '500', financingFees: '-500', unclassifiedOutflow: '0' },
    });
    const reversed = { ...state, audit: [...state.audit].reverse() };
    expect(projection(reversed)).toEqual(projection(state));
  });

  test('alokasi lama terjaga, referensi dan pembagian aktif harus cocok', () => {
    const initial = { principal: '20000', interest: '1500', admin: '400', penalty: '100' };
    const old = { ...observedPayment, allocation: { paymentId: observedPayment.id, debtId: observedPayment.debtId, ...initial } };
    const seed = snapshot({ [bank]: repayment.opening }, [old]);
    const { payment } = value(reviewDebtPayment(seed, old.id, old.debtId));
    expect(payment).toMatchObject({ previousAllocation: initial, replaces: null });
    const op = (allocation: RepaymentSplit, reference = payment) => operation('revision', {
      kind: 'confirm_allocation', payment: reference, allocation,
    }, seed.version);
    error(applyFinanceOperation(seed, op(initial)), 'duplicate_effect');
    error(applyFinanceOperation(seed, op({ ...initial, interest: '-1' })), 'invalid_sign', 'allocation.interest');
    error(applyFinanceOperation(seed, op({ ...initial, principal: max })), 'overflow', 'allocation');
    error(applyFinanceOperation(seed, op({ ...initial, principal: '20500', interest: '1000' },
      { ...payment, replaces: 'self' })), 'stale_preview', 'payment');
    error(applyFinanceOperation(seed, op({ ...initial, principal: '20500', interest: '1000' },
      { ...payment, effectiveOn: baselineDate })), 'stale_preview', 'payment');
    const updated = applied(seed, op({ ...initial, principal: '20500', interest: '1000' }));
    expect(updated.snapshot.events).toEqual([old]);
    expect(updated.receipt.payload).toMatchObject({ payment: { previousAllocation: initial } });
    expect(projection(updated.snapshot)).toMatchObject({ classificationStatus: 'confirmed', balances: { tracked: '28000' },
      counts: { transactions: 1 }, flows: { financingFees: '1500', principalRepayment: '20500', unclassifiedOutflow: '0' } });
    expect(reviewDebtPayment(seed, old.id, 'unknown-debt')).toMatchObject({ ok: false, error: { code: 'invalid_reference' } });
    const noHistory = { ...seed, historyCoverage: undefined };
    expect(reviewDebtPayment(noHistory, old.id, old.debtId)).toMatchObject({ ok: false, error: { code: 'missing_history' } });
  });
});
