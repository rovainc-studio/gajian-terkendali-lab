import { check } from '../native-preview/alpha/archive';
import { checkPrefix } from '../native-preview/alpha/incremental/checkpoint';
import { parseCanonical, same, validDigest, validId } from '../native-preview/alpha/incremental/model';
import type { Checkpoint } from '../native-preview/alpha/incremental/model';
import { compactGuard, decodeBook, FACT_HEADER, OP_HEADER, row, tabs } from '../native-preview/alpha/incremental/sheet';
import type { Batch, Workbook } from '../native-preview/alpha/incremental/sheet';
import { readSheetText } from '../native-preview/alpha/sheet-literals';
import { checkOwner, DUMMY_MARKER } from '../native-preview/alpha/sheets/schema';
import type { Binding } from '../native-preview/alpha/sheets/schema';
import { reviewBatch, reviewIdentity, reviewMarker, sealReview, tipOf, verifyReview } from './incremental-format';
import type { ReviewEntry, ReviewIntent, ReviewRoot } from './incremental-format';
import { mockVersionLimit } from './notebook';

import type { ReviewFault } from './incremental';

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

  apply(batch: Batch, binding: Binding, fault?: ReviewFault) {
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

export { ReviewIncremental, verifyReviewBackup } from './incremental';
