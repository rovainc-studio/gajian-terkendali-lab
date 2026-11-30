import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../../src/native-preview/alpha/archive';
import { IncrementalAlpha } from '../../src/native-preview/alpha/incremental/adapter';
import { MemoryCheckpointStore, verifyBackup } from '../../src/native-preview/alpha/incremental/checkpoint';
import { DummyWorkbook } from '../../src/native-preview/alpha/incremental/dummy';
import { MAX_GUARDS, seal } from '../../src/native-preview/alpha/incremental/model';
import { compactGuard, decodeBook, identity, makeBatch, row } from '../../src/native-preview/alpha/incremental/sheet';
import { binding, checkpoint, fixture, post } from './fixtures';

async function harness() {
  const entries = await fixture();
  const book = new DummyWorkbook(binding, entries);
  const proof = checkpoint(entries[1]);
  const store = new MemoryCheckpointStore();
  const adapter = new IncrementalAlpha(binding, book, store);
  await adapter.pair(proof);
  return { entries, book, proof, store, adapter };
}

describe('layout 2 conflict and recovery', () => {
  it('records one operation, its facts, head and compact guard in the same mock commit', async () => {
    const { adapter, book, proof, store } = await harness();
    const intent = post(1);
    const { batch } = await adapter.prepare(intent, proof);
    const snapshot = await adapter.commit(intent, proof);
    expect(batch.requests).toHaveLength(4);
    expect(batch.requests[2].updateCells.start).toEqual({ sheetId: 1, rowIndex: 6, columnIndex: 1 });
    expect(batch.requests[3].createDeveloperMetadata.developerMetadata).toEqual({
      metadataId: 3, metadataKey: 'g', visibility: 'PROJECT', location: { spreadsheet: true },
    });
    expect(snapshot).toMatchObject({ status: 'verified', projection: {
      balances: { tracked: '1330000' }, reconciliation: { difference: '0' },
    } });
    expect(store.read()).toEqual({ accepted: snapshot.checkpoint });
    const raw = canonicalJson(book.read(binding));
    expect(raw).toContain('=1+1 📒 synthetic');
    expect(raw).not.toContain('formulaValue');
    expect(raw).not.toContain('snapshot');
    await expect(adapter.commit(post(2), proof)).rejects.toThrow('usang');
  });

  it.each([1, 2])('atomically rolls back the loser for a competing operation ID post-%s', async competingIndex => {
    const { adapter, book, proof, store: firstStore } = await harness();
    const secondStore = new MemoryCheckpointStore();
    const second = new IncrementalAlpha(binding, book, secondStore);
    await second.pair(proof);
    const actions = [post(1), post(competingIndex, true)];
    const outcomes = await Promise.allSettled([
      adapter.commit(actions[0], proof), second.commit(actions[1], proof),
    ]);
    const winner = outcomes.findIndex(result => result.status === 'fulfilled');
    expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const loser = 1 - winner;
    expect(outcomes[loser]).toMatchObject({ status: 'rejected', reason: new Error('ID metadata duplikat. Seluruh batch ditolak.') });
    const reopened = new IncrementalAlpha(binding, book, [firstStore, secondStore][loser]);
    expect(await reopened.open()).toMatchObject({ status: 'conflict-review', checkpoint: undefined });
    await expect(reopened.commit(actions[loser], proof)).rejects.toThrow('Head sudah berubah');
    const observed = await decodeBook(binding, book.read(binding));
    expect(observed.entries).toHaveLength(3);
    expect(observed.factRows).toBe(3);
    expect(observed.entries[2].intent).toEqual(actions[winner]);
    expect(book.read(binding).metadata).toHaveLength(3);
    await expect(reopened.acceptConflict(proof)).rejects.toThrow('ditinjau berubah');
    await reopened.acceptConflict(checkpoint(observed.entries[2]));
    expect((await reopened.open()).status).toBe('verified');
  });

  it('uses exact readback after a lost response, including on a reopened tab', async () => {
    const { adapter, book, store, proof } = await harness();
    await expect(adapter.commit(post(1), proof, 'after')).rejects.toThrow('sesudah commit');
    const pending = store.read()?.pending;
    expect(pending).toMatchObject({ id: 'post-1', version: 2 });
    expect(Object.keys(pending!).sort()).toEqual(['digest', 'id', 'version']);
    expect(canonicalJson(store.read())).not.toContain('synthetic');
    const reopened = new IncrementalAlpha(binding, book, store);
    const loaded = await reopened.open();
    expect(loaded).toMatchObject({ status: 'verified', checkpoint: { digest: pending!.digest } });
    expect(store.read()?.pending).toBeUndefined();
    expect(book.read(binding).operations).toHaveLength(4);
  });

  it('keeps a timed-out attempt unresolved until the exact payload is available for explicit retry', async () => {
    const { adapter, book, store, proof } = await harness();
    await expect(adapter.commit(post(1), proof, 'before')).rejects.toThrow('sebelum commit');
    const reopened = new IncrementalAlpha(binding, book, store);
    expect((await reopened.open()).status).toBe('unresolved-before-commit');
    await expect(reopened.commit(post(1, true), proof)).rejects.toThrow('digest pending');
    await expect(reopened.acceptConflict(proof)).rejects.toThrow('ditinjau berubah');
    await expect(reopened.exportBackup()).rejects.toThrow('pending');
    await expect(reopened.commit(post(1), proof)).resolves.toMatchObject({ status: 'verified' });
  });

  it('accepts an advanced book on a verified device, and requires transferred proof on a new device', async () => {
    const { adapter, book, proof } = await harness();
    const known = new IncrementalAlpha(binding, book, new MemoryCheckpointStore());
    await known.pair(proof);
    const { checkpoint: tip } = await adapter.commit(post(1), proof);
    expect((await known.open()).checkpoint).toEqual(tip);
    const fresh = new IncrementalAlpha(binding, book, new MemoryCheckpointStore());
    expect((await fresh.open()).status).toBe('unverified-first-open');
    await expect(fresh.commit(post(2), tip!)).rejects.toThrow('belum memiliki checkpoint');
    await expect(fresh.pair({ ...tip!, fileId: 'other-layout2-file' })).rejects.toThrow('binding');
    await expect(fresh.pair(tip!)).resolves.toEqual(tip);
  });

  it('detects a consistent tail rollback with known proof, checks an exact backup, and shows the new-device limitation', async () => {
    const { adapter, book, proof } = await harness();
    const oldBackup = await adapter.exportBackup();
    const oldBook = book.read(binding);
    const { checkpoint: tip } = await adapter.commit(post(1), proof);
    const backup = await adapter.exportBackup();
    book.simulateEdit(() => oldBook);
    await expect(adapter.open()).rejects.toThrow('Rollback');
    await expect(adapter.commit(post(2), tip!)).rejects.toThrow('Rollback');
    const fresh = new IncrementalAlpha(binding, book, new MemoryCheckpointStore());
    expect(await fresh.open()).toMatchObject({ status: 'unverified-first-open', observed: { version: 1 } });
    await expect(fresh.pair(tip!)).rejects.toThrow('Rollback');
    await expect(verifyBackup(binding, oldBackup, tip!)).rejects.toThrow('Rollback');
    await expect(verifyBackup(binding, backup, proof)).rejects.toThrow('sama persis');
    await expect(verifyBackup(binding, backup.replace('=1+1', '=2+2'), tip!)).rejects.toThrow('Digest');
    const recovered = await verifyBackup(binding, backup, tip!);
    const scratch = new DummyWorkbook(binding, recovered.entries);
    const reopened = new IncrementalAlpha(binding, scratch, new MemoryCheckpointStore());
    await expect(reopened.pair(tip!)).resolves.toEqual(tip);
    await expect(adapter.open()).rejects.toThrow('Rollback'); // Reading a backup never mutates the original workbook.
  });

  it('rejects a consistent new fork even when its head is as high as the pinned proof', async () => {
    const { adapter, book, entries, proof } = await harness();
    const fork = await seal(binding.datasetId, entries[1], post(1, true));
    const { checkpoint: tip } = await adapter.commit(post(1), proof);
    const competing = new DummyWorkbook(binding, [...entries, fork]);
    book.simulateEdit(() => competing.read(binding));
    await expect(adapter.open()).rejects.toThrow('Rollback');
    const fresh = new IncrementalAlpha(binding, book, new MemoryCheckpointStore());
    await expect(fresh.pair(tip!)).rejects.toThrow('Rollback');
  });

  it('demonstrates that deleting a guard can admit a stale raw batch and that reopen then fails closed', async () => {
    const { adapter, book, proof } = await harness();
    const plan = await adapter.prepare(post(1), proof);
    await adapter.commit(post(1, true), proof);
    book.simulateEdit(current => ({ ...current, metadata: current.metadata.slice(0, -1) }));
    await expect(adapter.open()).rejects.toThrow('Guard');
    expect(() => book.apply(plan.batch)).not.toThrow();
    await expect(adapter.open()).rejects.toThrow('Guard');
  });

  it.each(['head', 'facts', 'formula', 'hash-link', 'extra fact', 'extra guard', 'guard scope'] as const)(
    'fails closed on manual edit of %s', async what => {
      const { adapter, book, proof } = await harness();
      await adapter.commit(post(1), proof);
      book.simulateEdit(current => {
        const operations = [...current.operations];
        const facts = [...current.facts];
        if (what === 'head') return { ...current, identity: identity(binding, proof) };
        if (what === 'extra guard') return { ...current, metadata: [...current.metadata, compactGuard(3)] };
        if (what === 'guard scope') return { ...current, metadata: [compactGuard(0), { ...compactGuard(1), visibility: 'DOCUMENT' }, compactGuard(2)] };
        if (what === 'facts') facts.pop();
        if (what === 'extra fact') facts.push(facts.at(-1)!);
        if (what === 'hash-link') operations[2] = { values: operations[2].values.map((cell, i) =>
          i === 2 ? row(['0'.repeat(64)]).values[0] : cell) };
        if (what === 'formula') Reflect.set(facts.at(-1)!.values, 2, { userEnteredValue: { formulaValue: '=1+1' } });
        return { ...current, operations, facts };
      });
      await expect(adapter.open()).rejects.toThrow();
    },
  );

  it('binds to the dummy owner and dataset and keeps the in-memory checkpoint monotonic', async () => {
    const { entries, book, store, adapter, proof } = await harness();
    const trusted = store.read()!;
    expect(() => store.compareAndSet(trusted, { accepted: checkpoint(entries[0]) })).toThrow('dimundurkan');
    expect(() => store.compareAndSet(trusted, { accepted: { ...trusted.accepted, digest: '0'.repeat(64) } })).toThrow('diganti');
    await expect(new IncrementalAlpha({ ...binding, datasetId: 'other-dataset' }, book, store).open()).rejects.toThrow('tidak terikat');
    book.simulateAccess({ id: binding.fileId, ownedByMe: false });
    await expect(adapter.commit(post(1), proof)).rejects.toThrow('Kepemilikan');
    expect(store.read()).toEqual(trusted);
  });

  it('enforces the permanent metadata budget and preserves atomicity with a malformed subrequest', async () => {
    const { book, entries } = await harness();
    expect(compactGuard(MAX_GUARDS - 1).metadataId).toBe(30_000);
    expect(() => compactGuard(MAX_GUARDS)).toThrow('Batas metadata');
    const entry = await seal(binding.datasetId, entries.at(-1)!, post(1));
    const batch = makeBatch(entry);
    const bad = structuredClone(batch);
    Reflect.set(bad.requests[1].appendCells, 'sheetId', 999);
    const original = book.read(binding);
    expect(() => book.apply(bad)).toThrow('Subrequest');
    expect(book.read(binding)).toEqual(original);
  });
});
