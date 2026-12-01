import { canonicalJson, check } from '../archive';
import type { Binding } from '../sheets/schema';
import { checkBinding } from '../sheets/schema';
import { checkLocal, checkPrefix } from './checkpoint';
import type { CheckpointStore, LocalState, Pending } from './checkpoint';
import type { Fault } from './dummy';
import type { Batch, Workbook } from './sheet';
import { LAYOUT, MAX_ARCHIVE_BYTES, bytes, same, seal } from './model';
import type { Checkpoint, Intent, Tip } from './model';
import { decodeBook, makeBatch, MAX_FACT_ROWS } from './sheet';
import { replay } from './replay';

type Status = 'unverified-first-open' | 'verified' | 'unresolved-before-commit' | 'conflict-review';
type Observed = Awaited<ReturnType<typeof decodeBook>>;

export interface IncrementalTarget {
  read(binding: Binding): Workbook | Promise<Workbook>;
  apply(batch: Batch, fault?: Fault): void | Promise<void>;
}

/** Verifies owner-only layout 2 over a bound workbook and an independent device-local checkpoint. */
export class IncrementalAlpha {
  private readonly binding: Binding;

  constructor(binding: Binding, private readonly target: IncrementalTarget, private readonly local: CheckpointStore) {
    checkBinding(binding);
    this.binding = { ...binding };
  }

  private async observe() {
    return decodeBook(this.binding, await this.target.read(this.binding));
  }

  private proof(tip: Tip): Checkpoint {
    return { ...this.binding, ...tip };
  }

  private async save(previous: LocalState | undefined, next: LocalState) {
    check(await this.local.compareAndSet(previous, next), 'Checkpoint berubah pada sesi lain. Buka kembali.');
  }

  private assess(observed: Observed, state: LocalState): Status {
    checkLocal(this.binding, state);
    checkPrefix(this.binding, observed.entries, state.accepted);
    if (!state.pending) return 'verified';
    const found = observed.entries[state.pending.version];
    if (!found) return 'unresolved-before-commit';
    return found.digest === state.pending.digest && found.intent.id === state.pending.id ? 'verified' : 'conflict-review';
  }

  async open() {
    return this.readback();
  }

  private async readback(expected?: Pending) {
    const state = await this.local.read();
    const observed = await this.observe();
    if (expected) {
      const committed = observed.entries[expected.version];
      check(committed?.digest === expected.digest && committed.intent.id === expected.id,
        'Readback tidak menemukan kandidat yang sama.');
    }
    const status = state ? this.assess(observed, state) : 'unverified-first-open';
    const checkpoint = this.proof(observed.tip);
    if (state && status === 'verified' && (state.pending || !same(state.accepted, checkpoint))) {
      await this.save(state, { accepted: checkpoint });
    }
    return { status, checkpoint: status === 'verified' ? checkpoint : undefined, observed: observed.tip,
      snapshot: observed.snapshot, projection: observed.projection };
  }

  /** A caller must supply proof obtained independently from this workbook read, e.g. a verified device transfer. */
  async pair(transferred: Checkpoint) {
    const proof = structuredClone(transferred);
    check(!(await this.local.read()), 'Perangkat sudah dipasangkan. Gunakan pemulihan.');
    const book = await this.observe();
    checkPrefix(this.binding, book.entries, proof);
    const accepted = this.proof(book.tip);
    await this.save(undefined, { accepted });
    return accepted;
  }

  /** Only an explicit review can accept a competing operation. An unresolved timeout cannot be cleared this way. */
  async acceptConflict(reviewed: Checkpoint) {
    const proof = structuredClone(reviewed);
    const state = await this.local.read();
    check(state?.pending, 'Tidak ada konflik pending.');
    const book = await this.observe();
    check(this.assess(book, state) === 'conflict-review' && same(proof, this.proof(book.tip)),
      'Konflik atau kepala yang telah ditinjau berubah.');
    await this.save(state, { accepted: proof });
    return proof;
  }

  async prepare(intent: Intent, expected: Checkpoint) {
    const candidate = structuredClone(intent);
    const proof = structuredClone(expected);
    const state = await this.local.read();
    check(state, 'Perangkat belum memiliki checkpoint terverifikasi.');
    checkLocal(this.binding, state);
    check(same(state.accepted, proof), 'Kepala lokal usang. Buka kembali.');
    const book = await this.observe();
    const status = this.assess(book, state);
    check(status !== 'conflict-review' && same(proof, this.proof(book.tip)),
      'Head sudah berubah. Baca ulang dan tinjau sebelum mutasi.');
    const entry = await seal(this.binding.datasetId, book.tip, candidate);
    const pending: Pending = { id: entry.intent.id, version: entry.version, digest: entry.digest };
    check(!state.pending || same(state.pending, pending), 'Retry hanya menerima ID, versi dan digest pending yang sama.');
    check(book.size + 1 + bytes(canonicalJson(entry)) <= MAX_ARCHIVE_BYTES, 'Arsip incremental melampaui batas.');
    replay([...book.entries, entry]);
    const batch = makeBatch(entry);
    check(book.factRows + batch.requests[1].appendCells.rows.length <= MAX_FACT_ROWS, 'Batas baris fakta terlampaui.');
    return { batch, pending, state };
  }

  async commit(intent: Intent, expected: Checkpoint, fault?: Fault) {
    const plan = await this.prepare(intent, expected);
    await this.save(plan.state, { accepted: plan.state.accepted, pending: plan.pending });
    await this.target.apply(plan.batch, fault);
    const opened = await this.readback(plan.pending);
    check(opened.status === 'verified' && opened.checkpoint!.version >= plan.pending.version &&
      (await this.local.read())?.pending === undefined, 'Commit belum terverifikasi.');
    return opened;
  }

  async exportBackup() {
    const state = await this.local.read();
    check(state && !state.pending, 'Cadangan membutuhkan checkpoint diterima tanpa konflik pending.');
    const book = await this.observe();
    check(this.assess(book, state) === 'verified' && same(state.accepted, this.proof(book.tip)),
      'Buka ulang sebelum mengekspor cadangan dari versi terbaru.');
    const raw = canonicalJson({ layout: LAYOUT, ...this.binding, entries: book.entries });
    const current = await this.local.read();
    check(bytes(raw) <= MAX_ARCHIVE_BYTES && current && same(current, state), 'Ukuran cadangan atau checkpoint berubah.');
    return raw;
  }
}
