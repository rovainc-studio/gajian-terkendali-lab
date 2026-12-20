import { expect, it } from 'vitest';
import { post, start } from './fixtures';
import { timeline } from '../../layout4-connected/timing';

it('settles once even if the timing observer fails on every transition', async () => {
  const client = await start();
  const seen: string[] = [];
  const receipt = await client.commit(post(client, 'test-timing'), undefined, stage => {
    seen.push(stage);
    throw new Error('observer unavailable');
  });
  expect(seen).toEqual(['refresh', 'initial-read', 'prepare', 'pending', 'atomic', 'readback', 'accept']);
  expect(receipt.proof.head.version).toBe(1);
  expect(client.device.read().state?.pending).toBeUndefined();
});

it('keeps a lost acknowledgement pending until retry confirms the original record', async () => {
  const client = await start();
  const seen: string[] = [];
  await expect(client.commit(post(client, 'lost-ack'), 'after', stage => seen.push(stage))).rejects.toThrow();
  expect(seen.at(-1)).toBe('atomic');
  expect(client.device.read().state?.pending).toBeTruthy();
  expect(client.device.read().state?.proof.head.version).toBe(0);
  expect((await client.retry()).proof.head.version).toBe(1);
  expect(client.device.read().state?.pending).toBeUndefined();
});

it('does not count an interrupted save as a completed sample', () => {
  const count = (name: string) => performance.getEntriesByName('gt2.save.' + name).length;
  const total = count('total');
  const trace = timeline('save', 'intent');
  trace.next('atomic');
  trace.finish(false);
  trace.finish(true);
  expect(count('total')).toBe(total);
  expect(count('interrupted')).toBeGreaterThan(0);
});
