import { createHash } from 'node:crypto';
import { canonicalJson, check } from '../../src/native-preview/alpha/archive';
import { keys, parseCanonical, validDigest, validId } from '../../src/native-preview/alpha/incremental/model';

export { canonicalJson as encode, check, keys, validDigest, validId };
export const decode = <T>(raw: string) => parseCanonical(raw) as T;
const utf8 = new TextEncoder();
export const bytes = (raw: string) => typeof Buffer === 'undefined' ? utf8.encode(raw).length : Buffer.byteLength(raw, 'utf8');
export const hash = (raw: string) => createHash('sha256').update(raw).digest('hex');
export const digest = (value: unknown) => hash(canonicalJson(value));
export const MARKER = 'GT2_NATIVE_LAYOUT4_REVIEW_DUMMY';
export const LIMIT = {
  operations: 250, segmentBytes: 350_000, recordBytes: 20_000,
  routineBytes: 1_000_000, batchBytes: 2_000_000, archiveBytes: 48_000_000,
  versions: 30_000, checkpointBytes: 90_000, bucketEntries: 32, archiveEnvelope: 1_000_000,
} as const;

export type Binding = Readonly<{ marker: typeof MARKER; fileId: string; datasetId: string; ownerId: string }>;
export function bind(binding: Binding) {
  check(keys(binding, ['marker', 'fileId', 'datasetId', 'ownerId']) && binding.marker === MARKER &&
    [binding.fileId, binding.datasetId, binding.ownerId].every(value => validId(value) && value.startsWith('dummy-')),
  'Binding Layout 4 khusus dummy.');
}

export type Active = Readonly<{ segment: number; first: number; count: number; size: number; digest: string }>;
export type Manifest = Readonly<{ previous: string; closed: Active }>;
type Head = Readonly<{
  version: number; entry: string; state: string; index: string; manifest: string; historyBytes: number; active: Active;
}>;
export type Proof = Readonly<{ binding: Binding; head: Head; digest: string }>;
export type Guard = Readonly<{ version: number; entry: string; head: string }>;
export type Cell = readonly [address: string, text: string | null];
export const orderedCells = (cells: ReadonlyMap<string, string | null>): Cell[] =>
  [...cells.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);

export function proofFor(binding: Binding, head: Head): Proof {
  return { binding, head, digest: digest({ layout: 4, binding, head }) };
}
export function checkProof(binding: Binding, proof: Proof) {
  check(proof && encodeEqual(binding, proof.binding) && encodeEqual(proof, proofFor(binding, proof.head)) &&
    Number.isSafeInteger(proof.head.version) && proof.head.version >= 0 && proof.head.version < LIMIT.versions &&
    Number.isSafeInteger(proof.head.historyBytes) && proof.head.historyBytes >= 0 &&
    proof.head.historyBytes <= LIMIT.archiveBytes - LIMIT.archiveEnvelope &&
    [proof.head.entry, proof.head.state, proof.head.index, proof.head.manifest, proof.head.active.digest].every(validDigest) &&
    Number.isSafeInteger(proof.head.active.segment) && proof.head.active.segment >= 0 &&
    Number.isSafeInteger(proof.head.active.first) && proof.head.active.first >= 1 &&
    Number.isSafeInteger(proof.head.active.count) && proof.head.active.count >= 0 && proof.head.active.count <= LIMIT.operations &&
    Number.isSafeInteger(proof.head.active.size) && proof.head.active.size >= 0 && proof.head.active.size <= LIMIT.segmentBytes &&
    proof.head.active.first + proof.head.active.count === proof.head.version + 1,
  'Bukti head Layout 4 tidak sah.');
}
export const encodeEqual = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
export const guardFor = (proof: Proof): Guard => ({
  version: proof.head.version, entry: proof.head.entry, head: proof.digest,
});
export const emptyManifest = (binding: Binding) => digest(['manifest', binding]);
export const hashEntry = (binding: Binding, raw: string) => digest(['layout4-entry', binding, raw]);

export function describeSegment(segment: number, first: number, records: readonly string[]): Active {
  // Canonical JSON record lines contain no literal LF. Include the delimiter in the byte limit.
  const lines = records.length ? records.join('\n') + '\n' : '';
  return { segment, first, count: records.length, size: bytes(lines), digest: hash(lines) };
}

export class Cells {
  private readonly original: Map<string, string | null>;
  readonly changes = new Map<string, string>();

  constructor(cells: readonly Cell[]) { this.original = new Map(cells); }

  read(key: string) {
    if (this.changes.has(key)) return this.changes.get(key)!;
    check(this.original.has(key), 'Sel bukti yang diminta hilang.');
    return this.original.get(key)!;
  }

  write(key: string, raw: string) { this.changes.set(key, raw); }
}
