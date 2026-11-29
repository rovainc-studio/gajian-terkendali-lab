import { describe, expect, test } from 'vitest';
import fixture from '../../docs/audit/fixtures/m3_1.json';
import {
  archiveAccount, assessArchive, openAccount, readAccountRegistry, renameAccount,
  reorderAccounts, restoreAccount, setAccountVisibility,
} from '../../engineering/m3_1-native/account-registry';
import type { Account, BalanceEvidence } from '../../engineering/m3_1-native/account-registry';

const openedOn = '2024-02-29';
const today = '2024-03-04';

function account(id: string, order = 0): Account {
  return { id, label: id, openedOn, type: 'operational', order, statusChanges: [] };
}

function evidence(accountId: string, asOf: string, amount: unknown): BalanceEvidence {
  return amount === null ? { accountId, asOf, status: 'unknown' } :
    { accountId, asOf, status: 'confirmed', amount };
}

function value<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function capacityDataset(visible: number, hidden: number, archived: number): Account[] {
  const visibleRows = Array.from({ length: visible }, (_, index) => account(`visible-${index}`, index));
  const hiddenRows: Account[] = Array.from({ length: hidden }, (_, index) => ({
    ...account(`hidden-${index}`, visible + index), statusChanges: [{ status: 'hidden', effectiveOn: openedOn }],
  }));
  const archivedRows: Account[] = Array.from({ length: archived }, (_, index) => {
    const row = account(`archived-${index}`, visible + hidden + index);
    const year = 1901 + Math.floor(index / 10);
    return { ...row, openedOn: `${year}-01-01`, statusChanges: [{
      status: 'archived', effectiveOn: `${year}-01-02`,
      evidence: { accountId: row.id, status: 'confirmed', asOf: `${year}-01-01`, amount: '0' },
    }] };
  });
  return [...visibleRows, ...hiddenRows, ...archivedRows];
}

describe('T31-04 / T31-16 · kapasitas dan referensi sintetis', () => {
  test.each(fixture.capacity)('$id', ({ visible, hidden, archived, action, expected }) => {
    const originals = capacityDataset(visible, hidden, archived);
    const references = originals.slice(visible + hidden).map(row => row.id);
    function check(input: readonly Account[]) {
      const before = value(readAccountRegistry(input, today));
      expect(before.activeCount).toBe(visible + hidden);
      let records = input;
      const candidate = { id: 'added', label: 'Ditambahkan', openedOn: today, type: 'savings' } as const;
      switch (action) {
        case 'add': {
          const result = openAccount(records, candidate, today);
          if (expected.result === 'active_limit') {
            expect(result).toMatchObject({ ok: false, error: { code: expected.result } });
          } else {
            records = value(result);
            expect(records.some(row => row.id === candidate.id)).toBe(true);
          }
          break;
        }
        case 'restore': {
          const result = restoreAccount(records, { accountId: references[0], effectiveOn: today, today });
          if (expected.result === 'active_limit') {
            expect(result).toMatchObject({ ok: false, error: { code: expected.result } });
          } else {
            records = value(result);
            expect(records.find(row => row.id === references[0])?.statusChanges.map(change => change.status))
              .toEqual(['archived', 'active']);
          }
          break;
        }
        case 'archive_zero_then_add': {
          const accountId = 'visible-0';
          records = value(archiveAccount(records, {
            accountId, today, effectiveOn: today, evidence: evidence(accountId, '2024-03-03', '0'),
          }));
          records = value(openAccount(records, candidate, today));
          break;
        }
        case 'read':
          if (expected.result === 'active_limit_review') expect(before.capacity).toBe(expected.result);
          break;
        default:
          throw new Error(`Kasus kapasitas tidak dikenal: ${action}`);
      }
      const after = value(readAccountRegistry(records, today));
      expect(after.activeCount).toBe(expected.active);
      expect(after.archivedCount).toBe(expected.archived);
      const ids = new Set(after.accounts.map(row => row.account.id));
      expect(ids.size).toBe(after.accounts.length);
      expect(references.filter(id => ids.has(id))).toHaveLength(expected.historyRefs);
      return after;
    }
    expect(check([...originals].reverse())).toEqual(check(originals));
  });

  test('saldo kapasitas mengikuti batas efektif dan memeriksa pembukaan mundur', () => {
    const records = Array.from({ length: 50 }, (_, index) => ({
      ...account(`row-${index}`, index), openedOn: today,
    }));
    expect(value(readAccountRegistry(records, '2024-03-03')).activeCount).toBe(0);
    expect(value(readAccountRegistry(records, today)).capacity).toBe('full');
    expect(openAccount(records, account('backdated'), today))
      .toMatchObject({ ok: false, error: { code: 'active_limit' } });
  });
});

describe('T31-04 / T31-12 · identitas dan urutan rekening', () => {
  test.each(['', ' acct-1', 'acct 1', 'acct-1\n', 'é'])('tolak ID %j', id => {
    expect(openAccount([], account(id), today)).toMatchObject({ ok: false, error: { code: 'invalid_id' } });
  });

  test('ID arsip tetap terpakai dan label dibandingkan dengan trim, NFC dan kapital', () => {
    const archived = value(archiveAccount([{ ...account('old'), label: 'Café' }], {
      accountId: 'old', effectiveOn: today, today, evidence: evidence('old', '2024-03-03', '0'),
    }));
    expect(openAccount(archived, { ...account('new'), label: '  CAFE\u0301  ' }, today))
      .toMatchObject({ ok: false, error: { code: 'duplicate_label' } });
    expect(openAccount(archived, { ...account('old'), label: 'Baru' }, today))
      .toMatchObject({ ok: false, error: { code: 'duplicate_id' } });
    expect(value(openAccount([], { ...account('a'), label: '  Cafe\u0301  ' }, today))[0].label)
      .toBe('Cafe\u0301');
  });

  test('rename dan reorder mempertahankan ID, tipe dan riwayat', () => {
    const records = capacityDataset(1, 1, 1);
    const renamed = value(renameAccount(records, 'visible-0', '  Belanja  ', today));
    const reordered = value(reorderAccounts(renamed, ['archived-0', 'hidden-0', 'visible-0'], today));
    expect(reordered.map(row => [row.id, row.label, row.order, row.type, row.statusChanges])).toEqual([
      ['archived-0', 'archived-0', 0, 'operational', records[2].statusChanges],
      ['hidden-0', 'hidden-0', 1, 'operational', records[1].statusChanges],
      ['visible-0', 'Belanja', 2, 'operational', []],
    ]);
    expect(renameAccount(reordered, 'visible-0', ' HIDDEN-0 ', today))
      .toMatchObject({ ok: false, error: { code: 'duplicate_label' } });
    expect(reorderAccounts(renamed, ['visible-0', 'hidden-0'], today))
      .toMatchObject({ ok: false, error: { code: 'invalid_order' } });
  });

  test('anomali snapshot menghasilkan error yang sama pada permutasi', () => {
    const rows = [account('a'), account('a', 1), { ...account('b'), label: ' A ' }];
    const expected = { ok: false, error: { code: 'duplicate_id', field: 'id', accountId: 'a' } };
    expect(readAccountRegistry(rows, today)).toEqual(expected);
    expect(readAccountRegistry([...rows].reverse(), today)).toEqual(expected);
    const invalid = { ...account('a'), statusChanges: [{ status: 'foreign', effectiveOn: today }] };
    expect(readAccountRegistry([invalid as unknown as Account], today))
      .toMatchObject({ ok: false, error: { code: 'invalid_status' } });
  });

  test('rekening baru berlaku sejak tanggal pembukaan yang valid', () => {
    const newAccount = { ...account('bank'), openedOn: '2024-02-29' };
    const rows = value(openAccount([], newAccount, today));
    expect(value(readAccountRegistry(rows, '2024-02-28')).accounts[0].status).toBe('not_open');
    expect(value(readAccountRegistry(rows, '2024-02-29')).accounts[0].status).toBe('active');
    expect(openAccount([], { ...newAccount, openedOn: '2023-02-29' }, today))
      .toMatchObject({ ok: false, error: { code: 'invalid_date' } });
    expect(openAccount([], { ...newAccount, openedOn: '2024-03-05' }, today))
      .toMatchObject({ ok: false, error: { code: 'future' } });
  });
});

describe('T31-05 · arsip dan pemulihan', () => {
  test.each(fixture.archive)('$id', ({ action, recorded, balanceDate, archiveDate, expected }) => {
    const bank = { ...account('bank'), type: 'savings' } as const;
    const references = [{ id: expected.debtRef, accountId: bank.id }];
    // Fixture yang sudah memuat transfer/penyesuaian memberikan hasil observasi sebagai bukti eksternal.
    const known = action === 'transfer' || action === 'adjust' ? expected.recorded : recorded;
    const input = {
      accountId: bank.id, effectiveOn: archiveDate, today, evidence: evidence(bank.id, balanceDate, known),
    };
    const assessment = value(assessArchive([bank], input));
    expect(assessment.eligible).toBe(expected.archiveEligible);
    if (!assessment.eligible) {
      const result = archiveAccount([bank], input);
      expect(result).toMatchObject({
        ok: false, error: { code: assessment.code },
        archive: { guidance: ['record_actual_transfer', 'reconcile_balance', 'hide_account'] },
      });
      if (assessment.code === 'balance_nonzero') expect(assessment.recordedAmount).toBe(known);
    }
    let rows: readonly Account[] = [bank];
    if (action === 'hide') rows = value(setAccountVisibility(rows, { ...input, hidden: true }));
    if (action === 'confirm_archive' && assessment.eligible) rows = value(archiveAccount(rows, input));
    const view = value(readAccountRegistry(rows, archiveDate));
    expect(view.activeCount === 1).toBe(expected.active);
    expect(view.accounts[0].status === 'hidden').toBe(expected.hidden);
    expect(view.accounts[0].account.type).toBe('savings');
    expect(references[0].accountId).toBe(view.accounts[0].account.id);
    expect(bank.statusChanges).toEqual([]);
  });

  test('perubahan pada tanggal sama mengikuti urutan logis yang tersimpan', () => {
    const input = { accountId: 'bank', effectiveOn: today, today };
    const hidden = value(setAccountVisibility([account(input.accountId)], { ...input, hidden: true }));
    const archived = value(archiveAccount(hidden, { ...input, evidence: evidence('bank', '2024-03-03', '0') }));
    const restored = value(restoreAccount(archived, input));
    const changes = restored[0].statusChanges;
    expect(changes.map(change => [change.status, change.sequence ?? 0]))
      .toEqual([['hidden', 0], ['archived', 1], ['active', 2]]);
    expect(value(readAccountRegistry([{ ...restored[0], statusChanges: [...changes].reverse() }], today))
      .accounts[0]).toEqual({ account: restored[0], status: 'active' });
    expect(readAccountRegistry([{ ...restored[0], statusChanges: [changes[0], changes[0]] }], today))
      .toMatchObject({ ok: false, error: { code: 'duplicate_effective_date' } });
  });

  test('bukti nol terikat pada rekening dan akhir hari sebelumnya, lalu ID pulih', () => {
    const bank = account('bank');
    const input = { accountId: bank.id, effectiveOn: '2024-03-01', today };
    const source = [bank];
    expect(archiveAccount(source, { ...input, evidence: evidence('other', openedOn, '0') }))
      .toMatchObject({ ok: false, error: { code: 'invalid_evidence' } });
    expect(archiveAccount(source, { ...input, evidence: evidence(bank.id, openedOn, 0) }))
      .toMatchObject({ ok: false, error: { code: 'invalid_format' } });
    expect(archiveAccount(source, input)).toMatchObject({ ok: false, error: { code: 'balance_unknown' } });
    const archived = value(archiveAccount(source, { ...input, evidence: evidence(bank.id, openedOn, '0') }));
    const restored = value(restoreAccount(archived, { ...input, effectiveOn: today }));
    const restoredWithShuffledTimeline = [{ ...restored[0], statusChanges: [...restored[0].statusChanges].reverse() }];
    for (const [day, status] of [[openedOn, 'active'], [input.effectiveOn, 'archived'], [today, 'active']]) {
      const view = value(readAccountRegistry(restoredWithShuffledTimeline, day));
      expect(view.accounts[0]).toEqual({ account: restored[0], status });
    }
  });
});
