import type { OperationAuditEntry } from '../../engineering/m3_1-native/adjustment-engine';
import { DEFAULT_BUSINESS_TIME_ZONE } from '../../engineering/m3_1-native/business-date';
import { canonicalJson, check } from '../native-preview/alpha/archive';
import { intentDay, keys, parseCanonical, same, validDigest } from '../native-preview/alpha/incremental/model';
import type { Intent, Tip } from '../native-preview/alpha/incremental/model';
import { replay } from '../native-preview/alpha/incremental/replay';
import { CHUNK_UNITS, compactGuard, FACT_HEADER, OP_HEADER, row, tabs } from '../native-preview/alpha/incremental/sheet';
import type { Batch, Workbook } from '../native-preview/alpha/incremental/sheet';
import { readSheetText } from '../native-preview/alpha/sheet-literals';
import { checkBinding } from '../native-preview/alpha/sheets/schema';
import type { Binding, Row } from '../native-preview/alpha/sheets/schema';
import { applyDraft, fingerprint, mockVersionLimit, workspaceAtBaseline } from './notebook';
import type { Action, Workspace } from './notebook';

export const reviewLayout = 3;
export const reviewMarker = 'GT2_NATIVE_V050_REVIEW_DUMMY';
export const reviewFormat = 'sha256-typed-intent-v1';
export type ReviewRoot = Extract<Intent, { kind: 'genesis' | 'baseline' }>;
export type ReviewChange = Readonly<{ id: string; actorId: string; recordedAt: string; reason: string; action: Action }>;
export type ReviewIntent = ReviewRoot | (ReviewChange & Readonly<{ kind: 'change'; expectedVersion: number; receipt?: OperationAuditEntry }>);
export type ReviewEntry = Readonly<{ version: number; previousDigest: string | null; digest: string; intent: ReviewIntent }>;

export const tipOf = ({ version, digest }: ReviewEntry): Tip => ({ version, digest });
export const reviewIdentity = (binding: Binding, tip: Tip) => [
  ['key', 'value'], ['marker', reviewMarker], ['layout', String(reviewLayout)], ['datasetId', binding.datasetId],
  ['businessZone', DEFAULT_BUSINESS_TIME_ZONE], ['format', reviewFormat], ['headVersion', String(tip.version)], ['headDigest', tip.digest],
].map(row);

export async function sealReview(binding: Binding, previous: Tip | null, intent: ReviewIntent): Promise<ReviewEntry> {
  checkBinding(binding);
  const version = previous ? previous.version + 1 : 0;
  check(Number.isInteger(version) && version >= 0 && version < mockVersionLimit &&
    (!previous || previous.version >= 0 && validDigest(previous.digest)), 'Batas 64 versi atau head dummy tidak sah.');
  const normalized = parseCanonical(canonicalJson(intent)) as ReviewIntent;
  check(canonicalJson(normalized).length <= CHUNK_UNITS, 'Intent dummy melebihi satu sel fakta.');
  const body = { version, previousDigest: previous?.digest ?? null, intent: normalized };
  return { ...body, digest: await fingerprint({ layout: reviewLayout, marker: reviewMarker, ...binding, ...body }) };
}

function spreadsheetCells(raw: Row, width: number) {
  check(Array.isArray(raw?.values) && raw.values.length === width, 'Lebar baris review tidak sah.');
  return raw.values.map(readSheetText);
}

// Same four atomic operations as layout 2, with the review format restricted to one fact cell.
export function reviewBatch(entry: ReviewEntry): Batch {
  const { intent, version, digest, previousDigest } = entry;
  return { requests: [
    { appendCells: { sheetId: tabs.NativeOperations, rows: [row([String(version), intent.id, previousDigest ?? '-', digest, '1'])], fields: 'userEnteredValue' } },
    { appendCells: { sheetId: tabs.NativeFacts, rows: [row([String(version), '0', canonicalJson(intent)])], fields: 'userEnteredValue' } },
    { updateCells: { start: { sheetId: tabs.NativeIdentity, rowIndex: 6, columnIndex: 1 },
      rows: [row([String(version)]), row([digest])], fields: 'userEnteredValue' } },
    { createDeveloperMetadata: { developerMetadata: compactGuard(version) } },
  ] };
}

export function applyReviewChange(before: Workspace, change: ReviewChange) {
  const { actorId, recordedAt, id, reason, action } = change;
  intentDay({ id, actorId, recordedAt, kind: 'genesis', payload: { categories: [] } });
  check(typeof reason === 'string' && reason.length > 0 && reason.length <= 120 && reason.trim() === reason,
    'Alasan intent review tidak sah.');
  if (action.kind === 'native' && action.command.kind === 'operation') {
    const { command } = action.command.payload;
    check(command.actorId === actorId && command.recordedAt === recordedAt && command.reason === reason,
      'Identitas atau alasan receipt Native berbeda.');
  }
  if (action.kind === 'allocate') check(action.reason === reason, 'Alasan alokasi berbeda.');
  const state = applyDraft(before, action, id, { actorId, recordedAt });
  const receipt = state.native.audit.at(-1);
  return { state, receipt: state.native.audit.length > before.native.audit.length ? receipt : undefined };
}

export type ReviewPolicy = (before: Workspace, change: ReviewChange) => void;

export async function verifyReview(binding: Binding, entries: readonly ReviewEntry[], validate?: ReviewPolicy) {
  check(Array.isArray(entries) && entries.length >= 2 && entries.length <= mockVersionLimit, 'Jumlah versi review tidak sah.');
  const ids = new Set<string>();
  let workspace: Workspace | undefined;
  for (const [version, entry] of entries.entries()) {
    const previous = entries[version - 1];
    check(keys(entry, ['version', 'previousDigest', 'digest', 'intent']) && entry.version === version &&
      entry.previousDigest === (previous?.digest ?? null) && validDigest(entry.digest), 'Rantai versi review terputus.');
    const { intent } = entry;
    check(!previous || intent.recordedAt >= previous.intent.recordedAt, 'Waktu review mundur.');
    check(!ids.has(intent.id), 'ID intent review duplikat.');
    ids.add(intent.id);
    const sealed = await sealReview(binding, previous ?? null, intent);
    check(entry.digest === sealed.digest, 'Digest intent review berbeda.');
    if (version < 2) {
      check(version === 0 ? intent.kind === 'genesis' && intent.id === 'genesis' : intent.kind === 'baseline', 'Genesa/baseline review tidak sah.');
      if (version === 1) {
        // The unchanged layout 2 engine validates both bootstrap commands.
        const first = entries[0];
        check(first.intent.kind === 'genesis' && intent.kind === 'baseline', 'Root Native tidak sah.');
        const native = replay([{ ...first, intent: first.intent }, { ...entry, intent }]).snapshot;
        workspace = workspaceAtBaseline(native);
      }
      continue;
    }
    check(workspace && intent.kind === 'change' &&
      keys(intent, ['kind', 'expectedVersion', 'id', 'actorId', 'recordedAt', 'reason', 'action',
        ...(intent.receipt === undefined ? [] : ['receipt'])]) && intent.expectedVersion === version - 1, 'Versi atau struktur intent review tidak sah.');
    validate?.(workspace, intent);
    const applied = applyReviewChange(workspace, intent);
    check(same(applied.receipt ?? null, intent.receipt ?? null), 'Receipt review berbeda dari hasil engine.');
    workspace = applied.state;
  }
  check(workspace, 'Baseline review belum terkonfirmasi.');
  return { workspace, entries, tip: tipOf(entries.at(-1)!) };
}

export async function decodeReview(binding: Binding, book: Workbook, validate?: ReviewPolicy) {
  check(book.spreadsheetId === binding.fileId && same(book.sheetIds, tabs) &&
    same(spreadsheetCells(book.identity[1], 2), ['marker', reviewMarker]) &&
    same(spreadsheetCells(book.identity[2], 2), ['layout', String(reviewLayout)]),
  'File bukan layout dummy review. Layout 2 hanya dapat diperiksa secara baca saja.');
  check(book.operations.length >= 3 && book.operations.length <= mockVersionLimit + 1 &&
    book.facts.length === book.operations.length && book.metadata.length === book.operations.length - 1 &&
    same(spreadsheetCells(book.operations[0], OP_HEADER.length), OP_HEADER) &&
    same(spreadsheetCells(book.facts[0], FACT_HEADER.length), FACT_HEADER), 'Topologi native-only atau jumlah baris berbeda.');
  const guardById = new Map(book.metadata.map(item => [item && typeof item === 'object' && 'metadataId' in item ? item.metadataId : null, item]));
  const entries = book.operations.slice(1).map((operation, version): ReviewEntry => {
    const [sequence, id, previous, digest, count] = spreadsheetCells(operation, OP_HEADER.length);
    const [factVersion, ordinal, raw] = spreadsheetCells(book.facts[version + 1], FACT_HEADER.length);
    check(sequence === String(version) && factVersion === sequence && ordinal === '0' && count === '1' &&
      raw.length <= CHUNK_UNITS && same(guardById.get(version + 1) ?? null, compactGuard(version)), 'Baris fakta atau guard tidak sah.');
    const intent = parseCanonical(raw) as ReviewIntent;
    check(intent?.id === id, 'ID fakta berbeda dari operasi.');
    return { version, previousDigest: previous === '-' ? null : previous, digest, intent };
  });
  check(book.identity.length === 8 && same(book.identity.map(item => spreadsheetCells(item, 2)),
    reviewIdentity(binding, entries.at(-1)!).map(item => spreadsheetCells(item, 2))), 'Head atau binding review berbeda.');
  return verifyReview(binding, entries, validate);
}
