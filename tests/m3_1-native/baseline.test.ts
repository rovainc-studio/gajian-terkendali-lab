import { describe, expect, test } from 'vitest';
import fixture from '../../docs/audit/fixtures/m3_1.json';
import { archiveAccount, renameAccount, reorderAccounts } from '../../engineering/m3_1-native/account-registry';
import {
  confirmBaseline, createBaselineDraft, markCommittedHistory, openAccountAfterBaseline,
  projectOpenings, reviseOpeningBalance, updateBaselineDraft,
} from '../../engineering/m3_1-native/baseline';
import type { Account, AccountType } from '../../engineering/m3_1-native/account-registry';
import type { OpeningBalance } from '../../engineering/m3_1-native/baseline';

const today = '2024-03-04';
const baselineDate = '2024-02-29';
const confirm = { operationId: 'confirm-1', actorId: 'owner', recordedAt: '2024-03-04T09:00:00Z' };
const noHistory = { coverage: 'complete', records: [] } as const;
const edit = { history: noHistory, operationId: 'edit-1', actorId: 'owner', recordedAt: '2024-03-04T11:00:00Z', today };
const bankId = 'acct-bank';
const bank: Account = {
  id: bankId, label: 'Bank', type: 'operational', openedOn: '2024-02-28', order: 0, statusChanges: [],
};

function value<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function fixtureOpening(id: string, checkpointId: string) {
  const scenario = fixture.ledgers.find(row => row.id === id);
  const checkpoint = scenario?.checkpoints.find(row => row.id === checkpointId);
  if (!scenario || !checkpoint?.expected.accounts) throw new Error(`Fixture opening absen: ${id}/${checkpointId}`);
  const records: Account[] = scenario.accounts.map(({ id, type }, order) => ({
    ...bank, id, label: id, type: type as AccountType, order,
  }));
  const balances = scenario.accounts.map(({ id, opening }) => ({ accountId: id, amount: opening }));
  return { records, balances, date: scenario.baseline, expected: checkpoint.expected };
}

function activate(records: readonly Account[], balances: readonly OpeningBalance[], date = baselineDate) {
  return value(confirmBaseline(records, value(createBaselineDraft(date, balances)), {
    ...confirm, expectedVersion: 0, today, payload: { date, balances },
  }));
}

describe('T31-03 / T31-04 / T31-08 · baseline dan posisi pembukaan', () => {
  test.each([['ZERO-BASELINE', 'confirmed'], ['CASH-JOURNEY', 'opening']])('%s / %s', (id, checkpoint) => {
    const { records, balances, date, expected } = fixtureOpening(id, checkpoint);
    const active = activate(records, balances, date);
    const actual = projectOpenings(records, active, date, today);
    expect(actual.status).toBe('confirmed');
    if (actual.status !== 'confirmed') return;
    expect(Object.fromEntries(actual.positions.map(row => [row.accountId, row.amount]))).toEqual(expected.accounts);
    expect(actual).toMatchObject({
      operational: expected.operational, savings: expected.savings, tracked: expected.cash,
    });
    expect(activate([...records].reverse(), [...balances].reverse(), date)).toEqual(active);
    expect(projectOpenings([...records].reverse(), {
      ...active, initialBalances: [...active.initialBalances].reverse(),
    }, date, today)).toEqual(actual);
  });

  test('draf kosong, nol eksplisit dan konfirmasi ulang dengan ID operasi sama', () => {
    const draft = value(createBaselineDraft(baselineDate, [{ accountId: bankId, amount: '' }]));
    const input = { ...confirm, expectedVersion: draft.version, today, payload: draft };
    expect(projectOpenings([bank], draft, today, today)).toEqual({
      status: 'missing', reason: 'draft', accountIds: [bankId],
    });
    expect(confirmBaseline([bank], draft, input)).toEqual({
      ok: false, error: { code: 'missing', field: 'balances', accountId: bankId },
    });
    const filled = value(updateBaselineDraft(draft, {
      date: baselineDate, balances: [{ accountId: bankId, amount: '0' }], expectedVersion: draft.version,
    }));
    expect(projectOpenings([bank], filled, today, today))
      .toEqual({ status: 'missing', reason: 'draft', accountIds: [] });
    expect(confirmBaseline([bank], filled, input)).toMatchObject({ ok: false, error: { code: 'stale_version' } });
    const request = { ...input, expectedVersion: filled.version, payload: filled };
    const active = value(confirmBaseline([bank], filled, request));
    const retry = confirmBaseline([bank], active, { ...request, recordedAt: Date.parse(request.recordedAt) });
    expect(value(retry)).toBe(active);
    expect(confirmBaseline([bank], active, { ...request, actorId: 'different-actor' }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(active.confirmation).toMatchObject({ operationId: request.operationId, version: 2, expectedVersion: 1 });
  });

  test('tanggal awal inklusif, prabaseline tanpa angka, dan hari berikutnya hanya posisi pembukaan', () => {
    const { records, balances, date, expected } = fixtureOpening('CASH-JOURNEY', 'opening');
    const active = activate(records, balances, date);
    const before = fixture.ledgers[0].checkpoints.find(row => row.id === 'before')!;
    expect(projectOpenings(records, active, before.asOf, today)).toEqual({ status: 'outside_baseline' });
    expect(projectOpenings(records, active, '2024-03-01', today))
      .toMatchObject({ status: 'confirmed', tracked: expected.cash });
    expect(projectOpenings(records, active, '2024-03-05', today)).toEqual({ status: 'future' });
    expect(confirmBaseline(records, value(createBaselineDraft('2024-03-05', balances)), {
      ...confirm, expectedVersion: 0, today, payload: { date: '2024-03-05', balances },
    })).toMatchObject({ ok: false, error: { code: 'invalid_date_range' } });
    expect(confirmBaseline([], value(createBaselineDraft(date)), { ...confirm, expectedVersion: 0, today, payload: { date, balances: [] } }))
      .toMatchObject({ ok: false, error: { code: 'missing_accounts' } });
  });

  test('rename, reorder dan sembunyi menjaga proyeksi menurut ID dan tipe', () => {
    const hidden: Account = {
      ...bank, id: 'acct-hidden', label: 'Wallet', order: 1,
      statusChanges: [{ status: 'hidden', effectiveOn: baselineDate }],
    };
    const records = [bank, hidden];
    const active = activate(records, [{ accountId: bankId, amount: '20000' }, {
      accountId: hidden.id, amount: '-2000',
    }]);
    const renamed = value(renameAccount(records, bankId, 'Belanja', today));
    const reordered = value(reorderAccounts(renamed, [hidden.id, bankId], today));
    expect(projectOpenings(reordered, active, today, today))
      .toEqual(projectOpenings(records, active, today, today));
    expect(projectOpenings(reordered, active, today, today))
      .toMatchObject({ operational: '18000', savings: '0', tracked: '18000' });
  });

  test('rekening tambahan memiliki fakta Rp0 sejak pembukaan, melalui satu tindakan berversi', () => {
    const active = activate([bank], [{ accountId: bankId, amount: '-300' }]);
    const account = {
      id: 'acct-new', label: 'Tabungan baru', type: 'savings', openedOn: '2024-03-02',
      expectedVersion: active.version, today,
    } as const;
    const opened = value(openAccountAfterBaseline([bank], active, account));
    expect(opened.baseline.laterOpenings).toEqual([{ accountId: account.id, amount: '0' }]);
    expect(opened.baseline.version).toBe(active.version + 1);
    expect(projectOpenings(opened.accounts, opened.baseline, '2024-03-01', today))
      .toMatchObject({ positions: [{ accountId: bankId, amount: '-300' }], tracked: '-300' });
    expect(projectOpenings(opened.accounts, opened.baseline, account.openedOn, today)).toMatchObject({
      positions: [{ accountId: bankId, amount: '-300' }, { accountId: account.id, amount: '0', effectiveOn: account.openedOn }],
      operational: '-300', savings: '0', tracked: '-300',
    });
    expect(projectOpenings(opened.accounts, active, today, today))
      .toEqual({ status: 'missing', accountIds: [account.id], reason: 'balances' });
    expect(openAccountAfterBaseline(opened.accounts, opened.baseline, account))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    expect(openAccountAfterBaseline([bank], active, { ...account, openedOn: baselineDate }))
      .toMatchObject({ ok: false, error: { code: 'invalid_date_range' } });
  });

  test('rekening yang sudah tercatat dengan tanggal setelah baseline memerlukan angka nol eksplisit', () => {
    const later = { ...bank, id: 'later', label: 'Later', openedOn: '2024-03-02' };
    const input = { ...confirm, today, expectedVersion: 0 };
    const initial = { accountId: bankId, amount: '10' };
    const run = (balances: readonly OpeningBalance[]) =>
      confirmBaseline([bank, later], value(createBaselineDraft(baselineDate, balances)), { ...input, payload: { date: baselineDate, balances } });
    expect(run([initial])).toMatchObject({ ok: false, error: { code: 'missing', accountId: later.id } });
    expect(run([initial, { accountId: later.id, amount: '1' }]))
      .toMatchObject({ ok: false, error: { code: 'opening_requires_zero', accountId: later.id } });
    expect(value(run([initial, { accountId: later.id, amount: '0' }])).laterOpenings)
      .toEqual([{ accountId: later.id, amount: '0' }]);
  });
});

describe('T31-03 · payload konfirmasi dan retry', () => {
  const { records, balances, date } = fixtureOpening('CASH-JOURNEY', 'opening');
  const draft = value(createBaselineDraft(date, balances));
  const request = { ...confirm, expectedVersion: draft.version, today, payload: { date, balances } };
  const active = value(confirmBaseline(records, draft, request));

  test('retry kanonis memakai payload asli setelah revisi dan pembukaan baru', () => {
    const revised = value(reviseOpeningBalance(records, active, {
      ...edit, expectedVersion: active.version, accountId: bankId, amount: '130000', reason: 'Bukti baru',
    }));
    const later = value(openAccountAfterBaseline(records, revised, {
      expectedVersion: revised.version, today: '2024-03-05', id: 'new', label: 'Baru',
      type: 'savings', openedOn: '2024-03-05',
    }));
    expect(value(confirmBaseline([...later.accounts].reverse(), later.baseline, {
      ...request, actorId: ' owner ', recordedAt: Date.parse(request.recordedAt),
      payload: { date, balances: [...balances].reverse() },
    }))).toBe(later.baseline);
    expect(confirmBaseline(later.accounts, later.baseline, {
      ...request, payload: { date, balances: balances.map(row => row.accountId === bankId
        ? { ...row, amount: '130000' } : row) },
    })).toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(confirmBaseline(later.accounts, { ...later.baseline, laterOpenings: [] }, request))
      .toMatchObject({ ok: false, error: { code: 'missing', accountId: 'new' } });
  });

  test.each([
    { date: '2024-03-01', balances },
    { date, balances: balances.map((row, index) => index === 0 ? { ...row, amount: '1' } : row) },
    { date, balances: balances.map((row, index) => index === 0 ? { ...row, accountId: 'other' } : row) },
    { date, balances: balances.slice(1) },
    { date, balances: [balances[0], balances[0], balances[1]] },
    { date, balances: [...balances, { accountId: 'new', amount: '0' }] },
  ])('payload berubah dengan ID sama menghasilkan konflik', payload => {
    expect(confirmBaseline(records, active, { ...request, payload }))
      .toEqual({ ok: false, error: { code: 'operation_conflict', field: 'operationId' } });
  });

  test('versi usang ditolak dan payload dengan versi yang cocok tetap harus sama dengan draf', () => {
    const updated = value(updateBaselineDraft(draft, {
      date, expectedVersion: draft.version, balances: balances.map(row => ({ ...row, amount: '1' })),
    }));
    expect(confirmBaseline(records, updated, request))
      .toEqual({ ok: false, error: { code: 'stale_version', field: 'expectedVersion' } });
    expect(confirmBaseline(records, updated, { ...request, expectedVersion: updated.version }))
      .toEqual({ ok: false, error: { code: 'operation_conflict', field: 'payload' } });
    expect(confirmBaseline(records, active, { ...request, expectedVersion: active.version }))
      .toEqual({ ok: false, error: { code: 'operation_conflict', field: 'operationId' } });
  });

  test('retry identik memvalidasi ulang registry, saldo, dan audit snapshot terkonfirmasi', () => {
    expect(confirmBaseline([...records, records[0]], active, request))
      .toMatchObject({ ok: false, error: { code: 'duplicate_id' } });
    expect(confirmBaseline(records, { ...active, initialBalances: active.initialBalances.slice(1) }, request))
      .toMatchObject({ ok: false, error: { code: 'missing' } });
    expect(confirmBaseline(records, { ...active, initialBalances: [...active.initialBalances, balances[0]] }, request))
      .toMatchObject({ ok: false, error: { code: 'duplicate_opening' } });
    expect(confirmBaseline(records, {
      ...active, initialBalances: active.initialBalances.map(row => ({ ...row, amount: '1' })),
    }, request)).toMatchObject({ ok: false, error: { code: 'invalid_audit' } });
    expect(confirmBaseline(records, {
      ...active, confirmation: { ...active.confirmation, version: active.version + 1 },
    }, request)).toMatchObject({ ok: false, error: { code: 'invalid_audit' } });
  });
});

describe('T31-07 · revisi awal dan audit', () => {
  const editable = fixture.adjustments.find(row => row.id === 'ADJUST-OPENING')!;
  const locked = fixture.adjustments.find(row => row.id === 'ADJUST-OPENING-LOCKED')!;
  const reason = 'Koreksi bukti rekening';

  test('revisi sebelum histori menulis audit dan mempertahankan versi sebelumnya', () => {
    const baseline = activate([bank], [{ accountId: bankId, amount: editable.opening }]);
    const input = { ...edit, accountId: bankId, amount: editable.observed, reason, expectedVersion: editable.previewVersion };
    const revised = value(reviseOpeningBalance([bank], baseline, input));
    expect(revised.revisions).toHaveLength(editable.expected.openingRevisions);
    expect(revised.revisions[0]).toMatchObject({
      version: 2, expectedVersion: 1, accountId: bankId, operationId: input.operationId,
      actorId: edit.actorId, recordedAt: '2024-03-04T11:00:00.000Z', reason,
      before: editable.opening, after: editable.expected.opening, delta: editable.expected.previewDelta,
    });
    expect(revised.initialBalances).toEqual(baseline.initialBalances);
    expect(projectOpenings([bank], revised, today, today))
      .toMatchObject({ status: 'confirmed', tracked: editable.expected.cash });
    expect(value(reviseOpeningBalance([bank], revised, input))).toBe(revised);
    expect(reviseOpeningBalance([bank], revised, { ...input, amount: '11000' }))
      .toMatchObject({ ok: false, error: { code: 'operation_conflict' } });
    expect(reviseOpeningBalance([bank], revised, { ...input, operationId: 'edit-stale' }))
      .toMatchObject({ ok: false, error: { code: 'stale_version' } });
    const higher = value(reviseOpeningBalance([bank], revised, {
      ...input, amount: '12000', operationId: 'edit-2', expectedVersion: revised.version,
    }));
    expect(projectOpenings([bank], { ...higher, revisions: [...higher.revisions].reverse() }, today, today))
      .toMatchObject({ status: 'confirmed', tracked: '12000' });
    const retryAfterNewRevision = value(reviseOpeningBalance([bank], higher, input));
    expect(retryAfterNewRevision).toBe(higher);
    expect(value(reviseOpeningBalance([bank], higher, {
      ...input, amount: '12000', operationId: 'no-diff', reason: '', expectedVersion: higher.version,
    }))).toBe(higher);
  });

  test.each(['posted', 'cancelled', 'imported'] as const)('histori %s mengunci pembukaan dan tanggal', status => {
    const baseline = activate([bank], [{ accountId: bankId, amount: locked.opening }]);
    const committed = value(markCommittedHistory(baseline, { id: 'history-1', status }));
    expect(value(markCommittedHistory(committed, { id: 'history-1', status: 'cancelled' }))).toBe(committed);
    const result = reviseOpeningBalance([bank], committed, {
      ...edit, accountId: bankId, amount: locked.observed, reason, expectedVersion: locked.previewVersion,
      history: { coverage: 'complete', records: [{ id: 'history-1', status: 'cancelled' }] },
    });
    expect(result).toMatchObject({ ok: false, error: { code: locked.expected.result } });
    expect(committed.revisions).toHaveLength(locked.expected.openingRevisions);
    expect(projectOpenings([bank], committed, today, today))
      .toMatchObject({ status: 'confirmed', tracked: locked.expected.cash });
    expect(updateBaselineDraft(committed, {
      date: '2024-03-02', expectedVersion: committed.version, balances: baseline.initialBalances,
    })).toMatchObject({ ok: false, error: { code: 'baseline_locked' } });
  });

  test('tanggal snapshot yang berbeda dari bukti aktivasi tidak menghasilkan saldo resmi', () => {
    const start = activate([bank], [{ accountId: bankId, amount: '0' }]);
    expect(projectOpenings([bank], { ...start, date: '2024-03-02' }, today, today))
      .toEqual({ status: 'invalid', error: { code: 'invalid_audit', field: 'confirmation' } });
  });

  test('perubahan pembukaan yang merusak batas arsip ditolak', () => {
    const start = activate([bank], [{ accountId: bankId, amount: '0' }]);
    const archived = value(archiveAccount([bank], {
      accountId: bankId, today, effectiveOn: '2024-03-02',
      evidence: { status: 'confirmed', accountId: bankId, amount: '0', asOf: '2024-03-01' },
    }));
    expect(reviseOpeningBalance(archived, start, {
      ...edit, accountId: bankId, amount: '1', reason, expectedVersion: start.version,
    })).toMatchObject({ ok: false, error: { code: 'archive_boundary_conflict' } });
    expect(projectOpenings(archived, start, today, today)).toMatchObject({ status: 'confirmed', tracked: '0' });
  });
});

describe('T31-12 · fakta hilang, anomali dan agregasi eksak', () => {
  const balances = [{ accountId: bankId, amount: '3' }];
  const active = activate([bank], balances);

  test.each([
    { balances: [], status: 'missing' },
    { balances: [{ accountId: bankId, amount: null }], status: 'missing' },
    { balances: [{ accountId: bankId, amount: 0 }], status: 'invalid', code: 'invalid_format' },
    { balances: [{ accountId: bankId, amount: '1.5' }], status: 'invalid', code: 'invalid_format' },
    { balances: [balances[0], { accountId: 'other', amount: '0' }], status: 'invalid', code: 'unknown_account' },
    { balances: [balances[0], { accountId: '', amount: '0' }], status: 'invalid', code: 'invalid_id' },
    { balances: [balances[0], { accountId: bankId, amount: '4' }], status: 'invalid', code: 'duplicate_opening' },
  ])('status $status dari fakta $balances', ({ balances: rows, status, code }) => {
    const first = projectOpenings([bank], { ...active, initialBalances: rows }, today, today);
    const second = projectOpenings([bank], { ...active, initialBalances: [...rows].reverse() }, today, today);
    expect(first).toEqual(second);
    expect(first).not.toHaveProperty('tracked');
    if (status === 'missing') {
      expect(first).toEqual({ status, reason: 'balances', accountIds: [bankId] });
    } else {
      expect(first).toMatchObject({ status, error: { code } });
      const draft = value(createBaselineDraft(baselineDate, rows));
      expect(confirmBaseline([bank], draft, { ...confirm, today, expectedVersion: 0, payload: draft }))
        .toMatchObject({ ok: false, error: { code } });
    }
  });

  test('duplikat rekening memblokir angka resmi', () => {
    expect(projectOpenings([bank, { ...bank, label: 'Other' }], active, today, today))
      .toEqual({ status: 'invalid', error: { code: 'duplicate_id', field: 'id', accountId: bankId } });
  });

  test.each(fixture.money.filter(row => row.operation === 'sum' && row.terms?.length))('$id', ({ terms, expected }) => {
    if (!terms) throw new Error('Fixture penjumlahan belum lengkap');
    const accounts = terms.map((_, order): Account => ({ ...bank, id: `acct-${order}`, label: `Rekening ${order}`, order }));
    const rows = terms.map((amount, i) => ({ accountId: accounts[i].id, amount }));
    const draft = value(createBaselineDraft(baselineDate, rows));
    const result = confirmBaseline(accounts, draft, { ...confirm, today, expectedVersion: 0, payload: draft });
    if (expected === 'overflow') {
      expect(result).toEqual({ ok: false, error: { code: 'overflow', field: 'operational' } });
      expect(projectOpenings(accounts, {
        ...active, initialBalances: rows,
        confirmation: { ...active.confirmation, accountIds: rows.map(row => row.accountId), balances: rows },
      }, today, today)).toEqual({ status: 'invalid', error: { code: 'overflow', field: 'operational' } });
    } else {
      const baseline = value(result);
      expect(projectOpenings(accounts, baseline, today, today))
        .toMatchObject({ status: 'confirmed', operational: expected, savings: '0', tracked: expected });
      expect(projectOpenings([...accounts].reverse(), {
        ...baseline, initialBalances: [...baseline.initialBalances].reverse(),
      }, today, today)).toEqual(projectOpenings(accounts, baseline, today, today));
    }
  });

  test('batas berlaku pada subtotal dan total bahkan jika nilai per rekening valid', () => {
    const auxiliary = { ...bank, id: 'savings', label: 'Savings', type: 'savings' } as const;
    const amounts = [{ accountId: bankId, amount: fixture.maxIdr }, { accountId: auxiliary.id, amount: '1' }];
    const candidate = {
      ...active, initialBalances: amounts,
      confirmation: { ...active.confirmation, accountIds: amounts.map(row => row.accountId), balances: amounts },
    };
    expect(projectOpenings([bank, auxiliary], candidate, today, today))
      .toEqual({ status: 'invalid', error: { code: 'overflow', field: 'tracked' } });
    const offset = { ...bank, id: 'offset', label: 'Offset' };
    const accounts = [offset, auxiliary, bank];
    const balanced = activate(accounts, [...amounts, { accountId: offset.id, amount: `-${fixture.maxIdr}` }]);
    expect(projectOpenings(accounts, balanced, today, today)).toMatchObject({ status: 'confirmed', operational: '0', savings: '1', tracked: '1' });
  });
});
