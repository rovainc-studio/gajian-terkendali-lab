import { expect, it } from 'vitest';
import { canonicalJson } from '../../src/native-preview/alpha/archive';
import { seed } from '../../src/native-preview/alpha/connected/fixture';
import { IncrementalAlpha } from '../../src/native-preview/alpha/incremental/adapter';
import { MemoryCheckpointStore } from '../../src/native-preview/alpha/incremental/checkpoint';
import { DummyWorkbook } from '../../src/native-preview/alpha/incremental/dummy';
import { MAX_ARCHIVE_BYTES, MAX_BATCH_BYTES, MAX_GUARDS, bytes } from '../../src/native-preview/alpha/incremental/model';
import { makeBatch } from '../../src/native-preview/alpha/incremental/sheet';
import type { Batch, Workbook } from '../../src/native-preview/alpha/incremental/sheet';
import type { Binding } from '../../src/native-preview/alpha/sheets/schema';
import { applyReviewChange, reviewBatch, sealReview, tipOf, verifyReview } from '../../src/v050/incremental-format';
import { ReviewWorkbook, ReviewIncremental } from '../../src/v050/incremental-mock';
import { actorId, controllerFor, mockVersionLimit, recordedAt } from '../../src/v050/notebook';
import { captureNative } from '../../src/v050/native-intent';
import { binding, checkpoint, fixture, unwrap } from './fixtures';

const benchmark = process.env.GT_INCREMENTAL_BENCH === '1';
const repetitions = benchmark ? 5 : 1;

function percentiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.5, 0.95].map(p => Math.round(sorted[Math.ceil(p * sorted.length) - 1]));
}

function count<T extends unknown[]>(target: { read(binding: Binding): Workbook; apply(batch: Batch, ...args: T): void }) {
  const calls = { reads: 0, writes: 0 };
  return { calls, read(binding: Binding) { calls.reads++; return target.read(binding); },
    apply(batch: Batch, ...args: T) { calls.writes++; target.apply(batch, ...args); } };
}

it('measures layout 2 storage, bounded requests and readback against large synthetic history', async () => {
  const sample = [];
  for (const mutations of benchmark ? [1000, 5000, 10_000] : [100, 1000, 10_000]) {
    const entries = await fixture(mutations);
    const head = entries.at(-1)!;
    const previous = checkpoint(entries[mutations - 1]);
    const writeBytes = bytes(JSON.stringify(makeBatch(head)));
    const openTimes = [];
    const commitTimes = [];
    let archiveBytes = 0;
    let readBytes = 0;
    let sampledHeapMiB = 0;
    let idleHeapMiB = 0;
    const memory = () => process.memoryUsage().heapUsed / (1024 ** 2);
    for (let run = 0; run < repetitions; run++) {
      const dummy = new DummyWorkbook(binding, entries.slice(0, -1));
      const counted = count(dummy);
      const store = new MemoryCheckpointStore();
      expect(store.compareAndSet(undefined, { accepted: previous })).toBe(true);
      const adapter = new IncrementalAlpha(binding, counted, store);
      if (benchmark) globalThis.gc?.();
      idleHeapMiB = Math.max(idleHeapMiB, memory());

      const start = performance.now();
      const committed = await adapter.commit(head.intent, previous);
      commitTimes.push(performance.now() - start);
      sampledHeapMiB = Math.max(sampledHeapMiB, memory());
      expect(committed.checkpoint).toEqual(checkpoint(head));
      expect(counted.calls).toEqual({ reads: 2, writes: 1 });

      const openStart = performance.now();
      const reopened = await new IncrementalAlpha(binding, counted, store).open();
      openTimes.push(performance.now() - openStart);
      sampledHeapMiB = Math.max(sampledHeapMiB, memory());
      expect(counted.calls).toEqual({ reads: 3, writes: 1 });
      expect(reopened).toMatchObject({ status: 'verified', snapshot: { version: mutations },
        projection: { counts: { transactions: mutations - 1 }, reconciliation: { difference: '0' } } });

      if (run === 0) {
        archiveBytes = bytes(await adapter.exportBackup());
        const book = dummy.read(binding);
        readBytes = bytes(canonicalJson(book));
        expect(book.metadata).toHaveLength(mutations + 1);
        expect(book.facts).toHaveLength(mutations + 2);
        expect(counted.calls).toEqual({ reads: 4, writes: 1 });
      }
    }
    expect(mutations + 1).toBeLessThan(MAX_GUARDS);
    expect(archiveBytes).toBeLessThan(MAX_ARCHIVE_BYTES);
    expect(writeBytes).toBeLessThan(MAX_BATCH_BYTES);
    const [openP50, openP95] = percentiles(openTimes);
    const [commitP50, commitP95] = percentiles(commitTimes);
    sample.push({ mutations, archiveBytes, readBytes, writeBytes, guardCount: mutations + 1, openP50, openP95, commitP50, commitP95,
      idleHeapMiB: Math.round(idleHeapMiB), sampledHeapMiB: Math.round(sampledHeapMiB) });
  }
  if (benchmark) console.table(sample);
}, 180_000);

it('measures layout 3 with the existing cap, exact readback and a blocked next append', async () => {
  const genesis = await sealReview(binding, null, seed[0]);
  const baseline = await sealReview(binding, genesis, seed[1]);
  const entries = [genesis, baseline];
  let { workspace } = await verifyReview(binding, entries);
  let last: Parameters<ReviewIncremental['commit']>[0] | undefined;
  for (let version = 2; version < mockVersionLimit; version++) {
    const working = controllerFor(workspace.native);
    const entry = working.startTransaction()!;
    unwrap(working.post({ ...entry, draft: { ...entry.draft, amount: String(1234 + version), note: 'Pembelian sintetis ' + version } }));
    const command = captureNative(working);
    last = { id: command.id, actorId, recordedAt, reason: 'Pencatatan sintetis', action: { kind: 'native', command } };
    const { state } = applyReviewChange(workspace, last);
    entries.push(await sealReview(binding, tipOf(entries.at(-1)!), { ...last, kind: 'change', expectedVersion: version - 1 }));
    workspace = state;
  }
  const previous = { ...binding, ...tipOf(entries.at(-2)!) };
  const writeBytes = bytes(JSON.stringify(reviewBatch(entries.at(-1)!)));
  let readBytes = 0;
  let archiveBytes = 0;
  const commitTimes = [];
  const openTimes = [];
  for (let run = 0; run < repetitions; run++) {
    const dummy = new ReviewWorkbook(binding, entries.slice(0, -1));
    const counted = count(dummy);
    const proof = new MemoryCheckpointStore();
    expect(proof.compareAndSet(undefined, { accepted: previous })).toBe(true);
    const adapter = new ReviewIncremental({ binding, ...counted }, proof);
    const start = performance.now();
    const committed = await adapter.commit(last!, previous);
    commitTimes.push(performance.now() - start);
    expect(committed).toMatchObject({ status: 'verified', workspace: { native: { version: mockVersionLimit - 1 } } });
    expect(counted.calls).toEqual({ reads: 2, writes: 1 });
    const openStart = performance.now();
    await adapter.open();
    openTimes.push(performance.now() - openStart);
    expect(counted.calls).toEqual({ reads: 3, writes: 1 });
    if (run === 0) {
      archiveBytes = bytes(await adapter.exportBackup());
      readBytes = bytes(canonicalJson(dummy.read(binding)));
      expect(counted.calls).toEqual({ reads: 4, writes: 1 });
      await expect(adapter.commit({ id: 'next', actorId, recordedAt, reason: 'Siklus sintetis',
        action: { kind: 'cycle', day: 28, estimate: null } }, committed.observed)).rejects.toThrow(/versi 64|64 versi/);
      expect(counted.calls.writes).toBe(1);
    }
  }
  const [openP50, openP95] = percentiles(openTimes);
  const [commitP50, commitP95] = percentiles(commitTimes);
  if (benchmark) console.table([{ mutations: mockVersionLimit - 2, archiveBytes, readBytes, writeBytes, guardCount: mockVersionLimit,
    openP50, openP95, commitP50, commitP95 }]);
}, 180_000);
