import { canonicalJson, check } from '../native-preview/alpha/archive';
import { checkLocal, checkPrefix } from '../native-preview/alpha/incremental/checkpoint';
import type { CheckpointStore, LocalState, Pending } from '../native-preview/alpha/incremental/checkpoint';
import { keys, parseCanonical, same, validDigest, validId } from '../native-preview/alpha/incremental/model';
import type { Checkpoint } from '../native-preview/alpha/incremental/model';
import { compactGuard, decodeBook, FACT_HEADER, OP_HEADER, row, tabs } from '../native-preview/alpha/incremental/sheet';
import type { Batch, Workbook } from '../native-preview/alpha/incremental/sheet';
import { readSheetText } from '../native-preview/alpha/sheet-literals';
import { checkOwner, DUMMY_MARKER } from '../native-preview/alpha/sheets/schema';
import type { Binding } from '../native-preview/alpha/sheets/schema';
import { applyReviewChange, decodeReview, reviewBatch, reviewIdentity, reviewLayout, reviewMarker, sealReview, tipOf, verifyReview } from './incremental-format';
import type { ReviewChange, ReviewEntry, ReviewIntent, ReviewRoot } from './incremental-format';
import { mockVersionLimit } from './notebook';

type Fault = 'before' | 'after';

export class ReviewWorkbook {
  private book: Workbook;
  private access;
  readonly binding: Binding;

  constructor(binding: Binding, entries: readonly ReviewEntry[]) {
    this.binding = { ...binding };
    this.access = { id: binding.fileId, mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, trashed: false,
      appProperties: { gt2Native: reviewMarker, gt2Dataset: binding.datasetId }, capabilities: { canEdit: true } };
    const tip = tipOf(entries[0]);
    this.book = { spreadsheetId: binding.fileId, sheetIds: tabs, identity: reviewIdentity(binding, tip),
      operations: [row(OP_HEADER)], facts: [row(FACT_HEADER)], metadata: [] };
    for (const entry of entries) this.apply(reviewBatch(entry), binding);
  }

  private checkAccess(binding: Binding) {
    check(same(binding, this.binding) && this.access.appProperties.gt2Native === reviewMarker, 'File atau marker dummy review tidak terikat.');
    checkOwner(binding, { ...this.access, appProperties: { ...this.access.appProperties, gt2Native: DUMMY_MARKER } });
  }

  read(binding: Binding) {
    this.checkAccess(binding);
    return structuredClone(this.book);
  }

  apply(batch: Batch, binding: Binding, fault?: Fault) {
    this.checkAccess(binding);
    if (fault === 'before') throw new Error('Simulasi timeout sebelum commit.');
    const book = this.book;
    const version = book.metadata.length;
    const [operation, facts, head, create] = structuredClone(batch.requests);
    const guard = create.createDeveloperMetadata.developerMetadata;
    check(version < mockVersionLimit && same(guard, compactGuard(version)) &&
      !book.metadata.some(item => same(item, guard)), 'Guard duplikat atau usang. Seluruh batch ditolak.');
    check(same(readSheetText(book.identity[1].values[1]), reviewMarker) &&
      batch.requests.length === 4 && operation.appendCells.sheetId === tabs.NativeOperations &&
      facts.appendCells.sheetId === tabs.NativeFacts && operation.appendCells.rows.length === 1 && facts.appendCells.rows.length === 1 &&
      same(head.updateCells.start, { sheetId: tabs.NativeIdentity, rowIndex: 6, columnIndex: 1 }) &&
      head.updateCells.rows.length === 2 && [operation.appendCells, facts.appendCells, head.updateCells]
        .every(request => request.fields === 'userEnteredValue'), 'Subrequest review tidak sah.');
    const [seq, id, previous, digest, count] = operation.appendCells.rows[0].values.map(readSheetText);
    const [factVersion, ordinal, raw] = facts.appendCells.rows[0].values.map(readSheetText);
    const intent = parseCanonical(raw) as ReviewIntent;
    check(validId(id) && intent?.id === id && validDigest(digest) && seq === String(version) && factVersion === seq && count === '1' && ordinal === '0' &&
      previous === (version === 0 ? '-' : readSheetText(book.identity[7].values[1])) &&
      same(head.updateCells.rows, [row([seq]), row([digest])]), 'Head batch berbeda dari fakta.');
    // Assign only after validation, as one in-memory Sheets transaction.
    this.book = { ...book, identity: [...book.identity.slice(0, 6), row(['headVersion', seq]), row(['headDigest', digest])],
      operations: [...book.operations, ...operation.appendCells.rows], facts: [...book.facts, ...facts.appendCells.rows],
      metadata: [...book.metadata, guard] };
    if (fault === 'after') throw new Error('Simulasi timeout sesudah commit.');
  }

  simulateEdit(change: (book: Workbook) => Workbook) { this.book = change(structuredClone(this.book)); }
  simulateOwnership(ownedByMe: boolean) { this.access = { ...this.access, ownedByMe }; }
}

export async function newReviewWorkbook(binding: Binding, root: readonly [ReviewRoot, ReviewRoot]) {
  const genesis = await sealReview(binding, null, root[0]);
  const baseline = await sealReview(binding, genesis, root[1]);
  await verifyReview(binding, [genesis, baseline]);
  return { target: new ReviewWorkbook(binding, [genesis, baseline]), witness: { ...binding, ...tipOf(baseline) } };
}

export async function inspectLayout2ReadOnly(binding: Binding, book: Workbook, witness?: Checkpoint) {
  const { snapshot, tip, entries } = await decodeBook(binding, book);
  if (witness) checkPrefix(binding, entries, witness);
  return { status: witness ? 'verified-layout-2-read-only' : 'unpaired-layout-2-read-only', snapshot, tip } as const;
}

export class ReviewIncremental {
  private readonly binding: Binding;

  // The target is the local mock, with no network transport factory or feature flag for writes.
  constructor(private readonly target: ReviewWorkbook, private readonly local: CheckpointStore) {
    this.binding = { ...target.binding };
  }

  private observe() { return decodeReview(this.binding, this.target.read(this.binding)); }

  private async save(expected: LocalState | undefined, next: LocalState) {
    check(await this.local.compareAndSet(expected, next), 'Checkpoint berubah pada sesi lain. Buka ulang.');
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
      return { status: candidate ? 'conflict-review' as const : 'unresolved-before-commit' as const, observed, workspace: book.workspace };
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

  async commit(change: ReviewChange, proof: Checkpoint, fault?: Fault) {
    const requested = structuredClone(change);
    const expected = structuredClone(proof);
    check(keys(requested, ['id', 'actorId', 'recordedAt', 'reason', 'action']), 'Kandidat intent review tidak sah.');
    const local = await this.local.read();
    check(local && same(local.accepted, expected), 'Checkpoint belum tersedia atau usang.');
    const book = await this.observe();
    checkLocal(this.binding, local);
    checkPrefix(this.binding, book.entries, expected);
    const basis = await verifyReview(this.binding, book.entries.slice(0, expected.version + 1));
    const { receipt } = applyReviewChange(basis.workspace, requested);
    check(requested.recordedAt >= basis.entries.at(-1)!.intent.recordedAt &&
      !basis.entries.some(entry => entry.intent.id === requested.id), 'ID duplikat atau waktu mundur.');
    const entry = await sealReview(this.binding, basis.tip, { ...requested, kind: 'change', expectedVersion: expected.version, ...(receipt ? { receipt } : {}) });
    const pending = { id: entry.intent.id, version: entry.version, digest: entry.digest };
    check(!local.pending || same(local.pending, pending), 'Retry hanya menerima intent pending yang sama.');
    if (local.pending && matches(book.entries[pending.version], pending)) return this.open(pending);
    check(same(book.tip, basis.tip), 'Head berubah. Tinjau konflik sebelum menulis.');
    await this.save(local, { accepted: expected, pending });
    this.target.apply(reviewBatch(entry), this.binding, fault);
    return this.open(pending);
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
