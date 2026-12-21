import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'vite';

// Pass exact source checkouts with their lockfile dependencies installed.
const [baseline, candidate, rollback] = process.argv.slice(2);
assert(baseline && candidate && rollback, 'Usage: node tests/layout4-category-compatibility.mjs <baseline> <candidate> <rollback>');

async function from(root, action) {
  const vite = await createServer({ root: resolve(root), configFile: false, server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const fixture = await vite.ssrLoadModule('/tests/layout4/fixtures.ts');
    const ledger = await vite.ssrLoadModule('/engineering/layout4/client.ts');
    const history = await vite.ssrLoadModule('/layout4-daily/history-export.ts');
    const report = await vite.ssrLoadModule('/layout4-daily/planning-report.ts');
    const wire = await vite.ssrLoadModule('/engineering/layout4/wire.ts');
    return await action({ ...fixture, ...ledger, ...history, ...report, ...wire });
  } finally {
    await vite.close();
  }
}

const legacy = await from(baseline, async kit => {
  const client = await kit.start();
  await client.commit(kit.post(client, 'legacy-food', { ...kit.expense('100'), fee: '0' }));
  return { raw: await client.exportArchive(), proof: client.witness() };
});

const mixed = await from(candidate, async kit => {
  const client = kit.restoreLayout4(kit.binding, legacy.raw, legacy.proof, kit.clock);
  assert.equal(await client.exportArchive(), legacy.raw);
  const custom = client.stamp('custom');
  await client.commit({ ...custom, kind: 'category', payload: {
    action: 'create', kind: 'expense', expectedVersion: custom.expectedVersion, categoryId: 'custom',
    style: { name: 'Belanja uji', icon: 'wallet', color: 'sage', budgetGroup: 'wants' },
  } });
  await client.commit(kit.post(client, 'explicit-empty', { ...kit.expense('100'), fee: '0', categoryId: 'custom', budgetGroup: '' }));
  await client.commit(kit.post(client, 'explicit-needs', { ...kit.expense('100'), fee: '0', categoryId: 'custom', budgetGroup: 'needs' }));
  return { raw: await client.exportArchive(), proof: client.witness() };
});

await from(baseline, async kit => {
  assert.equal(kit.verifyArchive(kit.binding, legacy.raw, legacy.proof).projection.tracked, '979900');
  assert.throws(() => kit.verifyArchive(kit.binding, mixed.raw, mixed.proof), /Draf transaksi Layout 4 tidak sah/);
});
console.log('PASS exact old source: reads legacy journal and refuses mixed journal');

const corrected = await from(rollback, async kit => {
  const client = kit.restoreLayout4(kit.binding, mixed.raw, mixed.proof, kit.clock);
  assert.equal(await client.exportArchive(), mixed.raw);
  const read = async () => kit.readArchive(await client.exportArchive()).records.map(kit.decode);
  const records = await read();
  assert.equal(kit.reportEvents(records).metadata.get('explicit-empty').expenseGroup, '');
  assert.equal(kit.reportEvents(records).metadata.get('explicit-needs').expenseGroup, 'needs');
  const entry = kit.activeEntries(records).find(row => row.id === 'explicit-empty');
  const correction = await kit.expenseCorrectionEntry(entry, read);
  const saved = await client.commit({ ...client.stamp('rollback-correction'), kind: 'correct', payload: {
    target: await client.review(entry.id), reason: 'Koreksi uji rollback', replacement: { ...correction.draft, amount: '120' },
  } });
  assert.equal(saved.record.transaction.details.category.name, 'Belanja uji');
  assert.equal(saved.record.transaction.details.category.budgetGroup, '');
  return { raw: await client.exportArchive(), proof: client.witness(), correctedId: saved.record.transaction.event.id };
});

await from(candidate, async kit => {
  const client = kit.restoreLayout4(kit.binding, corrected.raw, corrected.proof, kit.clock);
  assert.equal(await client.exportArchive(), corrected.raw);
  const archive = kit.readArchive(corrected.raw);
  const records = archive.records.map(kit.decode);
  assert.equal(kit.reportEvents(records).metadata.get(corrected.correctedId).expenseGroup, '');
  assert.match(kit.historyCsv(kit.activeEntries(records), kit.decode(archive.checkpoint), records), /"Belanja uji",[^\r\n]+,120,/);
  assert.deepEqual((({ tracked, expenses, difference }) => ({ tracked, expenses, difference }))(await client.open()),
    { tracked: '979680', expenses: '320', difference: '0' });
});
console.log('PASS candidate ⇄ rollback archive recovery, correction, cash, and byte-identical re-export');
