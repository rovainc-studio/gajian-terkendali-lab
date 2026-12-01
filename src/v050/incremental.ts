import { canonicalJson, check } from '../native-preview/alpha/archive';
import { checkLocal, checkPrefix } from '../native-preview/alpha/incremental/checkpoint';
import type { CheckpointStore, LocalState, Pending } from '../native-preview/alpha/incremental/checkpoint';
import { keys, parseCanonical, same } from '../native-preview/alpha/incremental/model';
import type { Checkpoint } from '../native-preview/alpha/incremental/model';
import type { Batch, Workbook } from '../native-preview/alpha/incremental/sheet';
import type { Binding } from '../native-preview/alpha/sheets/schema';
import { applyReviewChange, decodeReview, reviewBatch, reviewLayout, sealReview, verifyReview } from './incremental-format';
import type { ReviewChange, ReviewEntry, ReviewPolicy } from './incremental-format';

export type ReviewFault = 'before' | 'after';

export interface ReviewTarget {
  readonly binding: Binding;
  validate?: ReviewPolicy;
  read(binding: Binding): Workbook | Promise<Workbook>;
  apply(batch: Batch, binding: Binding, fault?: ReviewFault): void | Promise<void>;
}

export interface ReviewStore extends CheckpointStore {
  compareAndSet(expected: LocalState | undefined, next: LocalState, change?: ReviewChange): boolean | Promise<boolean>;
  readCandidate?(expected: LocalState): ReviewChange | undefined | Promise<ReviewChange | undefined>;
}

export class ReviewIncremental {
  private readonly binding: Binding;

  constructor(private readonly target: ReviewTarget, private readonly local: ReviewStore) {
    this.binding = { ...target.binding };
  }

  private async observe() { return decodeReview(this.binding, await this.target.read(this.binding), this.target.validate); }

  private async save(expected: LocalState | undefined, next: LocalState, change?: ReviewChange) {
    check(await this.local.compareAndSet(expected, next, change), 'Checkpoint berubah pada sesi lain. Buka ulang.');
  }

  async pair(witness: Checkpoint) {
    const accepted = structuredClone(witness);
    check(!(await this.local.read()), 'Perangkat sudah berpasangan.');
    const book = await this.observe();
    checkPrefix(this.binding, book.entries, accepted);
    await this.save(undefined, { accepted });
    return this.open();
  }

  async open(exact?: Pending) {
    const local = await this.local.read();
    const book = await this.observe();
    const observed = { ...this.binding, ...book.tip };
    if (exact) check(matches(book.entries[exact.version], exact), 'Readback tidak menemukan intent yang sama.');
    check(!exact || local, 'Checkpoint readback hilang.');
    if (!local) return { status: 'unpaired' as const, observed, workspace: book.workspace };
    checkLocal(this.binding, local);
    checkPrefix(this.binding, book.entries, local.accepted);
    const candidate = local.pending && book.entries[local.pending.version];
    if (local.pending && !matches(candidate, local.pending)) {
      check(!exact, 'Checkpoint readback berbeda atau belum terverifikasi.');
      const accepted = await verifyReview(this.binding, book.entries.slice(0, local.accepted.version + 1));
      return { status: candidate ? 'conflict-review' as const : 'unresolved-before-commit' as const, observed, workspace: accepted.workspace };
    }
    if (local.pending || !same(local.accepted, observed)) await this.save(local, { accepted: observed });
    return { status: 'verified' as const, observed, workspace: book.workspace };
  }

  async acceptConflict(reviewed: Checkpoint) {
    const proof = structuredClone(reviewed);
    const local = await this.local.read();
    check(local?.pending, 'Konflik pending belum tersedia.');
    const book = await this.observe();
    checkLocal(this.binding, local);
    checkPrefix(this.binding, book.entries, local.accepted);
    const conflicting = book.entries[local.pending.version];
    check(conflicting && !matches(conflicting, local.pending) && same(proof, { ...this.binding, ...book.tip }),
      'Head yang ditinjau berubah atau pending belum diketahui.');
    await this.save(local, { accepted: proof });
    return this.open();
  }

  async commit(change: ReviewChange, proof: Checkpoint, fault?: ReviewFault) {
    const requested = structuredClone(change);
    const expected = structuredClone(proof);
    check(keys(requested, ['id', 'actorId', 'recordedAt', 'reason', 'action']), 'Kandidat intent review tidak sah.');
    const local = await this.local.read();
    check(local && same(local.accepted, expected), 'Checkpoint belum tersedia atau usang.');
    const book = await this.observe();
    checkLocal(this.binding, local);
    checkPrefix(this.binding, book.entries, expected);
    const basis = book.tip.version === expected.version ? book :
      await verifyReview(this.binding, book.entries.slice(0, expected.version + 1));
    this.target.validate?.(basis.workspace, requested);
    const { receipt } = applyReviewChange(basis.workspace, requested);
    check(requested.recordedAt >= basis.entries.at(-1)!.intent.recordedAt &&
      !basis.entries.some(entry => entry.intent.id === requested.id), 'ID duplikat atau waktu mundur.');
    const entry = await sealReview(this.binding, basis.tip, { ...requested, kind: 'change', expectedVersion: expected.version, ...(receipt ? { receipt } : {}) });
    const pending = { id: entry.intent.id, version: entry.version, digest: entry.digest };
    check(!local.pending || same(local.pending, pending), 'Retry hanya menerima intent pending yang sama.');
    if (local.pending && matches(book.entries[pending.version], pending)) return this.open(pending);
    check(same(book.tip, basis.tip), 'Head berubah. Tinjau konflik sebelum menulis.');
    await this.save(local, { accepted: expected, pending }, requested);
    await this.target.apply(reviewBatch(entry), this.binding, fault);
    return this.open(pending);
  }

  async retry() {
    const state = await this.local.read();
    check(state?.pending, 'Belum ada simpan tertunda.');
    const candidate = await this.local.readCandidate?.(state);
    check(candidate, 'Kandidat tidak tersedia. Periksa kembali status file.');
    return this.commit(candidate, state.accepted);
  }

  async exportBackup() {
    const local = await this.local.read();
    check(local && !local.pending, 'Cadangan membutuhkan checkpoint terverifikasi tanpa pending.');
    const book = await this.observe();
    check(same(local.accepted, { ...this.binding, ...book.tip }) && same((await this.local.read()) ?? null, local),
      'Head atau checkpoint berubah. Buka ulang sebelum membuat cadangan.');
    return canonicalJson({ layout: reviewLayout, ...this.binding, entries: book.entries });
  }
}

function matches(entry: ReviewEntry | undefined, pending: Pending) {
  return entry?.digest === pending.digest && entry.intent.id === pending.id;
}

export async function verifyReviewBackup(binding: Binding, raw: string, witness: Checkpoint) {
  check(raw.length <= 2_000_000, 'Cadangan review terlalu besar.');
  const parsed = parseCanonical(raw) as { layout: number; fileId: string; datasetId: string; entries: readonly ReviewEntry[] };
  check(keys(parsed, ['layout', 'fileId', 'datasetId', 'entries']) && parsed.layout === reviewLayout &&
    parsed.fileId === binding.fileId && parsed.datasetId === binding.datasetId, 'Cadangan review berasal dari file atau layout lain.');
  const verified = await verifyReview(binding, parsed.entries);
  checkPrefix(binding, verified.entries, witness);
  check(verified.tip.version === witness.version, 'Cadangan harus cocok dengan head tepercaya.');
  return verified;
}
