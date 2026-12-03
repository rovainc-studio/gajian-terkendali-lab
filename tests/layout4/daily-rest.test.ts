import { expect, it, vi } from 'vitest';
import { verifyArchive } from '../../engineering/layout4/client';
import { SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { createRestDaily } from '../../layout4-daily-rest/session';
import { clock, expense, opening } from './fixtures';

it('uses the daily REST fixture across pending retry, deduplication and verified archive without network', async () => {
  const external = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Jaringan tidak tersedia.'));
  try {
    const provider = new SheetsProvider();
    const client = await createRestDaily(opening, clock, provider);
    const writeBodies = () => provider.calls.filter(call => call.channel === 'writes').map(call => call.body);
    const draft = (id: string) => ({ ...client.stamp(id), kind: 'post' as const, payload: expense('200') });

    provider.refuseBeforeApply = true;
    await expect(client.commit(draft('daily-a'))).rejects.toThrow(/belum pasti/);
    await expect(client.open()).rejects.toThrow(/pending/);
    const refused = writeBodies().at(-1);
    await client.retry();
    expect(writeBodies()).toHaveLength(3);
    expect(writeBodies().at(-1)).toBe(refused);

    provider.failAck = true;
    await expect(client.commit(draft('daily-b'))).rejects.toThrow(/belum pasti/);
    const writes = writeBodies().length;
    await client.retry();
    await expect(client.commit(draft('daily-b'))).rejects.toThrow(/sudah dipakai/);
    expect(writeBodies()).toHaveLength(writes);

    const witness = await client.currentWitness();
    const archive = await client.exportArchive();
    expect(witness.head.version).toBe(2);
    expect(JSON.parse(archive).records).toHaveLength(2);
    expect(verifyArchive(client.workbook.binding, archive, witness).projection)
      .toMatchObject({ tracked: '979554', difference: '0', count: 2 });
    expect(external).not.toHaveBeenCalled();
  } finally {
    external.mockRestore();
  }
});
