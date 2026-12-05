import { expect, it } from 'vitest';
import { Layout4, MemoryDevice, verifyArchive } from '../../engineering/layout4/client';
import type { Intent, RecordEntry, State } from '../../engineering/layout4/finance';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { denseOffsets } from '../../engineering/layout4/sheets-grid';
import { decode, LIMIT } from '../../engineering/layout4/wire';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, expense, opening, transfer } from './fixtures';

type Mutation<T extends Intent = Intent> = T extends Intent ? Pick<T, 'kind' | 'payload'> : never;

async function fixture(profile: 'pilot-fixture' | 'pilot-actual' = 'pilot-fixture') {
  const provider = new SheetsProvider(profile);
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, profile);
  const client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(invitation.witness);
  return { client, provider, writes: () => provider.calls.filter(call => call.channel === 'writes').length,
    state: () => decode<State>(client.device.read().state!.checkpoint),
    commit: (id: string, fields: Mutation) =>
      client.commit({ ...client.stamp(id), ...fields } as Intent),
    archive: async () => verifyArchive(workbook.binding, await client.exportArchive(), client.witness()),
  };
}

it('audits opening deltas once, preserves prior cash facts without posting, and keeps the history lock', async () => {
  const gt = await fixture();
  const revision = await gt.commit('opening-1', { kind: 'opening-revise', payload: { accountId: 'save', amount: '-50', reason: 'Bukti saldo fiktif' } });
  expect(revision.projection).toMatchObject({ tracked: '899950', operational: '900000', savings: '-50', count: 0, difference: '0' });
  expect(gt.state().baseline.revisions[0]).toMatchObject({ before: '80000', after: '-50', delta: '-80050',
    operationId: 'opening-1', actorId: 'aktor-sintetis', reason: 'Bukti saldo fiktif' });

  const draft = expense('500', '2026-10-31');
  const historical = await gt.commit('past-1', { kind: 'historical', payload: { draft, source: 'Bukti H01' } });
  expect(historical.record.historical?.event).toMatchObject({ date: '2026-10-31', amount: '500', fee: '23', status: 'imported' });
  expect(historical.projection).toEqual(revision.projection);
  const writes = gt.writes();
  await expect(gt.commit('duplicate-source', { kind: 'historical', payload: { draft, source: 'Bukti H01' } }))
    .rejects.toThrow(/sudah pernah dicatat/);
  await expect(gt.commit('wrong-date', { kind: 'historical', payload: { draft: expense(), source: 'Bukti H02' } }))
    .rejects.toThrow(/prabaseline/);
  await expect(gt.commit('opening-locked', { kind: 'opening-revise', payload: { accountId: 'ops', amount: '1', reason: 'Terlambat' } }))
    .rejects.toThrow(/Saldo awal terkunci/);
  expect(gt.writes()).toBe(writes);
  expect(gt.client.device.read().state?.pending).toBeUndefined();
  expect((await gt.archive()).projection).toEqual(revision.projection);
});

it('remaps a single historical category with stable amounts and preserves prospective defaults and source snapshots', async () => {
  const gt = await fixture();
  const original = await gt.commit('expense-a', { kind: 'post', payload: expense('500') });
  const category = gt.state().categories.find(row => row.id === 'expense-food')!;
  await gt.commit('prospective', { kind: 'category', payload: { action: 'edit', id: category.id, categoryId: category.id,
    expectedVersion: gt.client.witness().head.version, style: { name: category.name, icon: category.icon, color: category.color, budgetGroup: 'needs' } } });
  const reviewed = await gt.client.review('expense-a');
  const changed = await gt.commit('mapping-a', { kind: 'reclassify', payload: { target: reviewed, reason: 'Pemetaan bukti A', categoryId: category.id, budgetGroup: 'wants' } });
  expect(changed.projection).toEqual(original.projection);
  expect(changed.record.transaction).toMatchObject({ event: { amount: '500', fee: '23' },
    details: { category: { id: category.id, budgetGroup: 'wants' } } });
  expect(original.record.transaction!.details.category).toEqual(category);
  await expect(gt.client.review('expense-a')).rejects.toThrow(/sudah diganti/);
  expect((await gt.client.review('transaction.mapping-a')).originalId).toBe('expense-a');
  const next = await gt.commit('expense-b', { kind: 'post', payload: expense('600') });
  expect(next.record.transaction?.details.category.budgetGroup).toBe('needs');
  const nextReview = await gt.client.review('expense-b');
  await expect(gt.commit('cross-kind', { kind: 'reclassify',
    payload: { target: nextReview, categoryId: 'income-salary', reason: 'Kategori salah jenis' } })).rejects.toThrow(/tidak sah/);
  expect((await gt.archive()).projection).toMatchObject({ tracked: '978854', expenses: '1100', fees: '46', count: 2, difference: '0' });
});

it('authenticates late allocations and replaces or cancels a payment without a duplicate debit', async () => {
  const gt = await fixture();
  await gt.commit('loan', { kind: 'debt-open', payload: { label: 'Utang contoh', obligation: '500', dueOn: '2026-12-30', priorOpenedOn: '2026-10-09' } });
  const old = await gt.commit('historical-payment', { kind: 'debt-prior', payload: {
    debtId: 'loan', account: 'ops', date: '2026-10-20', observedDebit: '100',
    split: { principal: '70', interest: '20', admin: '10', penalty: '0' }, source: 'REF-100' } });
  expect(old.projection).toMatchObject({ tracked: '980000', fees: '0', difference: '0' });
  expect(old.record.priorPayment).toMatchObject({ observedDebit: '100', allocation: { principal: '70' } });
  expect(gt.state().pilot?.debts[0]).toMatchObject({ priorPrincipal: '70', principalPaid: '0' });

  const started = await gt.commit('payment', { kind: 'debt-pay', payload: {
    debtId: 'loan', account: 'ops', date: '2026-12-01', observedDebit: '120' } });
  expect(started.projection).toMatchObject({ tracked: '979880', difference: '0' });
  const assigned = await gt.commit('allocate', { kind: 'debt-allocate', payload: { paymentId: 'payment', reason: 'Setruk fiktif',
    split: { principal: '90', interest: '20', admin: '10', penalty: '0' } } });
  expect(assigned.projection).toMatchObject({ tracked: '979880', difference: '0' });
  expect(gt.state().pilot).toMatchObject({ principal: '90', financingCosts: '30', unknown: '0' });
  const target = { version: started.record.version, allocation: { id: 'allocate', version: assigned.record.version }, fact: assigned.record.reclassified! };
  const before = gt.writes();
  await expect(gt.commit('stale-allocation', { kind: 'debt-cancel', payload: {
    target: { version: started.record.version, fact: started.record.movement as typeof target.fact }, reason: 'Bukti usang' } }))
    .rejects.toThrow(/bukti pembagian pembayaran terbaru/);
  await expect(gt.commit('forged-allocation', { kind: 'debt-cancel', payload: {
    target: { ...target, fact: { ...target.fact, allocation: { ...target.fact.allocation!, interest: '19', admin: '11' } } },
    reason: 'Bukti palsu' } })).rejects.toThrow(/Bukti pembagian pembayaran tidak cocok/);
  expect(gt.writes()).toBe(before);

  const replacement = { account: 'save', date: '2026-11-30', observedDebit: '98',
    split: { principal: '85', interest: '10', admin: '3', penalty: '0' } };
  for (let n = gt.client.witness().head.version; n <= LIMIT.operations; n++) {
    await gt.commit('rotation-' + n, { kind: 'cycle', payload: { day: 1, estimate: null } });
  }
  expect(gt.client.witness().head.active.first).toBeGreaterThan(assigned.record.version);
  const address = 'record/' + assigned.record.version;
  const [offset] = denseOffsets([address]);
  const authentic = gt.provider.cells.get(offset)!;
  const beforeRetry = gt.writes();
  gt.provider.tamper(address, { userEnteredValue: { stringValue: '{}' } });
  await expect(gt.commit('tampered-source', { kind: 'debt-correct', payload: { target, replacement, reason: 'Bukti rusak' } }))
    .rejects.toThrow(/Bukti sumber pembayaran/);
  expect(gt.writes()).toBe(beforeRetry);
  expect(gt.client.device.read().state?.pending).toBeUndefined();
  gt.provider.tamper(address, authentic);
  gt.provider.failAck = true;
  await expect(gt.commit('replace-payment', { kind: 'debt-correct', payload: { target, replacement, reason: 'Rujukan dikoreksi' } })).rejects.toThrow();
  expect(gt.writes()).toBe(beforeRetry + 1);
  const corrected = await gt.client.retry();
  expect(gt.writes()).toBe(beforeRetry + 1);
  expect(corrected.projection).toMatchObject({
    tracked: '979902', operational: '900000', savings: '79902', difference: '0',
  });
  expect(gt.state().pilot).toMatchObject({ principal: '85', financingCosts: '13', unknown: '0' });
  expect(gt.state().pilot?.debts[0]).toMatchObject({ priorPrincipal: '70', principalPaid: '85' });
  const activeRecord = corrected.record as RecordEntry;
  const cancelled = await gt.commit('cancel-payment', { kind: 'debt-cancel', payload: { reason: 'Catatan ganda fiktif',
    target: { version: activeRecord.version, fact: activeRecord.movement as typeof target.fact } } });
  expect(cancelled.projection).toEqual(old.projection);
  expect(gt.state().pilot?.debts[0]).toMatchObject({ priorPrincipal: '70', principalPaid: '0' });
  await expect(gt.commit('repeat-cancel', { kind: 'debt-cancel', payload: { reason: 'Duplikasi',
    target: { version: activeRecord.version, fact: activeRecord.movement as typeof target.fact } } })).rejects.toThrow();
  expect((await gt.archive()).projection).toEqual(old.projection);
});

it('quarantines excess historical principal from cash and rejects the new product actions on a bounded actual fixture adapter', async () => {
  const gt = await fixture();
  await gt.commit('loan', { kind: 'debt-open', payload: { label: 'Utang contoh', obligation: '50', dueOn: '2026-12-30', priorOpenedOn: '2026-10-09' } });
  const history = await gt.commit('historical-payment', { kind: 'debt-prior', payload: {
    debtId: 'loan', account: 'ops', date: '2026-10-20', observedDebit: '100',
    split: { principal: '70', interest: '20', admin: '10', penalty: '0' }, source: 'EXCESS-1' } });
  expect(history.projection).toMatchObject({ tracked: '980000', fees: '0', difference: '0' });
  await expect(gt.commit('new-principal', { kind: 'debt-pay', payload: { debtId: 'loan', account: 'ops', date: '2026-12-01',
    observedDebit: '1', split: { principal: '1', interest: '0', admin: '0', penalty: '0' } } })).rejects.toThrow(/sisa pokok/);
  const fees = await gt.commit('fee-only', { kind: 'debt-pay', payload: { debtId: 'loan', account: 'ops', date: '2026-12-01',
    observedDebit: '1', split: { principal: '0', interest: '0', admin: '1', penalty: '0' } } });
  expect(fees.projection).toMatchObject({ tracked: '979999', difference: '0' });
  expect(gt.state().pilot?.financingCosts).toBe('1');
  await expect(gt.commit('late-evidence', { kind: 'debt-prior', payload: {
    debtId: 'loan', account: 'ops', date: '2026-10-25', observedDebit: '1',
    split: { principal: '0', interest: '0', admin: '1', penalty: '0' }, source: 'EXCESS-2' } })).rejects.toThrow(/periode berjalan/);

  const bounded = await fixture('pilot-actual');
  await expect(bounded.commit('opening-denied', { kind: 'opening-revise', payload: {
    accountId: 'ops', amount: '1', reason: 'Fixture saja' } })).rejects.toThrow(/khusus fixture/);
  await expect(bounded.commit('debt-denied', { kind: 'debt-open', payload: { label: 'Utang contoh', obligation: '50',
    dueOn: '2026-12-30', priorOpenedOn: '2026-10-09' } })).rejects.toThrow(/khusus fixture/);
  expect(bounded.writes()).toBe(1);
});

it('reconciles a reviewed zero-receipt transfer against provider-shaped storage and keeps it isolated from the actual pilot', async () => {
  const gt = await fixture();
  await gt.commit('open-pocket', { kind: 'account', payload: {
    kind: 'open', accountId: 'pocket', expectedVersion: 0, label: 'Tabungan latihan baru', type: 'savings',
  } });
  const draft = { ...transfer('250', '2026-12-01'), destination: 'pocket', received: '0', fee: '0', observedDebit: '260' };
  gt.provider.failAck = true;
  await expect(gt.commit('transfer-observed', { kind: 'post', payload: draft })).rejects.toThrow();
  const before = gt.writes();
  const verified = await gt.client.retry(undefined, false);
  expect(gt.writes()).toBe(before);
  expect(verified.record.intent).toMatchObject({ payload: { amount: '250', fee: '0', observedDebit: '260', received: '0' } });
  expect(verified.projection).toMatchObject({ operational: '899740', savings: '80000', tracked: '979740', difference: '0' });
  expect((await gt.archive()).projection).toEqual(verified.projection);

  const bounded = await fixture('pilot-actual');
  await expect(bounded.commit('transfer-denied', { kind: 'post', payload: { ...draft, destination: 'save' } }))
    .rejects.toThrow(/penerimaan Rp0 khusus fixture/);
  expect(bounded.writes()).toBe(1);
  expect(bounded.client.device.read().state?.pending).toBeUndefined();
});

it('denies the remaining practice-only changes before pending or writes on the bounded Connected profile', async () => {
  const bounded = await fixture('pilot-actual');
  await bounded.commit('open-loan', { kind: 'debt-open', payload: {
    label: 'Utang uji', obligation: '500', dueOn: '2026-12-30',
  } });
  const payment = await bounded.commit('pay-loan', { kind: 'debt-pay', payload: {
    debtId: 'open-loan', account: 'ops', date: '2026-12-01', observedDebit: '100',
  } });
  await bounded.commit('post-expense', { kind: 'post', payload: expense('500') });
  const reviewed = await bounded.client.review('post-expense');
  const fact = payment.record.movement;
  if (fact?.kind !== 'observed_repayment') throw new Error('Expected recorded installment debit');
  const target = { version: payment.record.version, fact };
  const changes: [string, Mutation, RegExp][] = [
    ['reclassify', { kind: 'reclassify', payload: { target: reviewed, categoryId: 'expense-food', reason: 'Latihan' } }, /khusus fixture/],
    ['archive', { kind: 'account', payload: { kind: 'archive', id: 'save', accountId: 'save',
      expectedVersion: bounded.client.witness().head.version } }, /khusus fixture/],
    ['historical', { kind: 'historical', payload: { draft: expense('500', '2026-10-31'), source: 'Bukti latihan' } }, /khusus fixture/],
    ['prior-debt', { kind: 'debt-prior', payload: { debtId: 'open-loan', account: 'ops', date: '2026-10-20',
      observedDebit: '100', split: { principal: '100', interest: '0', admin: '0', penalty: '0' },
      source: 'Bukti cicilan lama' } }, /prabaseline/],
    ['debt-settings', { kind: 'debt-details', payload: { debtId: 'open-loan', monthlyPayment: '50', dashboard: false } }, /hanya tersedia di Hosted Connected/],
    ['open-with-settings', { kind: 'debt-open', payload: {
      label: 'Utang uji', obligation: '500', dueOn: '2026-12-30', monthlyPayment: '50',
    } }, /hanya tersedia di Hosted Connected/],
    ['cancel-debt', { kind: 'debt-cancel', payload: { target, reason: 'Latihan' } }, /batas proof/],
    ['correct-debt', { kind: 'debt-correct', payload: { target, reason: 'Latihan', replacement: {
      account: 'ops', date: '2026-12-01', observedDebit: '99',
    } } }, /batas proof/],
  ];
  const writes = bounded.writes();
  const witness = bounded.client.witness();
  for (const [id, change, reason] of changes) {
    await expect(bounded.commit(id, change), id).rejects.toThrow(reason);
  }
  expect(bounded.writes()).toBe(writes);
  expect(bounded.client.witness()).toEqual(witness);
  expect(bounded.client.device.read().state?.pending).toBeUndefined();
});
