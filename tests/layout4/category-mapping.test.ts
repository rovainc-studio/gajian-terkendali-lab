import { expect, it } from 'vitest';
import { verifyArchive } from '../../engineering/layout4/client';
import type { RecordEntry } from '../../engineering/layout4/finance';
import type { Archive } from '../../engineering/layout4/mock';
import { decode } from '../../engineering/layout4/wire';
import { budgetCategoryChoices, reportEvents } from '../../layout4-daily/planning-report';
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
