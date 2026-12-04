import { describe, expect, it } from 'vitest';
import { Layout4, MemoryDevice, restoreLayout4, verifyArchive } from '../../engineering/layout4/client';
import type { Intent, Setup, State } from '../../engineering/layout4/finance';
import { identityAddresses } from '../../engineering/layout4/identity';
import { readPlan } from '../../engineering/layout4/journal';
import type { Batch, ReadPlan, View } from '../../engineering/layout4/journal';
import { MockWorkbook, ProjectQuota, RequestMeter } from '../../engineering/layout4/mock';
import type { Archive, Fault } from '../../engineering/layout4/mock';
import { timelineAddresses } from '../../engineering/layout4/timeline';
import { LIMIT, decode, describeSegment, digest, encode, guardFor, hash, hashEntry, proofFor } from '../../engineering/layout4/wire';
import { at, binding, clock, expense, fill, income, opening, post, start, transfer } from './fixtures';

function state(client: Layout4) { return decode<State>(client.device.read().state!.checkpoint); }
function prior(client: Layout4) { return client.device.read().state!.proof; }

function preview(label: string, client: Layout4) {
  if (process.env.GT_LAYOUT4_PREVIEW !== '1') return;
  const local = client.device.read().state!;
  console.log(JSON.stringify({ tahap: label, versiTerverifikasi: local.proof.head.version,
    segmenAktif: local.proof.head.active.segment, operasiSegmen: local.proof.head.active.count,
    simpanTertunda: Boolean(local.pending), ...client.workbook.meter.totals }));
}

describe('Layout 4 operasional sintetis', () => {
  it('rejects a future setup clock and future opening date while accepting past setup', async () => {
    const future = { ...opening, recordedAt: '2026-12-03T10:00:00.000Z' };
    const futureOpening = { ...future, opening: { ...future.opening, date: '2026-12-02' } };
    await expect(start(undefined, future)).rejects.toThrow(/saldo awal melebihi jam/);
    await expect(start(undefined, futureOpening)).rejects.toThrow(/saldo awal melebihi jam/);
    await expect(start(undefined, { ...opening, opening: futureOpening.opening })).rejects.toThrow();
    const oldSetup = { ...opening, recordedAt: '2026-11-30T10:00:00.000Z' };
    const past = await start(undefined, oldSetup);
    expect(await past.open()).toMatchObject({ tracked: '980000', difference: '0' });
    const restored = restoreLayout4(binding, await past.exportArchive(), past.witness(), () => new Date('2026-11-01T00:00:00.000Z'));
    expect(await restored.open()).toEqual(await past.open());
  });

  it('checks a successor against a trusted checkpoint without writing or adopting the remote head', async () => {
    const writer = await start();
    await writer.commit(post(writer, 'common', income('1000')));
    const reader = new Layout4(writer.workbook, new MemoryDevice(), clock);
    await reader.pair(writer.witness());
    await writer.commit(post(writer, 'next', expense('100')));
    const head = writer.witness();
    const writes = writer.workbook.meter.totals.writes;
    const original = reader.device.read();
    await expect(reader.inspectSuccessorFromTrustedCheckpoint()).resolves.toEqual({
      candidate: head, projection: await writer.open(),
    });
    expect(reader.device.read()).toEqual(original);
    expect(writer.workbook.meter.totals.writes).toBe(writes);
    await expect(writer.inspectSuccessorFromTrustedCheckpoint()).resolves.toMatchObject({ candidate: head });
  });

  it('keeps the trusted checkpoint when workbook access changes after replay input is read', async () => {
    const writer = await start();
    const reader = new Layout4(writer.workbook, new MemoryDevice(), clock);
    await reader.pair(writer.witness());
    await writer.commit(post(writer, 'saved', income('100')));
    const trusted = reader.device.read();
    const raw = await writer.exportArchive();
    writer.workbook.tamper('access', '', 'changed');
    const transport = {
      binding: writer.workbook.binding,
      read: (plan: ReadPlan) => writer.workbook.read(plan),
      atomic: () => { throw new Error('Sinkronisasi tidak boleh menulis ke workbook.'); },
      exportRaw: () => raw,
    };
    await expect(new Layout4(transport, reader.device, clock).inspectSuccessorFromTrustedCheckpoint())
      .rejects.toThrow(/Akses workbook atau pemilik berbeda/);
    expect(reader.device.read()).toEqual(trusted);
  });

  it('checks transport ownership again after reading the candidate head', async () => {
    const writer = await start();
    const reader = new Layout4(writer.workbook, new MemoryDevice(), clock);
    await reader.pair(writer.witness());
    await writer.commit(post(writer, 'saved', income('100')));
    const trusted = reader.device.read();
    const calls: string[] = [];
    const transport = {
      binding: writer.workbook.binding,
      read: (plan: ReadPlan) => {
        calls.push('read');
        return writer.workbook.read(plan);
      },
      atomic: () => { throw new Error('Pemeriksaan tidak boleh menulis ke workbook.'); },
      exportRaw: () => writer.workbook.exportRaw(),
      recheckOwner: async () => {
        calls.push('owner');
        throw new Error('Workbook tidak lagi privat.');
      },
    };
    await expect(new Layout4(transport, reader.device, clock).inspectSuccessorFromTrustedCheckpoint())
      .rejects.toThrow(/tidak lagi privat/);
    expect(calls).toEqual(['read', 'owner']);
    expect(reader.device.read()).toEqual(trusted);
  });

  it('rejects unanchored, forked, rolled back and pending checkpoints before adopting any history', async () => {
    const writer = await start();
    const reader = new Layout4(writer.workbook, new MemoryDevice(), clock);
    await expect(reader.inspectSuccessorFromTrustedCheckpoint()).rejects.toThrow(/Bukti perangkat/);
    await writer.commit(post(writer, 'trusted', income('100')));
    await reader.pair(writer.witness());
    const trusted = reader.device.read();

    const rollback = await start();
    await expect(new Layout4(rollback.workbook, reader.device, clock).inspectSuccessorFromTrustedCheckpoint()).rejects.toThrow(/lebih lama/);

    const fork = await start();
    await fork.commit(post(fork, 'other', income('200')));
    await fork.commit(post(fork, 'later', income('300')));
    await expect(new Layout4(fork.workbook, reader.device, clock).inspectSuccessorFromTrustedCheckpoint())
      .rejects.toThrow(/berbeda dari checkpoint tepercaya/);
    expect(reader.device.read()).toEqual(trusted);

    await expect(reader.commit(post(reader, 'uncertain', expense('1')), 'after')).rejects.toThrow();
    const pending = reader.device.read();
    await expect(reader.inspectSuccessorFromTrustedCheckpoint()).rejects.toThrow(/Selesaikan pending/);
    expect(reader.device.read()).toEqual(pending);
  });

  it('maintains cash and historical names/category snapshots across changes, correction and cancellation', async () => {
    const client = await start();
    await client.commit({ ...client.stamp('cat-create'), kind: 'category', payload: {
      action: 'create', categoryId: 'angkut', kind: 'expense', expectedVersion: 0,
      style: { name: 'Angkut sintetis', icon: 'list', color: 'clay', budgetGroup: 'needs' },
    } });
    await client.commit(post(client, 'expense', { ...expense(), categoryId: 'angkut' }));
    await client.commit(post(client, 'salary', income()));
    await client.commit(post(client, 'deposit', transfer()));
    await client.commit({ ...client.stamp('account-open'), kind: 'account', payload: {
      kind: 'open', accountId: 'project', label: 'Kas proyek', type: 'operational', expectedVersion: 4,
    } });
    await client.commit({ ...client.stamp('account-rename'), kind: 'account', payload: {
      kind: 'rename', accountId: 'ops', id: 'ops', label: 'Kas diganti', expectedVersion: 5,
    } });
    await client.commit({ ...client.stamp('cat-archive'), kind: 'category', payload: {
      action: 'archive', categoryId: 'angkut', id: 'angkut', expectedVersion: 6,
    } });
    await expect(client.commit(post(client, 'archived-category', { ...expense(), categoryId: 'angkut' }))).rejects.toThrow(/Kategori/);
    await expect(client.commit(post(client, 'pre-open', { ...expense(), account: 'project' }))).rejects.toThrow(/account_not_open/);
    const target = await client.review('expense');
    const corrected = await client.commit({ ...client.stamp('change'), kind: 'correct', payload: {
      target, reason: 'Cocokkan struk', replacement: { ...expense('8000', '2026-11-22'), categoryId: 'angkut' },
    } });
    expect(corrected.projection).toMatchObject({ tracked: '2175163', income: '1203199', expenses: '8000', fees: '36', count: 3, difference: '0' });
    await expect(client.review('expense')).rejects.toThrow(/sudah diganti/);
    const adjusted = await client.review('transaction.change');
    const cancelled = await client.commit({ ...client.stamp('undo'), kind: 'cancel', payload: { target: adjusted, reason: 'Duplikasi struk' } });
    expect(cancelled.projection).toMatchObject({ tracked: '2183186', expenses: '0', fees: '13', savings: '81000', count: 2, difference: '0' });
    const archive = decode<Archive>(await client.exportArchive());
    expect(decode(archive.records[1])).toMatchObject({ transaction: { accounts: [{ label: 'Kas operasional' }] } });
    expect(decode(archive.records[7])).toMatchObject({
      transaction: { accounts: [{ label: 'Kas diganti' }], details: { category: { name: 'Angkut sintetis', archived: false } } },
      audit: { references: { originalRecordId: 'expense', resultingRecordId: 'transaction.change' } },
    });
    expect(decode(archive.records[8])).toMatchObject({ audit: {
      references: { originalRecordId: 'expense', previousRecordId: 'transaction.change', resultingRecordId: null },
    } });
  });

  it('checks a backdated closing balance even when current cash and cumulative flows fit', async () => {
    const setup = { ...opening, opening: { ...opening.opening, balances: [
      { accountId: 'ops', amount: '9007199254740990' }, { accountId: 'save', amount: '-9007199254740990' },
    ] } };
    const client = await start(undefined, setup);
    const inbound = { ...transfer('1', '2026-11-11'), account: 'save', destination: 'ops', fee: '0' };
    await client.commit(post(client, 'in', inbound));
    await client.commit(post(client, 'out', { ...transfer('1', '2026-11-12'), fee: '0' }));
    const committed = client.witness();
    await expect(client.commit(post(client, 'bad-prefix', inbound))).rejects.toThrow(/Saldo akhir historis/);
    expect(client.witness()).toEqual(committed);
    expect(await client.open()).toMatchObject({ tracked: '0', fees: '0', difference: '0' });
  });

  it('uses a deterministic Jakarta clock and clamps leap-month payday; estimates do not post cash', async () => {
    let now = '2028-02-28T16:59:30.000Z';
    const setup = { ...opening, recordedAt: now, opening: { ...opening.opening, date: '2028-01-30' } };
    const client = await Layout4.create(binding, setup, undefined, () => new Date(now));
    await client.commit({ ...client.stamp('cycle-1'), kind: 'cycle', payload: { day: 31, estimate: '7200101' } });
    expect(state(client).today).toBe('2028-02-28');
    await client.commit({ ...client.stamp('cycle-2'), kind: 'cycle', payload: { day: 30, estimate: '7300101' } });
    expect(state(client).payday).toEqual([{ from: '2028-01-30', day: 31 }, { from: '2028-02-29', day: 30 }]);
    now = '2028-02-28T17:00:00.000Z';
    await client.commit(post(client, 'new-day', income('1', '2028-02-29')));
    expect(state(client).today).toBe('2028-02-29');
    expect(await client.open()).toMatchObject({ tracked: '980001', difference: '0' });
    await expect(client.commit({ ...post(client, 'future', income('1', '2028-02-29')), recordedAt: '2028-02-28T17:00:01.000Z' }))
      .rejects.toThrow(/jam perangkat/);
  });

  it('rotates atomically on count and retries the exact pending candidate before and after commit', async () => {
    const client = await start();
    await fill(client, LIMIT.operations);
    const openingTarget = await client.review('fact-1');
    const initial = client.witness();
    preview('Segmen penuh', client);
    const candidate: Intent = { ...client.stamp('rotation'), kind: 'correct', payload: {
      target: openingTarget, replacement: expense('52', '2026-11-10'), reason: 'Perbaiki nilai',
    } };
    await expect(client.commit(candidate, 'before')).rejects.toThrow(/sebelum batch/);
    const pending = client.device.read().state!.pending;
    preview('Timeout sebelum simpan', client);
    expect(prior(client)).toEqual(initial);
    expect(client.workbook.storage().segments).toBe(1);
    await expect(client.commit(post(client, 'fresh'))).rejects.toThrow(/pending/);
    await expect(client.retry('after')).rejects.toThrow(/setelah batch/);
    expect(client.device.read().state!.pending).toBe(pending);
    const writes = client.workbook.meter.totals.writes;
    const restarted = new Layout4(client.workbook, client.device, clock);
    const result = await restarted.retry();
    preview('Rotasi terverifikasi setelah baca balik', restarted);
    expect(client.workbook.meter.totals.writes).toBe(writes);
    expect(result.proof.head.active).toMatchObject({ segment: 1, first: 251, count: 1 });
    expect(result.projection).toMatchObject({ count: 250, difference: '0' });
    await expect(client.commit(post(client, 'fact-1'))).rejects.toThrow(/ID operasi sudah dipakai/);
    const corrected = await client.review('transaction.rotation');
    await client.commit({ ...client.stamp('cross-cancel'), kind: 'cancel', payload: { target: corrected, reason: 'Batalkan' } });
    const proof = client.witness();
    const archive = await client.exportArchive();
    const restored = restoreLayout4(binding, archive, proof, clock);
    expect(restored.witness()).toEqual(proof);
    const reopened = await restored.open();
    expect(reopened).toMatchObject({ count: 249, difference: '0' });
    preview('Arsip dipulihkan dengan bukti terpisah', restored);
    if (process.env.GT_LAYOUT4_PREVIEW === '1') {
      console.log(JSON.stringify({ rekonsiliasi: reopened.difference, transaksiAktif: reopened.count }));
    }
    await restored.commit(post(restored, 'after-restore', income()));
    expect(restored.witness().head.version).toBe(proof.head.version + 1);
  }, 60_000);

  it('rotates on UTF-8 size with large valid rows before exhausting the count limit', async () => {
    const longA = 'ops-' + 'a'.repeat(110);
    const longB = 'save-' + 's'.repeat(109);
    const setup: Setup = { ...opening, opening: { ...opening.opening, accounts: [
      { id: longA, label: '額'.repeat(60), type: 'operational' }, { id: longB, label: '貯'.repeat(60), type: 'savings' },
    ], balances: [{ accountId: longA, amount: '900000' }, { accountId: longB, amount: '80000' }] } };
    const client = await start(undefined, setup);
    for (let index = 1; index <= LIMIT.operations; index++) {
      const intent = post(client, 'large-' + 'x'.repeat(106) + index, {
        ...transfer('1'), account: longA, destination: longB, note: '金'.repeat(120),
      });
      const { proof } = await client.commit({ ...intent, actorId: 'actor-' + 'y'.repeat(110) });
      if (proof.head.active.segment === 1) {
        expect(index).toBeLessThanOrEqual(LIMIT.operations);
        const kit = decode<Archive>(await client.exportArchive());
        const previous = decode<{ closed: { count: number; size: number } }>(kit.manifests[0]).closed;
        expect(previous.count).toBeLessThan(LIMIT.operations);
        expect(previous.size).toBeLessThanOrEqual(LIMIT.segmentBytes);
        expect(previous.size + Buffer.byteLength(kit.records.at(-1)!, 'utf8') + 1).toBeGreaterThan(LIMIT.segmentBytes);
        return;
      }
    }
    throw new Error('Fixture tidak memicu rotasi byte.');
  }, 60_000);
});

describe('Trust, konkurensi, kuota dan pemulihan Layout 4', () => {
  it.each(['correct', 'cancel'] as const)('rechecks the archived source during atomic %s and retains pending for exact retry', async kind => {
    class SourceRace extends MockWorkbook {
      changeBeforePublication: string | null | undefined;
      override atomic(raw: string, fault?: Fault, metered = true) {
        if (this.changeBeforePublication !== undefined) {
          this.tamper('record', 1, this.changeBeforePublication);
          this.changeBeforePublication = undefined;
        }
        super.atomic(raw, fault, metered);
      }
    }
    const book = new SourceRace(binding, opening);
    const client = new Layout4(book, new MemoryDevice(), clock);
    await client.pair((await start()).witness());
    await fill(client, LIMIT.operations + 1);
    const target = await client.review('fact-1');
    const before = client.witness();
    const plan = readPlan(before, undefined);
    const originalState = book.read(plan);
    const original = (JSON.parse(book.read({ ...plan, row: target.version })) as View).row!;
    const stamp = client.stamp('race-' + kind);
    const intent: Intent = kind === 'correct'
      ? { ...stamp, kind, payload: { target, reason: 'Koreksi uji', replacement: expense('2') } }
      : { ...stamp, kind, payload: { target, reason: 'Pembatalan uji' } };

    book.changeBeforePublication = kind === 'correct' ? original.replace('Belanja sintetis', 'Catatan berubah') : null;
    await expect(client.commit(intent)).rejects.toThrow(/asal hilang atau berubah/);
    const pending = client.device.read().state!.pending!;
    expect(prior(client)).toEqual(before);
    expect(book.read(plan)).toBe(originalState);
    const next = decode<Batch>(pending);
    const unseen = JSON.parse(book.read({ ...plan, guard: next.proof.head.version, row: next.proof.head.version })) as View;
    expect(unseen).toMatchObject({ guard: null, row: null });
    await expect(client.open()).rejects.toThrow(/pending/);
    await expect(client.retry()).rejects.toThrow(/asal hilang atau berubah/);
    expect(client.device.read().state!.pending).toBe(pending);

    book.tamper('record', target.version, original);
    const confirmed = await client.retry();
    expect(confirmed.proof).toEqual(next.proof);
    expect(confirmed.projection).toMatchObject({ difference: '0', count: kind === 'correct' ? 251 : 250 });
  }, 60_000);

  it('withholds in-flight balances and transaction review when another tab starts a pending save', async () => {
    const a = await start();
    await a.commit(post(a, 'original'));
    const tab = new Layout4(a.workbook, a.device, clock);
    const [save, open, review] = await Promise.allSettled([
      a.commit(post(a, 'pending'), 'before'), tab.open(), tab.review('original'),
    ]);
    expect(save).toMatchObject({ status: 'rejected', reason: { message: expect.stringMatching(/sebelum batch/) } });
    for (const read of [open, review]) {
      expect(read).toMatchObject({ status: 'rejected', reason: { message: expect.stringMatching(/Checkpoint berubah/) } });
    }
    await a.retry();
    expect(await tab.open()).toMatchObject({ count: 2, difference: '0' });
    expect((await tab.review('original')).version).toBe(1);
  });

  it('rejects a journal entry with the wrong parent before publishing any part of the batch', async () => {
    const a = await start();
    await expect(a.commit(post(a, 'candidate'), 'before')).rejects.toThrow(/sebelum batch/);
    const batch = decode<Batch>(a.device.read().state!.pending!);
    const record = encode({ ...decode<object>(batch.record), previous: digest('unrelated head') });
    const proof = proofFor(binding, { ...batch.proof.head,
      entry: hashEntry(binding, record), active: describeSegment(0, 1, [record]) });
    expect(() => a.workbook.atomic(encode({ ...batch, record, proof, guard: guardFor(proof) }))).toThrow(/tidak terhubung/);
    expect(a.workbook.storage()).toMatchObject({ recordBytes: 0, manifestBytes: 0 });
    expect((await a.retry()).proof).toEqual(batch.proof);
  });

  it('rejects a competing writer while one CAS wins on the device and one guard wins across devices', async () => {
    const a = await start();
    const tab = new Layout4(a.workbook, a.device, clock);
    const writes = a.workbook.meter.totals.writes;
    const same = await Promise.allSettled([a.commit(post(a, 'winner')), tab.commit(post(tab, 'other-tab'))]);
    expect(same.filter(row => row.status === 'fulfilled')).toHaveLength(1);
    expect(a.workbook.meter.totals.writes - writes).toBe(1);
    const b = new Layout4(a.workbook, new MemoryDevice(), clock);
    await b.pair(a.witness());
    const split = await Promise.allSettled([a.commit(post(a, 'first-device')), b.commit(post(b, 'second-device'))]);
    expect(split.filter(row => row.status === 'fulfilled')).toHaveLength(1);
    const [winner, loser] = split[0].status === 'fulfilled' ? [a, b] : [b, a];
    await expect(loser.retry()).rejects.toThrow(/Head atau guard/);
    await expect(loser.exportArchive()).rejects.toThrow(/pending/);
    const resumed = restoreLayout4(binding, await winner.exportArchive(), winner.witness(), clock);
    expect(await resumed.open()).toMatchObject({ count: 2, difference: '0' });
  });

  it('requires independently supplied proof and rejects access, stale proof and self-consistent snapshot changes', async () => {
    const a = await start();
    const stale = a.witness();
    await a.commit(post(a, 'posted'));
    const latest = a.witness();
    const empty = new Layout4(a.workbook, new MemoryDevice(), clock);
    await expect(empty.open()).rejects.toThrow(/independen/);
    await expect(empty.pair(stale)).rejects.toThrow(/Head atau guard/);
    await expect(empty.pair({ ...latest, binding: { ...binding, ownerId: 'dummy-account-lain' } })).rejects.toThrow(/Bukti head/);
    a.workbook.tamper('access', '', encode({ binding, permissions: ['owner', 'writer'] }));
    await expect(a.open()).rejects.toThrow(/pemilik berbeda/);
    a.workbook.tamper('access', '', encode({ binding, permissions: ['owner'] }));
    const fake = encode({ ...state(a), income: '10' });
    const forged = proofFor(binding, { ...latest.head, state: hash(fake) });
    a.workbook.tamper('checkpoint', '', fake);
    a.workbook.tamper('proof', '', encode(forged));
    a.workbook.tamper('guard', 1, encode(guardFor(forged)));
    await expect(a.commit(post(a, 'must-freeze'))).rejects.toThrow(/Head atau guard/);
    await expect(empty.open()).rejects.toThrow(/independen/);
  });

  it('checks authenticated nonmembership, historical balances, guard reuse and active row bytes', async () => {
    const a = await start();
    const reqs = a.workbook.meter.totals;
    const id = 'forged';
    const address = identityAddresses([id])[0];
    a.workbook.tamper('cell', address, encode([{ id, kind: 'operation', version: 0, entry: prior(a).head.entry }]));
    await expect(a.commit(post(a, id))).rejects.toThrow(/Bukti keanggotaan/);
    a.workbook.tamper('cell', address, null);
    const [cash] = timelineAddresses([{ series: 'a:ops', on: opening.opening.date, amount: 1n }]);
    a.workbook.tamper('cell', cash, encode([null, null, '125']));
    await expect(a.commit(post(a, 'balance-tamper', expense('5', opening.opening.date)))).rejects.toThrow(/saldo historis/);
    expect(a.workbook.meter.totals.writes).toBe(reqs.writes);

    const b = await start();
    b.workbook.tamper('guard', 1, encode(guardFor(b.witness())));
    await expect(b.commit(post(b, 'colliding-guard'))).rejects.toThrow(/pernah digunakan/);
    await expect(b.retry()).rejects.toThrow(/pernah digunakan/);
    const c = await start();
    await c.commit(post(c, 'active'));
    c.workbook.tamper('record', 1, null);
    await expect(c.open()).rejects.toThrow(/Jurnal aktif/);
    await expect(c.commit(post(c, 'blocked'))).rejects.toThrow(/Jurnal aktif/);
  });

  it('fails closed on old source tampering when addressed, and catches the rest on full audit', async () => {
    const a = await start();
    await fill(a, LIMIT.operations + 1);
    const target = await a.review('fact-1');
    const witness = a.witness();
    const good = await a.exportArchive();
    const archive = decode<Archive>(good);
    const firstBucket = identityAddresses(['fact-1'])[0];
    const index = JSON.parse(a.workbook.read(readPlan(witness, undefined, undefined, 'fact-1'))) as View;
    const originalBucket = index.cells.find(([address]) => address === firstBucket)![1];
    a.workbook.tamper('cell', firstBucket, null);
    await expect(a.commit(post(a, 'fact-1'))).rejects.toThrow(/Bukti keanggotaan/);
    a.workbook.tamper('cell', firstBucket, originalBucket);
    a.workbook.tamper('record', 1, archive.records[0].replace('Belanja sintetis', 'Bukti dipalsukan'));
    expect(await a.open()).toMatchObject({ count: LIMIT.operations + 1, difference: '0' });
    await expect(a.commit({ ...a.stamp('historical'), kind: 'cancel', payload: { target, reason: 'Batal' } }))
      .rejects.toThrow(/asal hilang atau berubah/);
    await expect(a.exportArchive()).rejects.toThrow(/replay/);
    const forgedManifest = encode({ previous: digest('fake-parent'), closed: describeSegment(0, 1, archive.records.slice(0, LIMIT.operations)) });
    a.workbook.tamper('manifest', 0, forgedManifest);
    await expect(a.open()).rejects.toThrow(/Manifest/);
    expect(verifyArchive(binding, good, witness).projection.difference).toBe('0');
    expect(() => verifyArchive({ ...binding, fileId: 'dummy-other' }, good, witness)).toThrow(/Bukti head/);
    const forgedReceipt = [...archive.records];
    forgedReceipt[0] = forgedReceipt[0].replace('Kas operasional', 'Kas penyerang');
    expect(() => verifyArchive(binding, encode({ ...archive, records: forgedReceipt }), witness)).toThrow(/replay/);
    const olderVersion = await start();
    const olderKit = await olderVersion.exportArchive();
    expect(() => verifyArchive(binding, olderKit, witness)).toThrow(/sumber tepercaya/);
  }, 60_000);

  it('does not accept incomplete readback and recovers a pending exact candidate after a checked 429 backoff', async () => {
    class DroppedReceipt extends MockWorkbook {
      drop = true;
      override read(plan: ReadPlan, metered = true) {
        const raw = super.read(plan, metered);
        if (!this.drop || plan.row !== 1) return raw;
        return JSON.stringify({ ...(JSON.parse(raw) as View), row: null });
      }
    }
    const expected = (await start()).witness();
    const book = new DroppedReceipt(binding, opening);
    const a = new Layout4(book, new MemoryDevice(), clock);
    await a.pair(expected);
    await expect(a.commit(post(a, 'missing-readback'))).rejects.toThrow(/Baca balik/);
    expect(prior(a).head.version).toBe(0);
    book.drop = false;
    await a.retry();
    expect(a.witness().head.version).toBe(1);
    expect(book.meter.totals.writes).toBe(1);

    let now = 59000;
    const meter = new RequestMeter({ clock: () => now, perUser: 2, project: new ProjectQuota() });
    const b = await start(meter);
    const error = await b.commit(post(b, 'quota-readback')).catch(error => error);
    expect(error).toMatchObject({ status: 429 });
    expect(prior(b).head.version).toBe(0);
    await expect(b.retry()).rejects.toMatchObject({ status: 429 });
    now += error.retryAfterMs;
    const retried = await b.retry();
    expect(retried.proof.head.version).toBe(1);
    expect(meter.totals).toMatchObject({ writes: 1, denied: 2 });
  });

  it('rejects partially applied receipt/index changes even when head and guard are present', async () => {
    class PartialBook extends MockWorkbook {
      override atomic(raw: string, fault?: Fault, metered = true) {
        super.atomic(raw, fault, metered);
        const first = decode<Batch>(raw).cells[0][0];
        this.tamper('cell', first, null);
      }
    }
    const book = new PartialBook(binding, opening);
    const client = new Layout4(book, new MemoryDevice(), clock);
    await client.pair((await start()).witness());
    await expect(client.commit(post(client, 'partial-write'))).rejects.toThrow(/Baca balik/);
    await expect(client.retry()).rejects.toThrow(/Baca balik/);
    expect(prior(client).head.version).toBe(0);
  });

  it('models a burst of twenty commits per account against independent user and shared project quotas', () => {
    let now = 10_000;
    const project = new ProjectQuota(300);
    const clients = Array.from({ length: 8 }, () => new RequestMeter({ clock: () => now, perUser: 60, project }));
    function attempt(meter: RequestMeter) {
      meter.request('read', 0, 1);
      meter.request('write', 0, 1);
      meter.request('read', 0, 1);
    }
    for (const meter of clients.slice(0, 7)) for (let i = 0; i < 20; i++) attempt(meter);
    for (let i = 0; i < 10; i++) attempt(clients[7]);
    expect(() => attempt(clients[7])).toThrow(/429/);
    expect(clients[7].totals).toMatchObject({ reads: 21, writes: 10, denied: 1 });
    now += 60_000;
    for (let i = 0; i < 30; i++) attempt(clients[7]);
    expect(() => attempt(clients[7])).toThrow(/429/);
    expect(clients[7].totals).toMatchObject({ reads: 82, writes: 40, denied: 2 });
  });

  it('rejects unsupported real-data binding before the workbook is opened', async () => {
    await expect(Layout4.create({ ...binding, fileId: 'actual-workbook' }, { ...opening, recordedAt: at })).rejects.toThrow(/dummy/);
  });
});
