import { projection } from './finance';
import type { Intent, RecordEntry, Review, Setup, Stamp, State } from './finance';
import { bootstrap, expectedReadback, lookupReview, prepare, readPlan, readbackPlan,
  verifyReadback, verifyTrusted, verifyView } from './journal';
import type { Batch, View } from './journal';
import { MockWorkbook } from './mock';
import type { Archive, Fault, RequestMeter } from './mock';
import type { WorkbookGrid } from './sheets-grid';
import type { ReadPlan } from './journal';
import { LIMIT, bytes, check, decode, encode, encodeEqual, keys, validId } from './wire';
import type { Binding, Proof } from './wire';
import { verifyHistorySegment } from './history';
import { checkDebtRemoval } from './pilot-finance';
import type { HistorySegment } from './history';
import type { Active } from './wire';

export type AdoptedHistory = Readonly<{ proofDigest: string; records: RecordEntry[] }>;

export type LocalState = Readonly<{ proof: Proof; checkpoint: string; pending?: string }>;

export interface CheckpointDevice {
  read(): { revision: number; state?: LocalState };
  refresh?(): Promise<void>;
  isCurrent(revision: number): boolean | Promise<boolean>;
  compareAndSet(revision: number, next: LocalState): number | Promise<number>;
  adoptOwnedHead?(revision: number, next: LocalState): Promise<number>;
}

export interface WorkbookTransport {
  readonly binding: Binding;
  read(plan: ReadPlan): string | Promise<string>;
  preflight?(plan: ReadPlan, raw: string): void | Promise<void>;
  restorePending?(plan: ReadPlan, raw: string): void | Promise<void>;
  atomic(raw: string, fault?: Fault): void | Promise<void>;
  exportRaw(ownership?: 'verify-again-after-read'): string | Promise<string>;
  recheckOwner?(): Promise<void>;
  readHistorySegment?(trusted: Proof, range: Active): Promise<HistorySegment>;
}

export class MemoryDevice {
  private revision = 0;
  private data?: LocalState;

  read() { return { revision: this.revision, state: structuredClone(this.data) }; }
  isCurrent(revision: number) { return revision === this.revision; }
  compareAndSet(revision: number, next: LocalState) {
    check(this.isCurrent(revision), 'Checkpoint berubah pada tab lain.');
    this.data = structuredClone(next);
    this.revision++;
    return this.revision;
  }
}

export type CommitStage = 'refresh' | 'initial-read' | 'prepare' | 'pending' | 'atomic' | 'readback' | 'accept';

export class Layout4<W extends WorkbookTransport = MockWorkbook, D extends CheckpointDevice = MemoryDevice> {
  constructor(readonly workbook: W, readonly device: D, private readonly clock = () => new Date()) {}

  static async create(binding: Binding, setup: Setup, meter?: RequestMeter, clock = () => new Date(), grid?: WorkbookGrid) {
    check(setup.recordedAt <= clock().toISOString(), 'Waktu saldo awal melebihi jam perangkat.');
    const { proof } = bootstrap(binding, setup);
    const client = new Layout4(new MockWorkbook(binding, setup, meter, grid), new MemoryDevice(), clock);
    await client.pair(proof);
    return client;
  }

  async pair(independentlyTrusted: Proof) {
    const proof = structuredClone(independentlyTrusted);
    verifyTrusted(this.workbook.binding, proof);
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.device.read();
    check(!state, 'Perangkat ini sudah memiliki bukti.');
    const plan = readPlan(proof, undefined);
    const raw = await this.workbook.read(plan);
    const { view, state: snapshot } = verifyView(this.workbook.binding, proof, plan, raw);
    await this.device.compareAndSet(revision, { proof, checkpoint: view.checkpoint });
    return projection(snapshot);
  }

  private local() {
    const local = this.device.read();
    check(local.state, 'Bukti perangkat independen diperlukan.');
    return { ...local, state: local.state };
  }

  // Last accepted witness on this instance. Use currentWitness() for operations across tabs.
  witness() {
    const { state } = this.local();
    check(!state.pending, 'Selesaikan pending sebelum mengekspor bukti.');
    return state.proof;
  }

  async currentWitness() {
    await this.open();
    return this.witness();
  }

  stamp(id: string, actorId = 'aktor-sintetis'): Stamp {
    return { id, actorId, recordedAt: this.clock().toISOString(), expectedVersion: this.local().state.proof.head.version };
  }

  async open() {
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.local();
    check(!state.pending, 'Selesaikan pending dengan memeriksa batch persis.');
    const plan = readPlan(state.proof, undefined);
    const raw = await this.workbook.read(plan);
    const snapshot = verifyView(this.workbook.binding, state.proof, plan, raw).state;
    await this.requireCurrentRevision(revision);
    return projection(snapshot);
  }

  private async inspectWorkbook(ancestor?: Proof) {
    const archive = readArchive(await this.workbook.exportRaw('verify-again-after-read'));
    const candidate = decode<Proof>(archive.proof);
    const replay = replayArchive(this.workbook.binding, archive, candidate, undefined, ancestor);
    const plan = readPlan(replay.proof, undefined);
    verifyView(this.workbook.binding, replay.proof, plan, await this.workbook.read(plan));
    await this.workbook.recheckOwner?.();
    return { ...replay, records: archive.records };
  }

  async inspectSuccessorFromTrustedCheckpoint() {
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.local();
    check(!state.pending, 'Selesaikan pending sebelum memperbarui checkpoint.');
    const { proof, projection: report } = await this.inspectWorkbook(state.proof);
    await this.requireCurrentRevision(revision);
    return { candidate: proof, projection: report };
  }

  async adoptOwnedWorkbook(onReplay?: (history: AdoptedHistory) => void) {
    const adopt = this.device.adoptOwnedHead;
    check(adopt && this.workbook.recheckOwner, 'Adopsi workbook hanya tersedia di Hosted Connected.');
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.device.read();
    if (state) {
      const plan = readPlan(state.proof, undefined);
      const raw = await this.workbook.read(plan);
      if ((JSON.parse(raw) as View).proof === encode(state.proof)) {
        const verified = verifyView(this.workbook.binding, state.proof, plan, raw);
        await this.workbook.recheckOwner();
        await this.requireCurrentRevision(revision);
        if (onReplay && !state.pending && plan.active.segment === 0) {
          const { entries } = verifyHistorySegment(state.proof, plan.active, state.proof.head.manifest,
            { records: verified.active, manifest: verified.view.manifest });
          onReplay({ proofDigest: state.proof.digest, records: entries });
        }
        return state.pending ? 'pending' : 'current';
      }
    }
    const { proof, checkpoint, records } = await this.inspectWorkbook(state?.proof);
    if (proof.digest === state?.proof.digest) {
      await this.requireCurrentRevision(revision);
      return state.pending ? 'pending' : 'current';
    }
    const pending = state?.pending && decode<Batch>(state.pending);
    await adopt.call(this.device, revision, { proof, checkpoint });
    onReplay?.({ proofDigest: proof.digest, records: records.map(row => decode<RecordEntry>(row)) });
    if (!pending) return 'current';
    return records[pending.proof.head.version - 1] === pending.record ? 'confirmed' : 'conflict';
  }

  async review(id: string): Promise<Review> {
    if (this.device.refresh) await this.device.refresh();
    check(validId(id), 'ID transaksi tidak sah.');
    const { revision, state } = this.local();
    check(!state.pending, 'Selesaikan pending sebelum meninjau transaksi.');
    const { proof } = state;
    const plan = readPlan(proof, undefined, undefined, id);
    const first = verifyView(this.workbook.binding, proof, plan, await this.workbook.read(plan));
    await this.requireCurrentRevision(revision);
    const sequence = lookupReview(proof, first.cells, id);
    check(typeof sequence === 'number', 'Lokasi transaksi tidak sah.');
    const second = { ...plan, row: sequence, cells: [] };
    const view = verifyView(this.workbook.binding, proof, second, await this.workbook.read(second));
    await this.requireCurrentRevision(revision);
    check(view.view.row !== null, 'Transaksi asal hilang.');
    const result = lookupReview(proof, first.cells, id, view.view.row);
    check(typeof result !== 'number', 'Bukti transaksi tidak lengkap.');
    return result;
  }

  private async verifyDebtRemoval(debtId: string, proof: Proof, revision: number) {
    const records: RecordEntry[] = [];
    if (this.workbook.readHistorySegment) {
      for await (const page of this.verifiedHistory(proof, revision)) records.push(...page.records);
    } else {
      const raw = await this.workbook.exportRaw();
      verifyArchive(this.workbook.binding, raw, proof);
      records.push(...readArchive(raw).records.map(row => decode<RecordEntry>(row)));
    }
    await this.requireCurrentRevision(revision);
    checkDebtRemoval(debtId, records);
    return true;
  }

  async commit(intent: Intent, fault?: Fault, observe?: (stage: CommitStage) => void) {
    function stage(value: CommitStage) {
      try { observe?.(value); } catch { /* A failed observer must not interrupt settlement. */ }
    }
    stage('refresh');
    if (this.device.refresh) await this.device.refresh();
    const candidate = decode<Intent>(encode(intent));
    const { revision, state } = this.local();
    check(!state.pending, 'Hanya kandidat pending yang dapat diulang.');
    check(candidate.recordedAt <= this.clock().toISOString(), 'Waktu operasi melebihi jam perangkat.');
    const request = readPlan(state.proof, decode<State>(state.checkpoint), candidate);
    stage('initial-read');
    const raw = await this.workbook.read(request);
    stage('prepare');
    const verified = verifyView(this.workbook.binding, state.proof, request, raw);
    const removalChecked = candidate.kind === 'debt-remove' && await this.verifyDebtRemoval(candidate.payload.debtId, state.proof, revision);
    const batch = prepare(state.proof, verified.state, verified.active, verified.cells, verified.view.row, candidate, removalChecked);
    const payload = encode(batch);
    check(bytes(payload) <= LIMIT.batchBytes && bytes(raw) + bytes(expectedReadback(this.workbook.binding, batch, verified.view)) <= LIMIT.routineBytes,
      'Anggaran byte simpan rutin terlampaui. Perubahan belum dikirim.');
    const physicalPreflight = this.workbook.preflight?.(request, payload);
    if (physicalPreflight) await physicalPreflight;
    stage('pending');
    const pending = await this.device.compareAndSet(revision, { ...state, pending: payload });
    stage('atomic');
    await this.workbook.atomic(payload, fault);
    stage('readback');
    return this.confirm(pending, batch, stage);
  }

  private async confirm(revision: number, batch: Batch, stage?: (value: CommitStage) => void) {
    const result = verifyReadback(this.workbook.binding, batch, await this.workbook.read(readbackPlan(batch)));
    stage?.('accept');
    return this.accept(revision, batch, result);
  }

  private async accept(revision: number, batch: Batch, state: State) {
    await this.device.compareAndSet(revision, { proof: batch.proof, checkpoint: batch.checkpoint });
    return { proof: batch.proof, projection: projection(state), record: decode<RecordEntry>(batch.record) };
  }

  private async requireCurrentRevision(revision: number) {
    check(await this.device.isCurrent(revision), 'Checkpoint berubah selama pembacaan. Ulangi dari head terverifikasi.');
  }

  async retry(fault?: Fault, allowResend = true) {
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.local();
    check(state.pending, 'Tidak ada batch pending.');
    const batch = decode<Batch>(state.pending);
    const next = await this.workbook.read(readbackPlan(batch));
    if ((JSON.parse(next) as View).proof === encode(batch.proof)) {
      return this.accept(revision, batch, verifyReadback(this.workbook.binding, batch, next));
    }
    check(allowResend, 'Baca balik tidak mengonfirmasi batch pilot. Hentikan run tanpa kirim ulang.');
    const { intent } = decode<RecordEntry>(batch.record);
    const plan = readPlan(state.proof, decode<State>(state.checkpoint), intent);
    const view = verifyView(this.workbook.binding, state.proof, plan, await this.workbook.read(plan));
    const removalChecked = intent.kind === 'debt-remove' && await this.verifyDebtRemoval(intent.payload.debtId, state.proof, revision);
    const computed = prepare(state.proof, view.state, view.active, view.cells, view.view.row, intent, removalChecked);
    check(encode(computed) === state.pending, 'Kandidat pending berbeda dari batch semula.');
    const staged = this.workbook.restorePending?.(plan, state.pending);
    if (staged) await staged;
    await this.requireCurrentRevision(revision);
    await this.workbook.atomic(state.pending, fault);
    return this.confirm(revision, batch);
  }

  async exportArchive() {
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.local();
    check(!state.pending, 'Cadangan membutuhkan head terverifikasi tanpa pending.');
    const raw = await this.workbook.exportRaw();
    verifyArchive(this.workbook.binding, raw, state.proof);
    await this.requireCurrentRevision(revision);
    return raw;
  }

  async *historySegments() {
    if (this.device.refresh) await this.device.refresh();
    const { revision, state } = this.local();
    check(!state.pending, 'Selesaikan pending sebelum membaca histori.');
    yield* this.verifiedHistory(state.proof, revision);
  }

  private async *verifiedHistory(proof: Proof, revision: number) {
    let range = proof.head.active;
    let manifest = proof.head.manifest;
    check(this.workbook.readHistorySegment, 'Transport histori bersegmen tidak tersedia.');
    while (range.count) {
      await this.requireCurrentRevision(revision);
      const raw = await this.workbook.readHistorySegment(proof, range);
      const verified = verifyHistorySegment(proof, range, manifest, raw);
      await this.requireCurrentRevision(revision);
      yield { proofDigest: proof.digest, records: verified.entries, hasOlder: verified.previous !== null };
      if (!verified.previous) return;
      range = verified.previous.closed;
      manifest = verified.previous.previous;
    }
  }
}

export function verifyArchive(binding: Binding, raw: string, independentlyTrusted: Proof, grid?: WorkbookGrid) {
  return replayArchive(binding, readArchive(raw), structuredClone(independentlyTrusted), grid);
}

type ArchiveCheckpoint = Readonly<{ proof: Proof; checkpoint: string }>;

export function verifyArchiveCheckpoints(binding: Binding, raw: string, target: Proof,
  checkpoints: readonly ArchiveCheckpoint[]) {
  return replayArchive(binding, readArchive(raw), structuredClone(target), undefined, undefined, structuredClone(checkpoints));
}

export function readArchive(raw: string): Archive {
  check(bytes(raw) <= LIMIT.archiveBytes, 'Cadangan Layout 4 terlalu besar.');
  const archive = decode<Archive>(raw);
  check(keys(archive, ['layout', 'binding', 'setup', 'proof', 'checkpoint', 'records', 'guards', 'manifests']) && archive.layout === 4,
    'Format cadangan Layout 4 tidak sah.');
  return archive;
}

function replayArchive(binding: Binding, archive: Archive, target: Proof, grid?: WorkbookGrid, ancestor?: Proof, checkpoints: readonly ArchiveCheckpoint[] = []) {
  verifyTrusted(binding, target);
  if (ancestor) {
    verifyTrusted(binding, ancestor);
    check(target.head.version >= ancestor.head.version, 'Head Sheets lebih lama daripada checkpoint tepercaya.');
  }
  check(encodeEqual(archive.binding, binding) && archive.proof === encode(target) &&
    Array.isArray(archive.records) && Array.isArray(archive.guards) && Array.isArray(archive.manifests) &&
    archive.records.length === target.head.version && archive.guards.length === target.head.version + 1 &&
    archive.manifests.length === target.head.active.segment, 'Arsip tidak sesuai head dari sumber tepercaya.');
  const initial = bootstrap(binding, archive.setup);
  let { proof, checkpoint } = initial;
  function verifyAncestor() {
    if (ancestor?.head.version === proof.head.version) {
      check(encodeEqual(proof, ancestor), 'Riwayat Sheets berbeda dari checkpoint tepercaya.');
    }
  }
  let nextCheckpoint = 0;
  function verifyVolumeCheckpoints() {
    while (checkpoints[nextCheckpoint]?.proof.head.version === proof.head.version) {
      const boundary = checkpoints[nextCheckpoint++];
      check(encodeEqual(proof, boundary.proof) && checkpoint === boundary.checkpoint,
        'Checkpoint peralihan volume berbeda dari replay.');
    }
  }
  verifyAncestor();
  verifyVolumeCheckpoints();
  check(archive.guards[0] === encode(initial.guard), 'Guard pembukaan arsip berubah.');
  const workbook = new MockWorkbook(binding, archive.setup, undefined, grid);
  for (const [index, record] of archive.records.entries()) {
    check(typeof record === 'string' && bytes(record) <= LIMIT.recordBytes, 'Baris arsip hilang atau terlalu besar.');
    const { intent } = decode<RecordEntry>(record);
    const plan = readPlan(proof, decode<State>(checkpoint), intent);
    const view = verifyView(binding, proof, plan, workbook.read(plan, false));
    const removalChecked = intent.kind === 'debt-remove';
    if (intent.kind === 'debt-remove') {
      checkDebtRemoval(intent.payload.debtId, archive.records.slice(0, index).map(row => decode<RecordEntry>(row)));
    }
    const batch = prepare(proof, view.state, view.active, view.cells, view.view.row, intent, removalChecked);
    check(batch.record === record && archive.guards[index + 1] === encode(batch.guard) &&
      (!batch.closed || archive.manifests[batch.closed.closed.segment] === encode(batch.closed)),
    'Arsip tidak cocok dengan replay transaksi, receipt, guard atau manifest.');
    workbook.atomic(encode(batch), undefined, false);
    ({ proof, checkpoint } = batch);
    verifyAncestor();
    verifyVolumeCheckpoints();
  }
  check(nextCheckpoint === checkpoints.length, 'Checkpoint volume tidak berurutan atau belum terbaca.');
  check(encodeEqual(proof, target) && archive.checkpoint === checkpoint, 'Replay arsip berbeda dari head tepercaya.');
  return { workbook, proof, checkpoint, projection: projection(decode<State>(checkpoint)) };
}

export function restoreLayout4(binding: Binding, archive: string, proof: Proof, clock?: () => Date, grid?: WorkbookGrid) {
  const verified = verifyArchive(binding, archive, proof, grid);
  const device = new MemoryDevice();
  device.compareAndSet(0, { proof: verified.proof, checkpoint: verified.checkpoint });
  return new Layout4(verified.workbook, device, clock);
}
