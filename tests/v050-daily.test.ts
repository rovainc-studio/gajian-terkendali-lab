import { describe, expect, it } from 'vitest';
import { cycleAt } from '../engineering/m3_1-native/payday-plan';
import { PreviewController } from '../src/native-preview/controller';
import { currentWorkspace, DailySession } from '../src/v050/daily-session';
import { captureNative } from '../src/v050/native-intent';
import { controllerFor, mockVersionLimit } from '../src/v050/notebook';
import { unwrap } from './native-incremental/fixtures';

const february = '2028-02-28T16:59:00.000Z';
const leapDay = '2028-02-28T17:00:00.000Z';

async function start(at = february) {
  const clock = () => new Date(at);
  const controller = new PreviewController(clock);
  controller.setSetupDate('2028-01-30');
  const savings = unwrap(controller.addAccount('Dana libur 89', 'savings')).find(account => account.type === 'savings')!.id;
  controller.setOpening('rekening-awal', '-4567');
  controller.setOpening(savings, '90321');
  unwrap(controller.confirmSetup(0));
  return DailySession.begin(controller.snapshot, 31, clock);
}

describe('Pencatatan harian di memori', () => {
  it('uses the Jakarta boundary, schedules a revised payday, and does not change confirmed cash with an estimate', async () => {
    const session = await start();
    const { initial } = session;
    expect(initial.native.today).toBe('2028-02-28');
    expect(initial.native.baseline).toMatchObject({ date: '2028-01-30', confirmation: { balances: expect.arrayContaining([
      { accountId: 'rekening-awal', amount: '-4567' }, expect.objectContaining({ amount: '90321' }),
    ]) } });
    expect(cycleAt(initial.native.today, initial.payday)).toEqual({ start: '2028-01-31', end: '2028-02-29' });

    const changed = await session.commit(2, { kind: 'cycle', day: 30, estimate: '6102347' }, february);
    expect(changed.payday).toEqual([{ from: '2028-01-30', day: 31 }, { from: '2028-02-29', day: 30 }]);
    const display = currentWorkspace(changed, leapDay);
    expect(display.native.today).toBe('2028-02-29');
    expect(cycleAt(display.native.today, display.payday)).toEqual({ start: '2028-02-29', end: '2028-03-30' });
    expect(cycleAt('2029-02-27', display.payday).end).toBe('2029-02-28');
    expect(cycleAt('1900-01-01', [{ from: '1900-01-01', day: 31 }])).toEqual({ start: '1900-01-01', end: '1900-01-31' });
    expect(display.native.version).toBe(3);
    expect(changed.native.events).toEqual([]);
    await expect(session.commit(3, { kind: 'cycle', day: 10, estimate: '1,25' }, leapDay)).rejects.toThrow(/rupiah bulat/);
    await expect(session.commit(2, { kind: 'cycle', day: 10, estimate: null }, leapDay)).rejects.toThrow(/buka ulang/);
  });

  it('preserves arbitrary input history and rejects stale reviews and unusable backup files', async () => {
    const session = await start();
    const old = await session.exportBackup();
    const working = controllerFor(session.initial.native, february);
    const entry = working.startTransaction()!;
    unwrap(working.post({ ...entry, draft: {
      ...entry.draft, amount: '17893', date: '2028-02-26', note: 'Teh 89 + formula =01', fee: '23',
    } }));
    const command = captureNative(working);
    const state = await session.commit(2, { kind: 'native', command }, february);
    const latest = await session.exportBackup();
    const verified = await session.verifyBackup(latest);
    expect(verified.native.transactionDetails.get(command.id)?.note).toBe('Teh 89 + formula =01');
    expect(unwrap(controllerFor(verified.native, february).projection)).toMatchObject({
      balances: { tracked: '67838' }, reconciliation: { difference: '0' },
    });
    const next = controllerFor(state.native, february);
    const review = unwrap(next.startTransactionChange(command.id));
    unwrap(next.changeTransaction(review, 'Koreksi struk', { ...review.draft, amount: '17204' }));
    const correction = { kind: 'native' as const, command: captureNative(next) };

    await expect(session.commit(3, correction, leapDay)).rejects.toThrow(/Waktu konfirmasi berubah/);
    await expect(session.verifyBackup(old)).rejects.toThrow();
    await expect(session.verifyBackup(latest.replace('Teh 89', 'Teh 90'))).rejects.toThrow(/Digest/);
    await expect((await start()).verifyBackup(latest)).rejects.toThrow(/file atau layout lain/);
    const corrected = await session.commit(3, correction, '2028-02-28T16:59:30.000Z');
    expect(corrected.native.audit.at(-1)).toMatchObject({ reason: 'Koreksi struk' });
    expect(corrected.native.version).toBeLessThan(mockVersionLimit);
    expect((await session.reopen()).native).toEqual(corrected.native);
  });
});
