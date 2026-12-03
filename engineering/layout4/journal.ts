import { applyFinance, initialState, planFinance, projection } from './finance';
import type { Intent, RecordEntry, Review, Setup, State } from './finance';
import { EMPTY_INDEX, identityAddresses, identityAt, putIdentity } from './identity';
import { isPilotIntent } from './pilot-finance';
import { timelineAddresses, updateTimeline } from './timeline';
import { Cells, LIMIT, bind, bytes, check, checkProof, decode, describeSegment, digest, emptyManifest, encode,
  encodeEqual, guardFor, hash, hashEntry, orderedCells, proofFor } from './wire';
import type { Active, Binding, Cell, Guard, Manifest, Proof } from './wire';

export type ReadPlan = Readonly<{
  active: Active; guard: number; manifest: number; row?: number; cells: readonly string[];
}>;
export type View = Readonly<{
  access: string; proof: string; checkpoint: string; guard: string | null; manifest: string | null;
  active: readonly (string | null)[]; row: string | null; cells: readonly Cell[];
}>;
export type Batch = Readonly<{
  previous: string; proof: Proof; checkpoint: string; guard: Guard; record: string; closed: Manifest | null; cells: readonly Cell[];
}>;

export const accessFor = (binding: Binding) => encode({ binding, permissions: ['owner'] });

export function bootstrap(binding: Binding, setup: Setup) {
  bind(binding);
  const { state, deltas } = initialState(setup);
  const addresses = [...new Set([...identityAddresses(['genesis', setup.id]), ...timelineAddresses(deltas)])];
  const cells = new Cells(addresses.map(key => [key, null]));
  const roots = updateTimeline(cells, state.roots, deltas);
  const checkpoint = encode({ ...state, roots });
  check(bytes(checkpoint) <= LIMIT.checkpointBytes && projection({ ...state, roots }).difference === '0', 'Checkpoint awal melampaui batas.');
  const entry = digest({ layout: 4, binding, setup });
  let index = EMPTY_INDEX;
  for (const id of ['genesis', setup.id]) index = putIdentity(cells, index, { id, kind: 'operation', version: 0, entry });
  const proof = proofFor(binding, { version: 0, entry, index, historyBytes: 0, state: hash(checkpoint), manifest: emptyManifest(binding),
    active: describeSegment(0, 1, []) });
  return { proof, checkpoint, cells: orderedCells(cells.changes), access: accessFor(binding), guard: guardFor(proof) };
}

const baseRead = (proof: Proof) => ({
  active: proof.head.active, guard: proof.head.version, manifest: proof.head.active.segment - 1,
});

export function readPlan(proof: Proof, cached: State | undefined, intent?: Intent, reviewId?: string): ReadPlan {
  const base = baseRead(proof);
  if (intent) {
    check(cached, 'Snapshot untuk rencana baca tidak tersedia.');
    const finance = planFinance(cached, intent, proof.head.version);
    const ids = [intent.id, ...(finance.target ? [finance.target.event.id] : []),
      ...(finance.replacement && finance.replacement.id !== intent.id ? [finance.replacement.id] : [])];
    return { ...base, cells: [...new Set([...identityAddresses(ids), ...timelineAddresses(finance.archiveProbe ? [...finance.deltas, finance.archiveProbe] : finance.deltas)])],
      row: finance.target?.version };
  }
  return { ...base, cells: reviewId ? identityAddresses([reviewId]) : [] };
}

export function verifyView(binding: Binding, trusted: Proof, expected: ReadPlan, raw: string) {
  check(bytes(raw) <= LIMIT.routineBytes, 'Respons rutin Layout 4 terlalu besar.');
  const view = JSON.parse(raw) as View;
  check(view.access === accessFor(binding), 'Akses workbook atau pemilik berbeda.');
  check(view.proof === encode(trusted) && view.guard === encode(guardFor(trusted)), 'Head atau guard berbeda dari bukti tepercaya.');
  check(bytes(view.checkpoint) <= LIMIT.checkpointBytes && hash(view.checkpoint) === trusted.head.state, 'Snapshot berbeda dari bukti tepercaya.');
  const state = decode<State>(view.checkpoint);
  const manifest = expected.manifest < 0 ? null : decode<Manifest>(view.manifest ?? '');
  check(manifest ? digest(manifest) === trusted.head.manifest && manifest.closed.segment === expected.manifest &&
    manifest.closed.first + manifest.closed.count === trusted.head.active.first
    : view.manifest === null && trusted.head.manifest === emptyManifest(binding), 'Manifest segmen berbeda dari bukti tepercaya.');
  const active = view.active;
  check(active.length === trusted.head.active.count && active.every(row => typeof row === 'string') &&
    encodeEqual(describeSegment(expected.active.segment, expected.active.first, active as string[]), trusted.head.active),
  'Jurnal aktif hilang atau berubah.');
  check(view.cells.length === expected.cells.length && view.cells.every(([key, text], index) =>
    key === expected.cells[index] && (text === null || typeof text === 'string')), 'Peta sel bukti tidak sesuai permintaan.');
  return { view, state, active: active as string[], cells: new Cells(view.cells) };
}

export function sourceRecord(binding: Binding, row: string | null, version: number, expectedHash: string, id: string) {
  check(typeof row === 'string' && bytes(row) <= LIMIT.recordBytes && hashEntry(binding, row) === expectedHash,
    'Baris transaksi asal hilang atau berubah.');
  const entry = decode<RecordEntry>(row);
  check(entry.version === version && entry.transaction?.event.id === id, 'Posisi transaksi asal berbeda.');
  return entry.transaction;
}

export function lookupReview(proof: Proof, cells: Cells, id: string, source?: string): Review | number {
  const identity = identityAt(cells, proof.head.index, id);
  check(identity?.kind === 'transaction' && !identity.inactiveBy && identity.originalId, 'Transaksi tidak tersedia atau sudah diganti.');
  if (source === undefined) return identity.version;
  const original = sourceRecord(proof.binding, source, identity.version, identity.entry, id);
  return { version: identity.version, entry: identity.entry, originalId: identity.originalId, event: original.event };
}

export function prepare(proof: Proof, state: State, active: readonly string[], cells: Cells, row: string | null, intent: Intent): Batch {
  const { binding, head } = proof;
  const version = head.version + 1;
  check(version < LIMIT.versions, 'Batas guard Layout 4 tercapai.');
  const pilot = binding.datasetId.startsWith('dummy-pilot-');
  const productFixture = pilot && !binding.datasetId.startsWith('dummy-pilot-actual-');
  const received = intent.kind === 'post' ? intent.payload.received : intent.kind === 'correct' ? intent.payload.replacement.received : undefined;
  check(pilot || !isPilotIntent(intent) && received === undefined, 'Operasi hanya tersedia di pilot sintetis.');
  check(received !== '0' || productFixture, 'Tinjauan penerimaan Rp0 khusus fixture produk.');
  const plan = planFinance(state, intent, head.version);
  check(!identityAt(cells, head.index, intent.id), 'ID operasi sudah dipakai.');
  if (plan.replacement && plan.replacement.id !== intent.id) {
    check(!identityAt(cells, head.index, plan.replacement.id), 'ID fakta pengganti sudah dipakai.');
  }
  const target = plan.target && identityAt(cells, head.index, plan.target.event.id);
  if (plan.target) {
    check(target?.kind === 'transaction' && !target.inactiveBy && plan.target.originalId === target.originalId &&
      plan.target.version === target.version && plan.target.entry === target.entry, 'Tinjauan transaksi usang atau identitas berbeda.');
  }
  const old = target && sourceRecord(binding, row, target.version, target.entry, target.id);
  const result = applyFinance(state, intent, plan, cells, old, pilot, productFixture);
  const checkpoint = encode(result.state);
  check(bytes(checkpoint) <= LIMIT.checkpointBytes, 'Checkpoint kompak melebihi batas.');
  const body: RecordEntry = { version, previous: proof.digest, segment: head.active.segment, intent,
    transaction: result.transaction, audit: result.audit,
    ...(result.movement ? { movement: result.movement } : {}),
    ...(result.reclassified ? { reclassified: result.reclassified } : {}) };
  let record = encode(body);
  const rotate = head.active.count === LIMIT.operations || head.active.size + bytes(record) + 1 > LIMIT.segmentBytes;
  const segment = head.active.segment + Number(rotate);
  if (rotate) record = encode({ ...body, segment });
  check(bytes(record) <= LIMIT.recordBytes, 'Fakta mutasi terlalu besar.');
  const entry = hashEntry(binding, record);
  const nextActive = describeSegment(segment, rotate ? version : head.active.first, rotate ? [record] : [...active, record]);
  check(nextActive.size <= LIMIT.segmentBytes, 'Segmen melampaui batas byte.');
  const closed = rotate ? { previous: head.manifest, closed: head.active } : null;
  let index = head.index;
  if (target) index = putIdentity(cells, index, { ...target, inactiveBy: intent.id });
  if (result.transaction) {
    const id = result.transaction.event.id;
    index = putIdentity(cells, index, { id, version, entry, kind: 'transaction', originalId: target?.originalId ?? id });
  }
  if (result.transaction?.event.id !== intent.id) index = putIdentity(cells, index, { id: intent.id, version, entry, kind: 'operation' });
  // The guard's two digests are always 64 ASCII hex characters. Count their encoded
  // wire length before sealing the head. Keep room for setup, guard 0 and snapshot.
  const archiveItem = (wire: string) => bytes(JSON.stringify(wire)) + 1;
  const historyBytes = head.historyBytes + archiveItem(record) +
    archiveItem(encode({ version, entry, head: '0'.repeat(64) })) + (closed ? archiveItem(encode(closed)) : 0);
  check(historyBytes <= LIMIT.archiveBytes - LIMIT.archiveEnvelope, 'Batas cadangan tercapai. Penulisan dihentikan.');
  const next = proofFor(binding, { version, entry, active: nextActive, state: hash(checkpoint), index, historyBytes,
    manifest: closed ? digest(closed) : head.manifest });
  return { previous: proof.digest, proof: next, checkpoint, guard: guardFor(next), record, closed, cells: orderedCells(cells.changes) };
}

export function readbackPlan(batch: Batch): ReadPlan {
  return { ...baseRead(batch.proof), row: batch.proof.head.version, cells: batch.cells.map(([address]) => address) };
}

export function verifyReadback(binding: Binding, batch: Batch, raw: string) {
  const verified = verifyView(binding, batch.proof, readbackPlan(batch), raw);
  check(verified.view.row === batch.record && verified.active.at(-1) === batch.record &&
    verified.view.checkpoint === batch.checkpoint && encodeEqual(verified.view.cells, batch.cells) &&
    (!batch.closed || verified.view.manifest === encode(batch.closed)), 'Baca balik tidak mengonfirmasi batch atomik yang sama.');
  return verified.state;
}

export function expectedReadback(binding: Binding, batch: Batch, before: View) {
  const view: View = { access: accessFor(binding), proof: encode(batch.proof), checkpoint: batch.checkpoint, guard: encode(batch.guard),
    manifest: batch.closed ? encode(batch.closed) : before.manifest, active: batch.closed ? [batch.record] : [...before.active, batch.record],
    row: batch.record, cells: batch.cells };
  return JSON.stringify(view);
}

export function verifyTrusted(binding: Binding, proof: Proof) {
  bind(binding);
  checkProof(binding, proof);
}
