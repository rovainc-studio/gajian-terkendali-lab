import { expect, it } from 'vitest';
import { canonicalJson } from '../../src/native-preview/alpha/archive';
import { IncrementalAlpha } from '../../src/native-preview/alpha/incremental/adapter';
import { MemoryCheckpointStore } from '../../src/native-preview/alpha/incremental/checkpoint';
import { DummyWorkbook } from '../../src/native-preview/alpha/incremental/dummy';
import { MAX_ARCHIVE_BYTES, MAX_BATCH_BYTES, MAX_GUARDS, bytes } from '../../src/native-preview/alpha/incremental/model';
import { makeBatch } from '../../src/native-preview/alpha/incremental/sheet';
import { binding, checkpoint, fixture } from './fixtures';

function percentiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.5, 0.95].map(p => Math.round(sorted[Math.ceil(p * sorted.length) - 1]));
}

it('measures incremental storage, bounded request and readback at 100, 1,000 and 10,000 mutations', async () => {
  const sample = [];
  const repetitions = process.env.GT_INCREMENTAL_BENCH === '1' ? 12 : 1;
  for (const mutations of [100, 1000, 10_000]) {
    const entries = await fixture(mutations);
    const head = entries.at(-1)!;
    const previous = checkpoint(entries[mutations - 1]);
    const writeBytes = bytes(JSON.stringify(makeBatch(head)));
    const readTimes = [];
    const commitTimes = [];
    let archiveBytes = 0;
    let readBytes = 0;
    for (let run = 0; run < repetitions; run++) {
      const dummy = new DummyWorkbook(binding, entries.slice(0, -1));
      const store = new MemoryCheckpointStore();
      expect(store.compareAndSet(undefined, { accepted: previous })).toBe(true);
      const adapter = new IncrementalAlpha(binding, dummy, store);

      const start = performance.now();
      const committed = await adapter.commit(head.intent, previous);
      commitTimes.push(performance.now() - start);
      expect(committed.checkpoint).toEqual(checkpoint(head));

      const openStart = performance.now();
      const reopened = await new IncrementalAlpha(binding, dummy, store).open();
      readTimes.push(performance.now() - openStart);
      expect(reopened).toMatchObject({ status: 'verified', snapshot: { version: mutations },
        projection: { counts: { transactions: mutations - 1 }, reconciliation: { difference: '0' } } });

      if (run === 0) {
        archiveBytes = bytes(await adapter.exportBackup());
        const book = dummy.read(binding);
        readBytes = bytes(canonicalJson(book));
        expect(book.metadata).toHaveLength(mutations + 1);
        expect(book.facts).toHaveLength(mutations + 2);
      }
    }
    expect(mutations + 1).toBeLessThan(MAX_GUARDS);
    expect(archiveBytes).toBeLessThan(MAX_ARCHIVE_BYTES);
    expect(writeBytes).toBeLessThan(MAX_BATCH_BYTES);
    const [openP50, openP95] = percentiles(readTimes);
    const [commitP50, commitP95] = percentiles(commitTimes);
    sample.push({ mutations, archiveBytes, readBytes, writeBytes, metadataChars: mutations + 1,
      openP50, openP95, commitP50, commitP95 });
  }
  if (repetitions > 1) console.table(sample);
}, 180_000);
