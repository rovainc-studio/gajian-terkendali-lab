import { describe, expect, test } from 'vitest';
import fixture from '../../docs/audit/fixtures/m3_1.json';
import {
  confirmBaseline, createBaselineDraft, openAccountAfterBaseline, projectOpenings, reviseOpeningBalance,
} from '../../engineering/m3_1-native/baseline';
import { projectLedger } from '../../engineering/m3_1-native/ledger-projection';
import { adjustmentDelta } from '../../engineering/m3_1-native/money';
import type { Account, AccountStatusChange, AccountType } from '../../engineering/m3_1-native/account-registry';
import type { OpeningBalance } from '../../engineering/m3_1-native/baseline';
import type { LedgerEvent, LedgerInput, LedgerProjection } from '../../engineering/m3_1-native/ledger-projection';

const start = '2024-02-29';
const today = '2024-03-05';
const bank = 'acct-bank';
const savings = 'acct-savings';
const other = 'acct-other';

function value<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function account(id: string, type: AccountType = 'operational', openedOn = '2024-02-27'): Account {
  return { id, label: id, type, openedOn, order: 0, statusChanges: [] };
}

function confirmedBaseline(
  accounts: readonly Account[], balances: readonly OpeningBalance[], date = start, through = today,
) {
  const draft = value(createBaselineDraft(date, balances));
  return value(confirmBaseline(accounts, draft, {
    operationId: 'setup', actorId: 'owner', recordedAt: '2024-03-01T09:00:00Z',
    today: through, expectedVersion: draft.version, payload: draft,
  }));
}

function snapshot(
  opening: Readonly<Record<string, string>> = { [bank]: '0', [savings]: '0' },
  accounts = Object.keys(opening).map(id => account(id, id === savings ? 'savings' : 'operational')),
) {
  const baseline = confirmedBaseline(accounts, Object.entries(opening).map(([accountId, amount]) => ({
    accountId, amount,
  })));
  return { accounts, baseline, asOf: today, today };
}

function confirmed(result: LedgerProjection) {
  expect(result.cashStatus, JSON.stringify(result.issues)).toBe('confirmed');
  if (result.cashStatus !== 'confirmed') throw new Error('Saldo kas terkonfirmasi diperlukan');
  expect(result.reconciliation).toEqual({
    byAccount: result.balances.tracked, byExternalCash: result.balances.tracked, difference: '0',
  });
  return result;
}

function amounts(result: ReturnType<typeof confirmed>) {
  return Object.fromEntries(result.balances.accounts.map(({ accountId, balance }) => [accountId, balance]));
}

function checkPermutations(input: LedgerInput) {
  const expected = projectLedger(input);
  for (const order of [
    (n: number) => n,
    (n: number) => -n,
    (n: number) => (n % 2) * (input.events.length + input.accounts.length) + n,
  ]) {
    const permute = <T,>(items: readonly T[]) => items.map((item, index) => ({ item, index }))
      .sort((a, b) => order(a.index) - order(b.index)).map(({ item }) => item);
    const baseline = input.baseline.status === 'confirmed' ? {
      ...input.baseline, initialBalances: permute(input.baseline.initialBalances),
      laterOpenings: permute(input.baseline.laterOpenings),
      confirmation: { ...input.baseline.confirmation, balances: permute(input.baseline.confirmation.balances) },
    } : { ...input.baseline, balances: permute(input.baseline.balances) };
    expect(projectLedger({
      ...input, baseline, events: permute(input.events),
      accounts: permute(input.accounts).map(row => ({ ...row, statusChanges: permute(row.statusChanges) })),
    })).toEqual(expected);
  }
  return expected;
}

const header = { status: 'posted', date: start, account: bank } as const;
const income = (id: string, amount: string, date = start, accountId = bank) =>
  ({ ...header, kind: 'income', id, date, account: accountId, amount } as const);
const expense = (id: string, amount: string, date = start, accountId = bank) =>
  ({ ...header, kind: 'expense', id, date, account: accountId, amount } as const);

function archive(effectiveOn: string, evidenceAsOf: string): AccountStatusChange {
  return { status: 'archived', effectiveOn, evidence: { status: 'confirmed', accountId: bank, amount: '0', asOf: evidenceAsOf } };
}

describe('Oracle sintetis T31-08/09/10/11/12', () => {
  for (const scenario of fixture.ledgers) {
    const accounts = scenario.accounts.map(({ id, type }) => account(id, type as AccountType));
    const baseline = confirmedBaseline(accounts, scenario.accounts.map(({ id, opening }) => ({
      accountId: id, amount: opening,
    })), scenario.baseline, scenario.today);
    const events = scenario.events.map(event => event.kind === 'adjustment' && 'predicted' in event ? {
      ...event, delta: value(adjustmentDelta(event.predicted, event.observed)),
    } : event) as LedgerEvent[];

    for (const checkpoint of scenario.checkpoints) test(scenario.id + ' ' + checkpoint.id, () => {
      const { asOf, expected } = checkpoint;
      if ('openingOnly' in checkpoint && checkpoint.openingOnly) {
        if (!('accounts' in expected)) throw new Error('Fixture saldo awal diperlukan');
        const result = projectOpenings(accounts, baseline, asOf, scenario.today);
        expect(result).toMatchObject({
          status: 'confirmed', tracked: expected.cash, operational: expected.operational, savings: expected.savings,
        });
        if (result.status !== 'confirmed') throw new Error('Saldo awal terkonfirmasi diperlukan');
        expect(Object.fromEntries(result.positions.map(row => [row.accountId, row.amount]))).toEqual(expected.accounts);
        return;
      }
      const result = checkPermutations({ accounts, baseline, events, asOf, today: scenario.today });
      if ('coverage' in expected && expected.coverage === 'outside_baseline') {
        expect(result.cashStatus).toBe('outside_baseline');
        expect(result).not.toHaveProperty('balances');
        return;
      }
      const ledger = confirmed(result);
      expect({
        accounts: amounts(ledger),
        operational: ledger.balances.operational,
        savings: ledger.balances.savings,
        cash: ledger.balances.tracked,
        income: ledger.flows.externalIncome,
        disbursementGross: ledger.flows.loanDisbursement,
        expenses: ledger.flows.economicExpenses,
        fees: ledger.flows.totalFees,
        repaidPrincipal: ledger.flows.principalRepayment,
        adjustments: ledger.flows.signedAdjustments,
        count: ledger.counts.transactions,
        adjustmentCount: ledger.counts.adjustments,
      }).toEqual(expected);
      expect(ledger.flows.unclassifiedOutflow).toBe('0');
      if (scenario.id === 'LEGACY-COMBINED-FEE') {
        expect(ledger.flows).toMatchObject({ combinedTransferFees: '70', transactionFees: '70', financingFees: '0' });
      }
      if (scenario.id === 'CASH-JOURNEY' && asOf === scenario.today) {
        expect(ledger.flows).toMatchObject({ transactionFees: '1200', financingFees: '5000' });
      }
    });
  }

  test.each(fixture.transferPolicy.cases)('$id', ({ input, expected }) => {
    const result = checkPermutations({
      ...snapshot({ [bank]: fixture.transferPolicy.opening.account, [savings]: fixture.transferPolicy.opening.destination }),
      events: [{
        ...header, kind: 'transfer', id: 'save', destination: savings,
        sent: input.sent, received: input.received, fee: input.additionalFee, observedDebit: input.observedDebit,
      }],
    });
    expect(result.classificationStatus).toBe(expected.status === 'posted' ? 'confirmed' : 'partial');
    expect(result.coverage.events[0].treatment).toBe(expected.status === 'posted' ? 'effective' : expected.status);
    expect(result).toMatchObject({ counts: { transactions: expected.count, adjustments: 0 } });
    if (expected.cash === null) {
      expect(result.cashStatus).toBe('partial');
      expect(result.coverage.missingCashEventIds).toEqual(['save']);
      expect(result).not.toHaveProperty('balances');
      expect(result).not.toHaveProperty('flows');
      return;
    }
    const ledger = confirmed(result);
    expect(amounts(ledger)).toEqual({ [bank]: expected.source, [savings]: expected.destination });
    expect(ledger.balances.tracked).toBe(expected.cash);
    expect(ledger.flows.unclassifiedOutflow).toBe(expected.unclassifiedDebit);
    expect(ledger.flows.transactionFees).toBe(expected.confirmedFee ?? '0');
    expect(ledger.flows.externalIncome).toBe('0');
  });

  const policy = fixture.repaymentPolicy;
  const payment = {
    id: policy.payment.id, kind: 'observed_repayment', status: 'posted',
    date: policy.payment.date, account: policy.payment.account, debtId: policy.payment.debtRef,
    observedDebit: policy.payment.observedDebit,
  } as const;
  const paymentSnapshot = snapshot({ [bank]: policy.opening });

  test(policy.id, () => {
    const result = confirmed(projectLedger({ ...paymentSnapshot, events: [payment] }));
    expect(result.classificationStatus).toBe('partial');
    expect(result.coverage.events[0].treatment).toBe('allocation_unconfirmed');
    expect(result.balances.tracked).toBe(policy.expected.cash);
    expect(result.flows).toMatchObject({
      unclassifiedOutflow: policy.expected.unclassifiedDebit, principalRepayment: '0', financingFees: '0',
    });
    expect(result.counts.transactions).toBe(policy.expected.count);
  });

  test.each(policy.attempts.filter(({ expected }) => expected.result === 'confirmed'))(
    '$id mengganti klasifikasi satu pembayaran',
    ({ input, expected }) => {
      if (input.penalty === undefined) throw new Error('Fixture alokasi terkonfirmasi perlu nilai penalti');
      const ledger = confirmed(projectLedger({ ...paymentSnapshot, events: [{
        ...payment, allocation: { ...input, debtId: input.debtRef, penalty: input.penalty },
      }] }));
      expect(ledger.classificationStatus).toBe('confirmed');
      expect(ledger.balances.tracked).toBe(expected.cash);
      expect(ledger.counts.transactions).toBe(expected.count);
      expect(ledger.flows).toMatchObject({
        unclassifiedOutflow: expected.unclassifiedDebit,
        principalRepayment: expected.confirmedPrincipal,
        financingFees: expected.confirmedFee,
      });
    },
  );

  test.each(policy.attempts.filter(({ expected }) => expected.result.startsWith('invalid')))(
    '$id memblokir proyeksi dengan fakta alokasi invalid',
    ({ input, expected }) => {
      const result = projectLedger({ ...paymentSnapshot, events: [{
        ...payment, allocation: { ...input, debtId: input.debtRef },
      } as LedgerEvent] });
      expect(result.cashStatus).toBe('invalid');
      expect(result.issues[0].code).toBe(expected.result === 'invalid_reference' ? 'invalid_allocation_reference' :
        input.penalty === undefined ? 'missing' : 'cash_fact_conflict');
      expect(result).not.toHaveProperty('balances');
    },
  );

  test('alokasi untuk referensi utang lain dan duplikasi ID pembayaran ditolak', () => {
    const allocated = { ...payment, allocation: {
      paymentId: payment.id, debtId: 'debt-wrong', principal: '20000', interest: '2000', admin: '0', penalty: '0',
    } };
    const result = checkPermutations({ ...paymentSnapshot, events: [payment, allocated] });
    expect(result.cashStatus).toBe('invalid');
    expect(result.issues.map(issue => issue.code).sort()).toEqual(['duplicate_id', 'invalid_allocation_reference']);
  });

  test('biaya administrasi terpisah, fee transaksi mandiri dan registrasi utang', () => {
    const debtId = 'debt-ref';
    const ledger = confirmed(projectLedger({ ...snapshot(), events: [
      { ...header, id: 'register', kind: 'debt_registration', debtId, obligation: '45000' },
      { ...header, id: 'disburse', kind: 'disbursement', debtId, gross: '40000', observedNet: '40000', withheldFee: '0' },
      { ...header, id: 'admin', kind: 'financing_fee', debtId, amount: '2000' },
    ] }));
    expect(ledger.balances.tracked).toBe('38000');
    expect(ledger.flows).toMatchObject({
      loanDisbursement: '40000', externalIncome: '0', economicExpenses: '2000', financingFees: '2000',
    });
    const separate = confirmed(projectLedger({ ...snapshot(), events: [{ ...header, id: 'fee', kind: 'fee', amount: '8' }] }));
    expect(separate.balances.tracked).toBe('-8');
    expect(separate.flows).toMatchObject({ transactionFees: '8', economicExpenses: '8', ordinaryExpenses: '0' });
    expect(separate.counts.transactions).toBe(1);
  });
});

describe('T31-05/08 · cakupan dan batas arsip', () => {
  test.each(fixture.archive.filter(row => row.recorded !== null))('$id', row => {
    const source = account(bank);
    const input = snapshot({ [bank]: row.recorded!, [savings]: row.other });
    const events: LedgerEvent[] = [];
    if (row.action === 'transfer') {
      events.push({ ...header, id: 'transfer', kind: 'transfer', date: row.balanceDate, destination: savings,
        sent: row.sent!, received: row.received, fee: row.fee });
    }
    if (row.action === 'adjust') {
      events.push({ ...header, id: 'adjust', kind: 'adjustment', date: row.balanceDate,
        delta: value(adjustmentDelta(row.recorded, row.observed)) });
    }
    const changes: AccountStatusChange[] = row.action === 'hide'
      ? [{ status: 'hidden', effectiveOn: row.balanceDate }] : [];
    if (row.expected.archiveEligible || row.action === 'confirm_archive') {
      changes.push(archive(row.archiveDate, row.balanceDate));
    }
    const result = checkPermutations({
      ...input, accounts: [{ ...source, statusChanges: changes }, account(savings, 'savings')], events,
    });
    if (row.action === 'confirm_archive' && !row.expected.archiveEligible) {
      expect(result).toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'invalid_evidence' }] });
      return;
    }
    const ledger = confirmed(result);
    expect(amounts(ledger)).toEqual({ [bank]: row.expected.recorded, [savings]: row.expected.other });
    expect(ledger.balances.tracked).toBe(row.expected.cash);
    expect(ledger.counts.transactions + ledger.counts.adjustments).toBe(row.expected.posts);
    expect(ledger.balances.accounts[0].status).toBe(row.expected.hidden ? 'hidden' :
      row.expected.archiveEligible ? 'archived' : 'active');
    if (row.expected.archiveEligible) {
      expect(ledger.coverage.archiveBoundaries).toMatchObject([{ status: 'verified', evidenceAsOf: row.balanceDate }]);
    }
  });

  const boundary = archive('2024-03-02', '2024-03-01');
  const restored: Account = { ...account(bank), statusChanges: [boundary, { status: 'active', effectiveOn: '2024-03-04' }] };
  const recorded = snapshot({ [bank]: '12500', [savings]: '0' });
  const debit = expense('actual', '12500', '2024-03-01');

  test('pembatalan atau koreksi mundur diuji pada arsip yang sudah dipulihkan, termasuk dari asOf sebelumnya', () => {
    const laterIncome = income('after-restore', '12500', '2024-03-04');
    const input = { ...recorded, accounts: [restored, account(savings, 'savings')] };
    const good = confirmed(checkPermutations({ ...input, events: [debit, laterIncome] }));
    expect(good.coverage.archiveBoundaries).toMatchObject([{ status: 'verified' }]);
    expect(good.balances.accounts[0]).toMatchObject({ status: 'active', balance: '12500' });
    for (const asOf of [start, today]) {
      for (const [events, projectedBalance] of [
        [[{ ...debit, status: 'cancelled' }, laterIncome], '12500'],
        [[{ ...debit, amount: '12499' }, laterIncome], '1'],
        [[debit, { ...header, id: 'backdated', kind: 'adjustment', delta: '-1' }, laterIncome], '-1'],
      ] as const) {
        const invalid = checkPermutations({ ...input, asOf, events });
        expect(invalid).toMatchObject({
          cashStatus: 'invalid',
          coverage: { archiveBoundaries: [{ status: 'conflict', projectedBalance }] },
          issues: [{ code: 'archive_boundary_conflict', accountId: bank, date: '2024-03-01' }],
        });
        expect(invalid).not.toHaveProperty('balances');
      }
    }
  });

  test('setiap periode arsip diperiksa setelah pemulihan', () => {
    const second = archive('2024-03-05', '2024-03-04');
    const twice = { ...restored, statusChanges: [...restored.statusChanges, second] };
    const input = { ...recorded, accounts: [twice, account(savings, 'savings')] };
    const result = checkPermutations({ ...input, events: [debit, income('after-restore', '1', '2024-03-04')] });
    expect(result).toMatchObject({
      cashStatus: 'invalid',
      coverage: { archiveBoundaries: [{ status: 'verified' }, { status: 'conflict', projectedBalance: '1' }] },
    });
  });

  test('bukti arsip dari tanggal setelah asOf tetap memerlukan saldo harian yang representabel', () => {
    const input = snapshot({ [bank]: fixture.maxIdr });
    const accounts = [{ ...account(bank), statusChanges: [archive('2024-03-05', '2024-03-04')] }];
    const result = projectLedger({ ...input, accounts, asOf: start, events: [
      income('overflow', '1', '2024-03-01'),
      expense('first-debit', fixture.maxIdr, '2024-03-04'),
      expense('last-debit', '1', '2024-03-04'),
    ] });
    expect(result).toMatchObject({
      cashStatus: 'invalid', issues: [{ code: 'overflow', field: 'closingBalance', date: '2024-03-01' }],
    });
  });

  test('saldo pembuka yang hilang tidak dapat diganti oleh bukti Rp0', () => {
    const unknownFixture = fixture.archive.find(row => row.id === 'ARCHIVE-UNKNOWN-BALANCE')!;
    expect(unknownFixture.expected.recorded).toBeNull();
    const input = snapshot({ [bank]: '0', [savings]: unknownFixture.other });
    const result = projectLedger({
      ...input, accounts: [restored, account(savings, 'savings')],
      baseline: { ...input.baseline, initialBalances: [{ accountId: savings, amount: unknownFixture.other }] },
      events: [],
    });
    expect(result).toMatchObject({
      cashStatus: 'missing', classificationStatus: 'confirmed', coverage: {
        missingOpeningAccountIds: [bank], archiveBoundaries: [{ status: 'unverified', reason: 'missing_opening' }],
      },
    });
    expect(result).not.toHaveProperty('balances');
  });

  test('debit yang tidak diketahui memblokir bukti arsip hanya pada rekening terdampak', () => {
    const input = snapshot();
    const events: LedgerEvent[] = [{ ...header, id: 'zero', kind: 'transfer', destination: savings, sent: '1', received: '0' }];
    const result = projectLedger({ ...input, accounts: [restored, account(savings, 'savings')], events });
    expect(result).toMatchObject({
      cashStatus: 'partial', classificationStatus: 'partial',
      coverage: { archiveBoundaries: [{ status: 'unverified', reason: 'unknown_cash' }], missingCashEventIds: ['zero'] },
    });
    const archivedDestination = { ...account(savings, 'savings'), statusChanges: [{
      ...boundary, status: 'archived', evidence: { status: 'confirmed', amount: '0', asOf: '2024-03-01', accountId: savings },
    }] } as const;
    expect(projectLedger({ ...input, accounts: [account(bank), archivedDestination], events })).toMatchObject({
      cashStatus: 'partial', coverage: { archiveBoundaries: [{ status: 'verified' }] },
    });
  });

  test('batas arsip prabaseline eksplisit belum terverifikasi, termasuk arsip pada tanggal baseline', () => {
    const input = snapshot();
    const accounts = [{ ...account(bank), statusChanges: [archive(start, '2024-02-28')] }, account(savings, 'savings')];
    const legacy = income('before', '9999', '2024-02-28');
    const result = confirmed(projectLedger({ ...input, accounts, events: [legacy] }));
    expect(result.coverage.archiveBoundaries).toMatchObject([{ status: 'unverified', reason: 'outside_baseline' }]);
    expect(result.coverage.events[0]).toMatchObject({ eventId: 'before', treatment: 'outside_baseline' });
    expect(result.balances.tracked).toBe('0');
  });

  test('posting pada tanggal efektif arsip ditolak untuk sumber dan tujuan', () => {
    const input = { ...snapshot(), accounts: [restored, account(savings, 'savings')] };
    const result = checkPermutations({ ...input, events: [
      income('credit', '1', '2024-03-02'),
      { ...header, id: 'transfer', kind: 'transfer', account: savings, destination: bank, sent: '1', date: '2024-03-03' },
    ] });
    expect(result.cashStatus).toBe('invalid');
    expect(result.issues).toMatchObject([
      { code: 'account_archived', field: 'account', eventId: 'credit' },
      { code: 'account_archived', field: 'destination', eventId: 'transfer' },
    ]);
  });

  test('rekening baru masuk tepat pada tanggal buka dengan saldo awal Rp0', () => {
    const input = snapshot({ [bank]: '5' });
    const opened = value(openAccountAfterBaseline(input.accounts, input.baseline, {
      id: savings, type: 'savings', label: 'Tabungan', openedOn: '2024-03-03', today,
      expectedVersion: input.baseline.version,
    }));
    const incoming = income('after-open', '4', '2024-03-03', savings);
    const result = confirmed(projectLedger({ ...input, ...opened, events: [incoming] }));
    expect(amounts(result)).toEqual({ [bank]: '5', [savings]: '4' });
    expect(result.balances.tracked).toBe('9');
    const earlier = confirmed(projectLedger({ ...input, ...opened, asOf: '2024-03-02', events: [incoming] }));
    expect(amounts(earlier)).toEqual({ [bank]: '5' });
    expect(earlier.coverage.events[0].treatment).toBe('after_as_of');
    expect(projectLedger({ ...input, ...opened, events: [{ ...incoming, date: '2024-03-02' }] }))
      .toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'account_not_open', accountId: savings }] });
  });

  test('batal dan karantina mempertahankan referensi tanpa efek, termasuk setelah hari bisnis maju', () => {
    const input = snapshot();
    const events = [
      { ...income('old', '3', '2024-02-28'), status: 'imported' },
      { ...income('cancel', '4'), status: 'cancelled' },
      { ...income('quarantine', '5', '2024-03-06'), status: 'quarantined' },
      { ...income('import', '6', '2024-03-02'), status: 'imported' },
    ] as const;
    const first = confirmed(projectLedger({ ...input, events }));
    const next = confirmed(projectLedger({ ...input, asOf: '2024-03-07', today: '2024-03-07', events }));
    expect(first.balances).toEqual(next.balances);
    expect(first.balances.tracked).toBe('6');
    expect(first.counts.transactions).toBe(1);
    expect(first.coverage.events.map(row => row.treatment)).toEqual([
      'outside_baseline', 'cancelled', 'effective', 'quarantined',
    ]);
    expect(first.coverage.events).toEqual(next.coverage.events);
  });
});

describe('T31-02/12 · validasi dan batas eksak', () => {
  test('penjumlahan eksak terjadi sebelum batas akhir hari, di kedua arah', () => {
    const maximum = fixture.maxIdr;
    for (const [opening, delta, first, second] of [
      [maximum, '-1', income('a-in', '1'), expense('b-out', '1')],
      ['-' + maximum, '1', expense('a-out', '1'), income('b-in', '1')],
    ] as const) {
      const input = snapshot({ [bank]: opening, [other]: '0' });
      const events = [first, second, { ...header, id: 'delta', kind: 'adjustment', delta }] as const;
      const result = confirmed(checkPermutations({ ...input, events }));
      expect(result.balances.tracked).toBe((BigInt(opening) + BigInt(delta)).toString());
      expect(result.counts).toEqual({ transactions: 2, adjustments: 1 });
      const neutral = confirmed(checkPermutations({ ...input, events: events.slice(0, 2) }));
      expect(neutral.balances.tracked).toBe(opening);
    }
  });

  test('perubahan pada hari berikutnya tidak menghapus overflow penutupan sebelumnya', () => {
    const input = snapshot({ [bank]: fixture.maxIdr });
    const positive = checkPermutations({ ...input, events: [income('increase', '1'), expense('undo', '1', '2024-03-01')] });
    const negative = checkPermutations({ ...snapshot({ [bank]: '-' + fixture.maxIdr }), events: [
      expense('decrease', '1'), income('undo', '1', '2024-03-01'),
    ] });
    for (const result of [positive, negative]) {
      expect(result).toMatchObject({ cashStatus: 'invalid', issues: expect.arrayContaining([
        expect.objectContaining({ code: 'overflow', field: 'closingBalance', date: start, accountId: bank }),
      ]) });
      expect(result).not.toHaveProperty('balances');
    }
  });

  test('batas atomik, subtotal rekening dan subtotal arus berlaku secara terpisah', () => {
    const maximum = fixture.maxIdr;
    expect(projectLedger({ ...snapshot(), events: [{ ...expense('too-large', maximum), fee: '1' }] }))
      .toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'overflow', field: 'posting', eventId: 'too-large' }] });
    expect(projectLedger({ ...snapshot({ [bank]: maximum, [savings]: '0' }), events: [
      income('savings-credit', '1', start, savings),
    ] })).toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'overflow', field: 'tracked', date: start }] });
    expect(projectLedger({ ...snapshot({ [bank]: maximum, [other]: '0', [savings]: '-' + maximum }), events: [
      income('op-credit', '1', start, other),
    ] })).toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'overflow', field: 'operational', date: start }] });
    expect(projectLedger({ ...snapshot(), events: [
      income('large', maximum), expense('offset', maximum), income('small', '1'),
    ] })).toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'overflow', field: 'externalIncome', date: today }] });
  });

  const validTransfer = { ...header, id: 'transfer', kind: 'transfer', destination: savings, sent: '10' } as const;
  test.each([
    [income('', '1'), 'invalid_id'],
    [{ ...income('foreign', '1'), account: 'unknown' }, 'unknown_account'],
    [{ ...income('status', '1'), status: 'unknown' }, 'invalid_status'],
    [{ ...income('kind', '1'), kind: 'unknown' }, 'invalid_kind'],
    [income('future', '1', '2024-03-06'), 'future'],
    [income('impossible-date', '1', '2024-02-30'), 'invalid_date'],
    [income('decimal', '1.5', '2024-02-28'), 'invalid_format'],
    [{ ...income('cancelled-invalid', '-1'), status: 'cancelled' }, 'invalid_sign'],
    [{ ...income('quarantine-invalid', '1'), status: 'quarantined', account: 'unknown' }, 'unknown_account'],
    [{ ...validTransfer, destination: bank }, 'same_account'],
    [{ ...validTransfer, received: '11' }, 'received_exceeds_sent'],
    [{ ...validTransfer, observedDebit: '9' }, 'cash_fact_conflict'],
    [{ ...validTransfer, received: null }, 'missing'],
    [{ ...header, id: 'no-difference', kind: 'adjustment', delta: '0' }, 'zero_adjustment'],
    [{ ...header, id: 'loan', kind: 'disbursement', debtId: 'debt', gross: '10', observedNet: '9', withheldFee: '2' },
      'cash_fact_conflict'],
    [{ ...header, id: 'repay', kind: 'repayment', debtId: 'debt', principal: '10', interest: '1', admin: '0', penalty: '0',
      observedDebit: '10' }, 'cash_fact_conflict'],
  ])('fakta %j menghasilkan %s', (event, code) => {
    const result = checkPermutations({ ...snapshot(), events: [event as LedgerEvent, income('normal', '2')] });
    expect(result).toMatchObject({ cashStatus: 'invalid', classificationStatus: 'invalid', issues: [{ code }] });
    expect(result).not.toHaveProperty('balances');
  });

  test('ID transaksi yang sama tidak boleh dihitung ulang meski faktanya identik, batal, atau historis', () => {
    const first = income('duplicate', '1', '2024-02-28');
    for (const copy of [first, { ...first, status: 'cancelled', amount: '2' }] as const) {
      expect(checkPermutations({ ...snapshot(), events: [first, copy] })).toMatchObject({
        cashStatus: 'invalid', issues: [{ code: 'duplicate_id', eventId: first.id }],
      });
    }
  });

  test('tanggal sebelum baseline, mendatang, draf kosong, dan snapshot invalid dibedakan', () => {
    const input = snapshot();
    expect(projectLedger({ ...input, asOf: '2024-02-28', events: [] }).cashStatus).toBe('outside_baseline');
    expect(projectLedger({ ...input, asOf: '2024-03-06', events: [] }).cashStatus).toBe('future');
    const draft = value(createBaselineDraft(start));
    const draftee = projectLedger({ ...input, baseline: draft, events: [] });
    expect(draftee).toMatchObject({ cashStatus: 'missing', classificationStatus: 'confirmed' });
    expect(draftee).not.toHaveProperty('balances');
    const duplicate = projectLedger({ ...input, accounts: [...input.accounts, input.accounts[0]], events: [] });
    expect(duplicate).toMatchObject({ cashStatus: 'invalid', issues: [{ code: 'duplicate_id' }] });
  });

  test('revisi saldo awal yang sah efektif sekali dan perubahan fakta awal tanpa revisi ditolak', () => {
    const input = snapshot({ [bank]: '10000' });
    const revised = value(reviseOpeningBalance(input.accounts, input.baseline, {
      accountId: bank, amount: '10500', reason: 'Perbaiki saldo pembuka', operationId: 'opening-revision',
      actorId: 'owner', recordedAt: '2024-03-02T09:00:00Z', today, expectedVersion: input.baseline.version,
    }));
    const ledger = confirmed(projectLedger({ ...input, baseline: revised, events: [income('posted', '1')] }));
    expect(ledger.balances.tracked).toBe('10501');
    expect(ledger.flows.signedAdjustments).toBe('0');
    expect(ledger.counts).toEqual({ transactions: 1, adjustments: 0 });
    const tampered = { ...input.baseline, initialBalances: [{ accountId: bank, amount: '10500' }] };
    expect(projectLedger({ ...input, baseline: tampered, events: [] })).toMatchObject({
      cashStatus: 'invalid', issues: [{ code: 'invalid_audit', field: 'confirmation' }],
    });
  });
});
