import { describe, expect, it } from 'vitest';
import { advanceContinuity, reserve } from '../../engineering/journal-continuity/transition';
import type { Child, ContinuityStore, Handoff, VolumeSeal } from '../../engineering/journal-continuity/transition';
import { openContinuityRollback, openFixtureSuccessor, sealVolume, verifyContinuity } from '../../engineering/journal-continuity/archive';
import { Layout4, verifyArchive } from '../../engineering/layout4/client';
import type { State } from '../../engineering/layout4/finance';
import type { Archive } from '../../engineering/layout4/mock';
import { check, decode, encodeEqual } from '../../engineering/layout4/wire';
import { activeEntries, historyCsv } from '../../layout4-daily/history-export';
import { binding, clock, expense, opening, post } from './fixtures';

const predecessor: VolumeSeal = { journalId: 'journal', ownerId: 'owner', fileId: 'root', ordinal: 0, version: 1_024,
  proof: 'head-1024', checkpoint: 'checkpoint-1024' };

type Fault = 'reserve' | 'attempt' | 'create-before' | 'create-after' | 'seed-before' | 'seed-after' | 'activate';
type Scenario = {
  parent: VolumeSeal; fenced: boolean; pending: boolean; complete: boolean; children: Child[];
  handoff?: Handoff; createCalls: number; seedWrites: number; fault?: Fault;
};

function scenario(): Scenario {
  return { parent: predecessor, fenced: true, pending: false, complete: true, children: [], createCalls: 0, seedWrites: 0 };
}

function device(state: Scenario): ContinuityStore {
  const drop = (fault: Fault) => {
    if (state.fault !== fault) return;
    delete state.fault;
    throw Error('Koneksi terputus pada ' + fault);
  };
  return {
    async readParent() { return structuredClone({ seal: state.parent, fenced: state.fenced, pending: state.pending }); },
    async readHandoff() { return structuredClone(state.handoff); },
    async compareHandoff(parent, previous, next) {
      check(state.fenced && !state.pending && encodeEqual(parent, state.parent), 'Fence berubah.');
      const same = !state.handoff || !previous ? state.handoff === previous : encodeEqual(state.handoff, previous);
      if (!same) return false;
      state.handoff = structuredClone(next);
      drop(next.phase === 'reserved' ? 'reserve' : next.phase === 'attempted' ? 'attempt' : 'activate');
      return true;
    },
    async findChildren(marker) {
      return structuredClone({ complete: state.complete, files: state.children.filter(file => file.marker === marker) });
    },
    async createChild(reservation) {
      state.createCalls++;
      drop('create-before');
      state.children.push({ fileId: 'child', ownerId: reservation.parent.ownerId, privateToOwner: true,
        ordinal: reservation.parent.ordinal + 1, marker: reservation.marker });
      drop('create-after');
    },
    async confirmSeed(fileId, reservation) {
      drop('seed-before');
      const index = state.children.findIndex(file => file.fileId === fileId);
      const found = state.children[index];
      check(found && found.privateToOwner && found.ownerId === reservation.parent.ownerId && found.marker === reservation.marker,
        'Penerus tidak terotorisasi untuk seed.');
      if (found.seed) {
        check(encodeEqual(found.seed, reservation.parent), 'Seed konflik.');
      } else {
        state.seedWrites++;
        state.children[index] = { ...found, seed: structuredClone(reservation.parent) };
      }
      drop('seed-after');
    },
  };
}

describe('prototipe handoff jurnal', () => {
  it('memilih satu penerus dan satu seed di dua perangkat yang mulai bersamaan', async () => {
    const persistent = scenario();
    const one = device(persistent);
    const two = device(persistent);
    const results = await Promise.all([advanceContinuity(one, predecessor), advanceContinuity(two, predecessor)]);
    expect(results).toContainEqual({ status: 'active', fileId: 'child' });
    expect(await advanceContinuity(two, predecessor)).toEqual({ status: 'active', fileId: 'child' });
    expect(persistent).toMatchObject({ createCalls: 1, seedWrites: 1 });
    expect(persistent.children).toHaveLength(1);
  });

  it('reads the durable attempt when another device creates a child during discovery', async () => {
    const reservation = reserve(predecessor);
    const persistent = { ...scenario(), handoff: { ...reservation, phase: 'reserved' } as Handoff };
    const store = device(persistent);
    const find = store.findChildren;
    let competing = true;
    store.findChildren = async marker => {
      if (competing) {
        competing = false;
        persistent.handoff = { ...reservation, phase: 'attempted' };
        await store.createChild(reservation);
      }
      return find(marker);
    };
    expect(await advanceContinuity(store, predecessor)).toEqual({ status: 'active', fileId: 'child' });
    expect(persistent).toMatchObject({ createCalls: 1, seedWrites: 1 });
  });

  it.each(['reserve', 'create-after', 'seed-before', 'seed-after', 'activate'] as const)(
    'membuka kembali salinan state setelah koneksi putus pada %s', async fault => {
      const persistent = { ...scenario(), fault };
      await expect(advanceContinuity(device(persistent), predecessor)).rejects.toThrow('Koneksi terputus');
      const restored = structuredClone(persistent);
      expect(await advanceContinuity(device(restored), predecessor)).toEqual({ status: 'active', fileId: 'child' });
      expect(restored).toMatchObject({ createCalls: 1, seedWrites: 1 });
      expect(restored.children).toHaveLength(1);
    });

  it.each(['attempt', 'create-before'] as const)('menahan create setelah %s yang ambigu tanpa mengulang POST', async fault => {
    const persistent = { ...scenario(), fault };
    await expect(advanceContinuity(device(persistent), predecessor)).rejects.toThrow('Koneksi terputus');
    const restored = structuredClone(persistent);
    const calls = restored.createCalls;
    expect(await advanceContinuity(device(restored), predecessor)).toEqual({ status: 'waiting' });
    expect(restored.createCalls).toBe(calls);
    expect(restored.seedWrites).toBe(0);
  });

  it('menahan pencarian tak lengkap dan konflik dua penerus tanpa seed atau aktivasi', async () => {
    const persistent = { ...scenario(), fault: 'create-after' as const };
    const store = device(persistent);
    await expect(advanceContinuity(store, predecessor)).rejects.toThrow();
    persistent.complete = false;
    expect(await advanceContinuity(store, predecessor)).toEqual({ status: 'waiting' });
    persistent.complete = true;
    persistent.children.push({ ...persistent.children[0], fileId: 'child-other' });
    await expect(advanceContinuity(store, predecessor)).rejects.toThrow('Konflik penerus');
    expect(persistent.handoff?.phase).toBe('attempted');
    expect(persistent).toMatchObject({ createCalls: 1, seedWrites: 0 });
  });

  it('menolak pendahulu belum dipagari, pending, head berubah, dan penerus yang tidak privat', async () => {
    for (const patch of [{ fenced: false }, { pending: true }, { parent: { ...predecessor, proof: 'berubah' } }]) {
      const persistent = { ...scenario(), ...patch };
      await expect(advanceContinuity(device(persistent), predecessor)).rejects.toThrow('belum terverifikasi');
      expect(persistent.createCalls).toBe(0);
    }
    const persistent = { ...scenario(), fault: 'create-after' as const };
    await expect(advanceContinuity(device(persistent), predecessor)).rejects.toThrow();
    persistent.children[0] = { ...persistent.children[0], privateToOwner: false };
    await expect(advanceContinuity(device(persistent), predecessor)).rejects.toThrow('Identitas, izin atau seed');
    expect(persistent.seedWrites).toBe(0);
  });

  it('memeriksa ulang identitas penerus ketika pointer aktif dibuka dari perangkat baru', async () => {
    const persistent = scenario();
    await advanceContinuity(device(persistent), predecessor);
    persistent.children[0] = { ...persistent.children[0], fileId: 'file-lain' };
    await expect(advanceContinuity(device(persistent), predecessor)).rejects.toThrow('Penerus aktif berbeda');
    expect(persistent.createCalls).toBe(1);
  });
});

it('menyamakan saldo, utang, anggaran, histori dan arsip tiga volume dengan replay satu buku', async () => {
  const fixtureBinding = { ...binding, datasetId: 'dummy-pilot-continuity' };
  const client = await Layout4.create(fixtureBinding, opening, undefined, clock);
  const date = '2026-12-01';
  await client.commit(post(client, 'expense-before', expense('100', date)));
  await client.commit({ ...client.stamp('loan'), kind: 'debt-open', payload: { label: 'Cicilan uji', obligation: '400', dueOn: date } });
  await client.commit({ ...client.stamp('cycle'), kind: 'cycle', payload: { day: 1, estimate: '1000' } });
  await client.commit({ ...client.stamp('budget'), kind: 'budget', payload: { start: date, preset: '50/30/20',
    basis: { origin: 'salary', salary: '1000', extra: '0', total: '1000' }, shares: ['500', '300', '200'],
    includeExtra: false, overageAcknowledged: false } });

  const root = { raw: await client.exportArchive(), head: client.witness() };
  let prefix = decode<Archive>(root.raw);
  const seal = sealVolume(fixtureBinding.datasetId, fixtureBinding.fileId, 0, root.head, prefix.checkpoint);

  function section(parent: VolumeSeal, fileId: string, raw: string) {
    const next = decode<Archive>(raw);
    const result = {
      file: { fileId, marker: reserve(parent).marker, privateToOwner: true, ownerId: parent.ownerId,
        ordinal: parent.ordinal + 1, seed: parent },
      head: client.witness(), checkpoint: next.checkpoint, records: next.records.slice(prefix.records.length),
      guards: next.guards.slice(prefix.guards.length), manifests: next.manifests.slice(prefix.manifests.length),
    };
    prefix = next;
    return result;
  }

  await client.commit({ ...client.stamp('payment'), kind: 'debt-pay', payload: {
    debtId: 'loan', account: 'ops', date, observedDebit: '100',
  } });
  await client.commit({ ...client.stamp('correction'), kind: 'correct', payload: {
    target: await client.review('expense-before'), replacement: expense('50', date), reason: 'Koreksi lintas volume',
  } });
  const second = section(seal, 'second', await client.exportArchive());
  await client.commit({ ...client.stamp('allocation'), kind: 'debt-allocate', payload: {
    paymentId: 'payment', split: { principal: '80', interest: '15', admin: '5', penalty: '0' }, reason: 'Alokasi lintas volume',
  } });
  const oracle = await client.exportArchive();
  const third = section(sealVolume(seal.journalId, second.file.fileId, 1, second.head, second.checkpoint), 'third', oracle);
  const finalHead = client.witness();

  const active = [second, third].map(({ file }) => ({
    ...reserve(file.seed), phase: 'active' as const, fileId: file.fileId,
  }));
  const chained = verifyContinuity(fixtureBinding, root, [second, third], finalHead, active);
  const substituted = { ...third, file: { ...third.file, fileId: 'other-physical-workbook' } };
  expect(() => verifyContinuity(fixtureBinding, root, [second, substituted], finalHead, active)).toThrow('Pointer penerus');
  expect(() => verifyContinuity(fixtureBinding, root, [second, third], finalHead, active.slice().reverse())).toThrow('Pointer penerus');
  expect(chained.projection).toEqual(await client.open());
  expect(chained.projection).toMatchObject({ tracked: '979827', difference: '0' });
  expect(decode<State>(chained.checkpoint).pilot).toMatchObject({
    budgets: [{ shares: ['500', '300', '200'] }], debts: [{ id: 'loan', principalPaid: '80' }],
  });
  expect(chained.history.map(entry => entry.intent.id)).toEqual(['expense-before', 'loan', 'cycle', 'budget', 'payment', 'correction', 'allocation']);
  expect(chained.archive).toBe(oracle);
  const rollback = openContinuityRollback(fixtureBinding, root, [second, third],
    { head: finalHead, handoffs: active, tail: 'clear' });
  expect(rollback).toMatchObject({ access: 'read-only', archive: oracle });
  expect(() => openContinuityRollback(fixtureBinding, root, [second],
    { head: finalHead, handoffs: active, tail: 'clear' })).toThrow('Rantai');
  expect(() => openContinuityRollback(fixtureBinding, root, [second, third],
    { head: finalHead, handoffs: active, tail: 'unresolved' })).toThrow('belum terverifikasi');
  const finalState = decode<State>(chained.checkpoint);
  const entries = activeEntries(chained.history);
  expect(entries).toHaveLength(2);
  expect(entries.map(entry => entry.id)).toEqual(['transaction.correction', 'payment']);
  const csv = historyCsv(entries, finalState, chained.history);
  const directRecords = decode<Archive>(oracle).records.map(row => decode<(typeof chained.history)[number]>(row));
  expect(csv).toBe(historyCsv(activeEntries(directRecords), finalState, directRecords));
  const rows = csv.trimEnd().split('\r\n');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatch(/^\uFEFFTanggal,Jenis transaksi,Kategori,/);
  expect(rows.slice(1).join('\n')).toContain('"Cicilan · Cicilan uji","Kas operasional","",100,"",0,100');
  expect(rows.slice(1).join('\n')).toContain('"Kas operasional","",50,"",23,"",0,0,0,"Belanja sintetis"');
  expect(rows.slice(1).join('\n')).not.toContain('",100,"",23');
  expect(verifyArchive(fixtureBinding, root.raw, root.head).proof.head.version).toBe(4);
  expect(() => verifyContinuity(fixtureBinding, root, [third], finalHead, active)).toThrow('Rantai');
  expect(() => verifyContinuity(fixtureBinding, root, [second], finalHead, active.slice(0, 1))).toThrow('Head akhir');
  const altered = { ...third, records: [third.records[0].replace('Alokasi lintas volume', 'Catatan berbeda')] };
  expect(() => verifyContinuity(fixtureBinding, root, [second, altered], finalHead, active)).toThrow();
});
it('membuka dan menulis mutasi pertama di penerus fixture setelah handoff, dengan arsip induk tetap sama', async () => {
  const original = await Layout4.create(binding, opening, undefined, clock);
  await original.commit(post(original, 'original', expense('100')));
  const root = { raw: await original.exportArchive(), head: original.witness() };
  const parent = sealVolume(binding.datasetId, binding.fileId, 0, root.head, decode<Archive>(root.raw).checkpoint);
  const persistent = { ...scenario(), parent };
  const outcome = await advanceContinuity(device(persistent), parent);
  expect(outcome).toEqual({ status: 'active', fileId: 'child' });
  const active = persistent.handoff;
  if (active?.phase !== 'active') throw Error('Handoff belum aktif di fixture.');
  const successor = openFixtureSuccessor(binding, root, [], root.head, active, persistent.children[0], clock, []);
  const saved = await successor.client.commit(post(successor.client, 'in-child', expense('50')));
  const childDelta = await successor.exportVolume();

  expect(childDelta.records).toHaveLength(1);
  expect(saved.projection).toMatchObject({ tracked: '979804', difference: '0' });
  const actual = verifyContinuity(binding, root, [childDelta], saved.proof, [active]);
  expect(actual.history.map(entry => entry.intent.id)).toEqual(['original', 'in-child']);
  expect(await original.exportArchive()).toBe(root.raw);
  expect(original.witness()).toEqual(root.head);
  expect(() => openFixtureSuccessor(binding, root, [], root.head, { ...active, fileId: 'other' },
    persistent.children[0], clock, [])).toThrow('Pointer penerus');
});
