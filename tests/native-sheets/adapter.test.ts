import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../../src/native-preview/alpha/archive';
import { NativeSheetsAdapter } from '../../src/native-preview/alpha/sheets/adapter';
import { guardUnits, limits, makeRevisionBatch, utf8Bytes } from '../../src/native-preview/alpha/sheets/schema';
import type { BoundWitness } from '../../src/native-preview/alpha/sheets/schema';
import { archiveOf, binding, cloneFrom, DummySheets, post, proofOf, rawOf, setup, unwrap } from './dummy';

async function fixture() {
  const { controller, savings } = setup();
  const dummy = new DummySheets();
  const adapter = new NativeSheetsAdapter(binding, dummy.read);
  const backup = rawOf(controller);
  const accepted = await dummy.seed(archiveOf(controller));
  return { controller, savings, dummy, adapter, backup, accepted };
}

describe('native-only Sheets adapter and two-device dummy harness', () => {
  it('round-trips literal dates, signed balances, billion-rupiah income and K05 history through the engine', async () => {
    const { controller, adapter, dummy, savings, accepted } = await fixture();
    let proof = accepted;
    async function push() {
      const plan = await adapter.prepare(archiveOf(controller), proof);
      dummy.apply(plan.batch.requests);
      expect(await adapter.inspectPending(proof, plan.proposed)).toBe('candidate_on_sheet');
      proof = plan.proposed;
    }
    const income = post(controller);
    await push();
    const transfer = post(controller, { kind: 'transfer', destination: savings, categoryId: 'transfer-internal',
      amount: '30000', fee: '2000', note: '+uji literal' });
    await push();
    const review = unwrap(controller.startTransactionChange(transfer));
    unwrap(controller.changeTransaction(review, 'Uji koreksi', { ...review.draft, amount: '25000', fee: '1000', date: '2026-11-30' }));
    await push();
    unwrap(controller.changeTransaction(unwrap(controller.startTransactionChange(income)), 'Uji batal'));
    await push();

    const { raw, snapshot } = await adapter.open(proof);
    expect(raw).toBe(rawOf(controller));
    expect(canonicalJson(dummy.facts)).toContain('=1+1 📒');
    expect(canonicalJson(dummy.facts)).toContain('12345678901');
    expect(snapshot.audit).toHaveLength(2);
    const reopened = await cloneFrom(raw, proof.witness);
    expect(unwrap(reopened.projection)).toMatchObject({
      balances: { operational: '-126000', savings: '45000', tracked: '-81000' },
      flows: { externalIncome: '0', transactionFees: '1000' }, reconciliation: { difference: '0' },
    });
    expect(reopened.transactions.find(row => row.event.id === transfer))
      .toMatchObject({ event: { status: 'cancelled' }, changedBy: { reason: 'Uji koreksi' } });
  });

  it('allows one competing payload per version and rolls back both appends when the last subrequest collides', async () => {
    const { controller: first, adapter, dummy, accepted, backup } = await fixture();
    const second = await cloneFrom(backup, accepted.witness);
    const secondDevice = new NativeSheetsAdapter(binding, dummy.read);
    post(first, { amount: '123' });
    post(second, { amount: '456' });
    const [a, b] = await Promise.all([
      adapter.prepare(archiveOf(first), accepted), secondDevice.prepare(archiveOf(second), accepted),
    ]);
    expect(a.batch.requests[2].createDeveloperMetadata.developerMetadata.metadataId).toBe(3);
    expect(b.batch.requests[2].createDeveloperMetadata.developerMetadata.metadataId).toBe(3);
    expect(a.proposed.witness.revisions.at(-1)?.hash).not.toBe(b.proposed.witness.revisions.at(-1)?.hash);
    const outcomes = await Promise.allSettled([a, b].map(async plan => dummy.apply(plan.batch.requests)));
    expect(outcomes[0].status).toBe('fulfilled');
    expect(outcomes[1]).toMatchObject({ status: 'rejected', reason: new Error('Duplicate metadata ID') });
    expect(dummy.operations).toHaveLength(4);
    expect(dummy.facts).toHaveLength(4);
    await expect(secondDevice.prepare(archiveOf(second), accepted)).rejects.toThrow('bukti');
    await expect(secondDevice.inspectPending(accepted, b.proposed)).rejects.toThrow('bukti');
    await expect(adapter.inspectPending(accepted, a.proposed)).resolves.toBe('candidate_on_sheet');
  });

  it.each(['before', 'after'] as const)('determines state after %s-commit reply loss using retained proofs', async loss => {
    const { controller, adapter, dummy, accepted } = await fixture();
    post(controller);
    const plan = await adapter.prepare(archiveOf(controller), accepted);
    expect(() => dummy.apply(plan.batch.requests, loss)).toThrow('Lost');
    const assessment = await adapter.inspectPending(accepted, plan.proposed);
    expect(assessment).toBe(loss === 'before' ? 'previous' : 'candidate_on_sheet');
    if (assessment === 'previous') dummy.apply(plan.batch.requests);
    // Identical replay is also rejected by Sheets semantics. Recovery comes from readback.
    expect(() => dummy.apply(plan.batch.requests)).toThrow('Duplicate metadata ID');
    await expect(adapter.open(accepted)).rejects.toThrow('bukti');
    await expect(adapter.open(plan.proposed)).resolves.toMatchObject({ raw: rawOf(controller) });
  });

  it('shows why a deleted guard permits a raw stale append and why a retained witness still rejects it', async () => {
    const { controller, adapter, dummy, accepted } = await fixture();
    post(controller);
    const plan = await adapter.prepare(archiveOf(controller), accepted);
    dummy.apply(plan.batch.requests);
    dummy.metadata.delete(3);
    await expect(adapter.open(plan.proposed)).rejects.toThrow('guard');
    expect(() => dummy.apply(plan.batch.requests)).not.toThrow();
    await expect(adapter.open(plan.proposed)).rejects.toThrow('bukti');
  });

  it.each(['wrong id', 'changed data', 'visible to document', 'sheet scoped', 'foreign collision'] as const)
  ('rejects a tampered or unrelated guard (%s)', async type => {
    const { dummy, adapter, accepted } = await fixture();
    const original = dummy.metadata.get(2)!;
    const guards = {
      'wrong id': { metadataId: 10 },
      'changed data': { metadataValue: 'changed' },
      'visible to document': { visibility: 'DOCUMENT' },
      'sheet scoped': { location: { sheetId: 2 } },
      'foreign collision': { metadataKey: 'foreign-project.key' },
    };
    const altered = { ...original, ...guards[type] } as typeof original;
    dummy.metadata.delete(2);
    dummy.metadata.set(altered.metadataId, altered);
    await expect(adapter.open(accepted)).rejects.toThrow('Guard');
  });

  it('cannot detect a foreign-project ID before planning and rolls back when that ID collides', async () => {
    const { controller, dummy, accepted } = await fixture();
    const visible = dummy.workbook();
    const foreign = { ...dummy.metadata.get(2)!, metadataId: 3, metadataKey: 'other-project.key' };
    dummy.metadata.set(3, foreign);
    const adapter = new NativeSheetsAdapter(binding, { ...dummy.read, workbook: async () => visible });
    post(controller);
    const plan = await adapter.prepare(archiveOf(controller), accepted);
    expect(() => dummy.apply(plan.batch.requests)).toThrow('Duplicate metadata ID');
    expect(dummy.operations).toHaveLength(3);
    expect(dummy.facts).toHaveLength(3);
    await expect(adapter.inspectPending(accepted, plan.proposed)).resolves.toBe('previous');
  });

  it('rejects an internally consistent truncation and only verifies a backup matching the accepted proof', async () => {
    const { controller, adapter, dummy, accepted, backup } = await fixture();
    post(controller);
    const current = await proofOf(archiveOf(controller));
    const currentBackup = rawOf(controller);
    // Dummy contains a complete older workbook, not merely deleted cells.
    await expect(adapter.open(accepted)).resolves.toMatchObject({ raw: backup });
    await expect(adapter.open(current)).rejects.toThrow('bukti');
    await expect(adapter.open({ ...current, fileId: 'unrelated-dummy' })).rejects.toThrow('file dan dataset');
    await expect(adapter.open(undefined as unknown as BoundWitness)).rejects.toThrow('wajib tersedia');
    await expect(adapter.verifyBackup(backup, current)).rejects.toThrow('bukti');
    await expect(adapter.verifyBackup(currentBackup, current)).resolves.toMatchObject({
      snapshot: { version: 2 },
    });
    dummy.metadata.clear();
    await expect(adapter.open(current)).rejects.toThrow('bukti');
  });

  it('detects a Sheet-only commit and refuses to treat either a stale or missing independent proof as accepted', async () => {
    const { controller, adapter, dummy, accepted } = await fixture();
    post(controller);
    const plan = await adapter.prepare(archiveOf(controller), accepted);
    dummy.apply(plan.batch.requests);
    // Simulated independent store became unavailable after Sheets committed.
    await expect(adapter.open(accepted)).rejects.toThrow('bukti');
    await expect(adapter.inspectPending(accepted, undefined as unknown as BoundWitness)).rejects.toThrow('wajib tersedia');
    // Once the retained pending proof becomes available, recovery identifies the exact candidate.
    await expect(adapter.inspectPending(accepted, plan.proposed)).resolves.toBe('candidate_on_sheet');
  });

  it('rejects plans to rewrite, skip or cross datasets', async () => {
    const { controller, adapter, accepted } = await fixture();
    await expect(adapter.prepare(archiveOf(controller), accepted)).rejects.toThrow('tepat satu');
    post(controller);
    await expect(adapter.prepare({ ...archiveOf(controller), datasetId: 'dataset-other' }, accepted)).rejects.toThrow('dataset');
    post(controller);
    await expect(adapter.prepare(archiveOf(controller), accepted)).rejects.toThrow('tepat satu');
  });

  it('enforces guard, chunk and batch limits and preserves astral characters across chunk boundaries', async () => {
    const { controller } = await fixture();
    const row = archiveOf(controller).revisions.at(-1)!;
    expect(() => makeRevisionBatch(binding, { ...row, version: limits.versions }, 'digest')).toThrow('Batas versi');
    expect(() => makeRevisionBatch(binding, { ...row, payload: '😀'.repeat(500_000) }, 'digest')).toThrow('batas kapasitas');

    const marker = 'CHUNK_BOUNDARY';
    const prefix = canonicalJson({ ...row, payload: marker }).indexOf(marker);
    const boundary = makeRevisionBatch(binding, {
      ...row, payload: 'a'.repeat(limits.chunkUnits - prefix - 1) + '😀',
    }, 'digest');
    const [left, right] = boundary.requests[1].appendCells.rows.map(row => row.values[2].userEnteredValue.stringValue);
    expect(left).toHaveLength(limits.chunkUnits - 1);
    expect(right.startsWith('😀')).toBe(true);

    // Build a bounded multi-chunk checkpoint by posting through the existing engine.
    for (let i = 0; i < 40; i++) post(controller, { note: '📒'.repeat(60) });
    const archive = archiveOf(controller);
    const snapshot = await proofOf(archive);
    const batch = makeRevisionBatch(binding, archive.revisions.at(-1)!, snapshot.witness.revisions.at(-1)!.hash);
    const chunks = batch.requests[1].appendCells.rows.map(row => row.values[2].userEnteredValue.stringValue);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(text => text.length <= limits.chunkUnits && new TextDecoder().decode(new TextEncoder().encode(text)) === text)).toBe(true);
    expect(chunks.join('')).toBe(canonicalJson(archive.revisions.at(-1)));
    const dummy = new DummySheets();
    const proof = await dummy.seed(archive);
    await expect(new NativeSheetsAdapter(binding, dummy.read).open(proof)).resolves.toMatchObject({ raw: rawOf(controller) });
  });

  it('measures checkpoint growth through 100 transactions with bounded dummy readback', async () => {
    const { controller } = setup();
    const sample = [];
    const benchmark = process.env.GT_ALPHA_BENCH === '1';
    const timings = (times: number[]) => {
      const sorted = [...times].sort((a, b) => a - b);
      return [0.5, 0.95].map(quantile => Math.round(sorted[Math.ceil(sorted.length * quantile) - 1]));
    };
    for (let count = 1; count <= 100; count++) {
      post(controller, { amount: '10000', note: 'Catatan uji kapasitas 📒' });
      if (![10, 50, 100].includes(count)) continue;
      const archive = archiveOf(controller);
      const seed = new DummySheets();
      const previous = await seed.seed({ ...archive, revisions: archive.revisions.slice(0, -1) });
      const readTimes = [];
      const commitTimes = [];
      let batchBytes = 0;
      let factRows = 0;
      let metadataUnits = 0;
      for (let run = 0; run < (benchmark ? 20 : 1); run++) {
        const dummy = new DummySheets();
        dummy.operations = [...seed.operations];
        dummy.facts = [...seed.facts];
        dummy.metadata = new Map(seed.metadata);
        const adapter = new NativeSheetsAdapter(binding, dummy.read);

        const start = performance.now();
        const plan = await adapter.prepare(archive, previous);
        dummy.apply(plan.batch.requests);
        expect(await adapter.inspectPending(previous, plan.proposed)).toBe('candidate_on_sheet');
        commitTimes.push(performance.now() - start);

        const readStart = performance.now();
        const read = await adapter.open(plan.proposed);
        readTimes.push(performance.now() - readStart);
        expect(read.snapshot.version).toBe(count + 1);
        batchBytes = utf8Bytes(JSON.stringify(plan.batch));
        factRows = read.factRows;
        metadataUnits = read.metadataUnits;
        expect(metadataUnits).toBe([...dummy.metadata.values()].reduce((sum, guard) => sum + guardUnits(guard), 0));
      }
      const [readP50Ms, readP95Ms] = timings(readTimes);
      const [mockCommitP50Ms, mockCommitP95Ms] = timings(commitTimes);
      sample.push({ transactions: count, archiveBytes: utf8Bytes(rawOf(controller)), batchBytes, factRows,
        metadataUnits, readP50Ms, readP95Ms, mockCommitP50Ms, mockCommitP95Ms });
    }
    expect(sample.at(-1)?.archiveBytes).toBeLessThan(limits.archiveBytes);
    expect(sample.at(-1)?.factRows).toBeLessThan(limits.factRows);
    if (benchmark) console.table(sample);
  }, 90_000);
});
