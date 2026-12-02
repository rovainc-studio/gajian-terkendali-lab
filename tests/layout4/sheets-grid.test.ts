import { describe, expect, it } from 'vitest';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import { MockWorkbook, ProjectQuota, RequestMeter } from '../../engineering/layout4/mock';
import { DenseSheetsGrid } from '../../engineering/layout4/sheets-grid';
import { bytes, hash, LIMIT } from '../../engineering/layout4/wire';
import { binding, clock, opening, post } from './fixtures';

describe('Layout 4 dense synthetic cells', () => {
  it('chunks Unicode safely and rejects a ninth colliding key without changing any cell', () => {
    const grid = new DenseSheetsGrid();
    const checkpoint = 'a'.repeat(23_999) + '💰'.repeat(8_000);
    const keys = [2746, 18728, 42650, 54959, 58527, 78864, 82178, 84643, 102292].map(i => 't/a:dummy-test-' + i + '/1');
    expect(new Set(keys.map(key => hash(key).slice(0, 4))).size).toBe(1);
    grid.prepare([['checkpoint', checkpoint], ...keys.slice(0, 8).map(key => [key, key] as const)]).publish();
    const measured = grid.meterRead(['checkpoint', ...keys]);
    expect(measured.addressed).toBe(5);
    expect(measured.get('checkpoint')).toBe(checkpoint);
    expect(keys.map(key => measured.get(key))).toEqual([...keys.slice(0, 8), null]);
    expect(() => grid.prepare([['checkpoint', 'different'], [keys[8], 'overflow']])).toThrow(/Bucket fisik penuh/);
    expect(grid.get('checkpoint')).toBe(checkpoint);
    expect(grid.get(keys[8])).toBeNull();
    expect(grid.stats()).toMatchObject({ cells: 3, collisions: 7, maxBucket: 8, developerMetadataUsed: 0 });
    expect(grid.stats().allocatedCells).toBeLessThan(10_000_000);
    expect(grid.stats().maxCharacters).toBeLessThanOrEqual(50_000);
  });

  it('rejects an over-limit physical read pair before pending and retains the accepted head', async () => {
    class InflatedGrid extends DenseSheetsGrid {
      inflate = false;
      override meterRead(...args: Parameters<DenseSheetsGrid['meterRead']>) {
        const read = super.meterRead(...args);
        if (this.inflate) read.response += ' '.repeat(501_000);
        return read;
      }
    }
    const grid = new InflatedGrid();
    const client = await Layout4.create(binding, opening, undefined, clock, grid);
    const witness = client.witness();
    grid.inflate = true;
    await expect(client.commit(post(client, 'over-limit'))).rejects.toThrow(/Total respons fisik/);
    expect(client.witness()).toEqual(witness);
    expect(client.workbook.meter.totals.writes).toBe(0);
    grid.inflate = false;
    await client.commit(post(client, 'over-limit'));
    expect(client.witness().head.version).toBe(1);
    expect(() => new MockWorkbook(binding, opening, undefined, grid)).toThrow(/sudah diinisialisasi/);
  });

  it('backs off a metered 429 and authenticates the active journal and external witness', async () => {
    let now = 59000;
    const meter = new RequestMeter({ clock: () => now, perUser: 2, project: new ProjectQuota() });
    const client = await Layout4.create(binding, opening, meter, clock, new DenseSheetsGrid());
    const witness = client.witness();
    const error = await client.commit(post(client, 'old-source')).catch(error => error);
    expect(error).toMatchObject({ status: 429, retryAfterMs: 1060 });
    await expect(client.retry()).rejects.toMatchObject({ status: 429 });
    now += error.retryAfterMs;
    await client.retry();
    expect(meter.totals).toMatchObject({ writes: 1, denied: 2 });
    expect(meter.totals.writeBytes).toBeLessThanOrEqual(LIMIT.batchBytes);
    expect(meter.totals.writeBytes).toBeGreaterThan(bytes('{}'));
    const newcomer = new Layout4(client.workbook, new MemoryDevice(), clock);
    now += 60_000;
    await expect(newcomer.pair(witness)).rejects.toThrow(/Head atau guard/);
    const original = JSON.parse(await client.exportArchive()).records[0];
    now += 60_000;
    client.workbook.tamper('record', 1, original.replace('Belanja sintetis', 'Bukti dipalsukan'));
    await expect(client.open()).rejects.toThrow(/Jurnal aktif/);
  });

  it('rejects a changed source from a closed segment while preserving the accepted balances', async () => {
    const grid = new DenseSheetsGrid();
    const client = await Layout4.create(binding, opening, undefined, clock, grid);
    await client.commit(post(client, 'closed-source'));
    for (let i = 2; i <= 251; i++) await client.commit(post(client, 'rot-' + i));
    const target = await client.review('closed-source');
    expect(client.witness().head.active.segment).toBe(1);
    const original = grid.get('record/1')!;
    client.workbook.tamper('record', 1, original.replace('Belanja sintetis', 'Bukti dipalsukan'));
    await expect(client.commit({ ...client.stamp('cancel-source'), kind: 'cancel', payload: { target, reason: 'Uji sumber' } }))
      .rejects.toThrow();
    expect(client.witness().head.version).toBe(251);
    expect(client.workbook.meter.totals.writes).toBe(251);
    expect((await client.open()).difference).toBe('0');
  }, 30_000);
});
