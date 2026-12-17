import { expect, it } from 'vitest';
import { verifyArchive } from '../../engineering/layout4/client';
import type { RecordEntry, State } from '../../engineering/layout4/finance';
import type { Archive } from '../../engineering/layout4/mock';
import { decode } from '../../engineering/layout4/wire';
import { budgetCategoryChoices, reportEvents } from '../../layout4-daily/planning-report';
import { activeEntries, expenseCorrectionEntry, historyCsv } from '../../layout4-daily/history-export';
import { cycleActual } from '../../engineering/m3_1-native/payday-plan';
import { binding, expense, income, post, start, transfer } from './fixtures';

it('preserves an expense classification per entry without changing cash or future category defaults', async () => {
  const client = await start();
  const save = async (id: string, draft: ReturnType<typeof expense>) => client.commit(post(client, id, draft));
  await save('legacy-food', { ...expense('100'), fee: '0' });
  await save('shopping-needed', { ...expense('100'), fee: '0', categoryId: 'expense-shopping', budgetGroup: 'needs' });
  await save('shopping-wanted', { ...expense('100'), fee: '0', categoryId: 'expense-shopping', budgetGroup: 'wants' });
  await save('food-unmapped', { ...expense('100'), fee: '0', budgetGroup: '' });
  const style = { name: 'Belanja', icon: 'wallet', color: 'clay', budgetGroup: 'wants' } as const;
  const change = client.stamp('my-shopping-default');
  await client.commit({ ...change, kind: 'category', payload: {
    action: 'edit', id: 'expense-shopping', categoryId: 'expense-shopping', expectedVersion: change.expectedVersion, style,
  } });
  await save('shopping-by-default', { ...expense('100'), fee: '0', categoryId: 'expense-shopping', budgetGroup: style.budgetGroup });
  const corrected = { ...expense('200'), fee: '0', budgetGroup: '' } as const;
  await client.commit({ ...client.stamp('food-correction'), kind: 'correct', payload: {
    target: await client.review('food-unmapped'), reason: 'Koreksi nominal uji', replacement: corrected,
  } });
  const savings = await save('save-transfer', { ...transfer('100'), fee: '0' });
  expect(savings.projection).toMatchObject({ tracked: '979400', savings: '80100', expenses: '600', difference: '0' });

  const archive = await client.exportArchive();
  expect(verifyArchive(binding, archive, client.witness()).projection).toEqual(savings.projection);
  const records = decode<Archive>(archive).records.map(raw => decode<RecordEntry>(raw));
  const { metadata } = reportEvents(records);
  expect(metadata.get('legacy-food')?.expenseGroup).toBe('needs');
  expect(metadata.get('shopping-needed')?.expenseGroup).toBe('needs');
  expect(metadata.get('shopping-wanted')?.expenseGroup).toBe('wants');
  expect(metadata.get('shopping-by-default')?.expenseGroup).toBe('wants');
  expect(budgetCategoryChoices(records).get('expense-shopping')).toBe('wants');
  const correction = records.find(record => record.intent.id === 'food-correction')!;
  expect(metadata.get(correction.transaction!.event.id)?.expenseGroup).toBe('');
  expect(metadata.get('save-transfer')?.expenseGroup).toBe('');
  const state = decode<State>(decode<Archive>(archive).checkpoint);
  const entries = activeEntries(records);
  const rows = historyCsv(entries, state, records).trimEnd().split('\r\n').slice(1);
  expect(rows).toHaveLength(6);
  expect(rows.map(row => Number(row.split(',').at(-3))).reduce((sum, amount) => sum + amount, 0)).toBe(-600);
  expect(rows.some(row => row.endsWith('"Tanpa pemetaan",-200,200,0'))).toBe(true);
  expect(rows.some(row => row.endsWith('"Kebutuhan",-100,100,0'))).toBe(true);
  const transfers = historyCsv(entries.filter(entry => entry.draft.kind === 'transfer'), state, records).trimEnd().split('\r\n');
  expect(transfers).toHaveLength(2);
  expect(transfers[1]).toMatch(/"Transfer".*,"",0,0,0$/);
  expect(cycleActual({ ...reportEvents(records), baseline: '2026-11-01', asOf: '2026-12-01', complete: true,
    cycle: { start: '2026-11-01', end: '2026-12-02' }, accountTypes: new Map([['ops', 'operational'], ['save', 'savings']]) }))
    .toMatchObject({ expense: '600', savings: '100', needs: '200', wants: '200', unmapped: '200' });
});

it('keeps formula-like CSV text inert and preserves signed numeric columns', async () => {
  const client = await start();
  const saved = await client.commit(post(client, 'csv-safe', { ...expense('12'), fee: '0' }));
  const records = [saved.record];
  const state = decode<State>(decode<Archive>(await client.exportArchive()).checkpoint);
  const [entry] = activeEntries(records);
  const cases = ['=1+2', '+1', '-1', '@ABC', '　＝1+2', '＋1', '－1', '＠ABC', ' \t123',
    '\r123', '\n123', '=1+2";,=1+2'];
  for (const note of cases) {
    const csv = historyCsv([{ ...entry, draft: { ...entry.draft, note } }], state, records);
    expect(csv).toContain(',"\'' + note.replaceAll('"', '""') + '","Kebutuhan",-12,12,0\r\n');
  }
  const escaped = historyCsv([{ ...entry, draft: { ...entry.draft, note: 'Kopi",=1+2' } }], state, records);
  expect(escaped).toContain(',"Kopi"",=1+2","Kebutuhan",-12,12,0\r\n');
});

it('preserves historical classification after changing defaults for built-in and custom categories', async () => {
  const client = await start();
  const read = async () => decode<Archive>(await client.exportArchive()).records.map(raw => decode<RecordEntry>(raw));
  const create = client.stamp('custom-category');
  const custom = { name: 'Perlengkapan studio', icon: 'wallet', color: 'sage', budgetGroup: '' } as const;
  await client.commit({ ...create, kind: 'category', payload: {
    action: 'create', kind: 'expense', categoryId: 'studio', expectedVersion: create.expectedVersion, style: custom,
  } });
  for (const [id, categoryId] of [['old-food', 'expense-food'], ['old-custom', 'studio']] as const) {
    await client.commit(post(client, id, { ...expense('100'), categoryId, fee: '0' }));
  }
  for (const [categoryId, style] of [
    ['expense-food', { ...custom, name: 'Makan', icon: 'list', color: 'clay', budgetGroup: 'wants' }],
    ['studio', { ...custom, budgetGroup: 'needs' }],
  ] as const) {
    const stamp = client.stamp('default-' + categoryId);
    await client.commit({ ...stamp, kind: 'category', payload: {
      action: 'edit', id: categoryId, categoryId, expectedVersion: stamp.expectedVersion, style,
    } });
  }
  for (const [id, group] of [['old-food', 'needs'], ['old-custom', '']] as const) {
    const entry = activeEntries(await read()).find(item => item.id === id)!;
    const edit = await expenseCorrectionEntry(entry, read);
    expect(edit.draft.budgetGroup).toBe(group);
    const result = await client.commit({ ...client.stamp('correct-' + id), kind: 'correct', payload: {
      target: await client.review(id), reason: 'Nominal dikoreksi', replacement: { ...edit.draft, amount: '120' },
    } });
    expect(reportEvents(await read()).metadata.get(result.record.transaction!.event.id)?.expenseGroup).toBe(group);
  }
  expect(budgetCategoryChoices(await read()).get('studio')).toBe('needs');
  const records = await read();
  const state = decode<State>(decode<Archive>(await client.exportArchive()).checkpoint);
  expect(historyCsv(activeEntries(records), state, records)).toMatch(/"Perlengkapan studio".*,"Tanpa pemetaan",-120,120,0/);
});

it('rejects an invalid group and classifications on income or transfer before commit', async () => {
  const client = await start();
  const witness = client.witness();
  for (const draft of [
    { ...income(), budgetGroup: 'needs' },
    { ...transfer(), budgetGroup: 'wants' },
    { ...expense(), budgetGroup: 'savings' },
    { ...expense(), budgetGroup: ['needs'] },
  ]) {
    await expect(client.commit(post(client, 'invalid-group', draft as ReturnType<typeof expense>))).rejects.toThrow(/Draf transaksi/);
    expect(client.witness()).toEqual(witness);
  }
});
