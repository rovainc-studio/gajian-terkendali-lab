import type { RecordEntry } from './finance';
import { LIMIT, bytes, check, decode, describeSegment, digest, emptyManifest, encodeEqual } from './wire';
import type { Active, Manifest, Proof } from './wire';

export type HistorySegment = Readonly<{ records: readonly string[]; manifest: string | null }>;

export function verifyHistorySegment(proof: Proof, range: Active, expectedManifest: string, raw: HistorySegment) {
  const { records, manifest } = raw;
  check(records.length === range.count && records.every(row => typeof row === 'string' && bytes(row) <= LIMIT.recordBytes) &&
    encodeEqual(describeSegment(range.segment, range.first, records), range), 'Segmen histori hilang atau berubah.');
  const entries = records.map((row, i) => {
    const entry = decode<RecordEntry>(row);
    check(entry.version === range.first + i && entry.segment === range.segment, 'Urutan histori tidak sah.');
    return entry;
  });
  if (range.segment === 0) {
    check(range.first === 1 && manifest === null && expectedManifest === emptyManifest(proof.binding), 'Akar histori tidak cocok.');
    return { entries, previous: null };
  }
  check(manifest !== null && bytes(manifest) <= LIMIT.recordBytes, 'Manifest histori tidak tersedia.');
  const prior = decode<Manifest>(manifest);
  check(digest(prior) === expectedManifest && prior.closed.segment === range.segment - 1 &&
    prior.closed.first >= 1 && prior.closed.count >= 1 && prior.closed.count <= LIMIT.operations &&
    prior.closed.first + prior.closed.count === range.first && prior.closed.size <= LIMIT.segmentBytes, 'Manifest histori tidak cocok.');
  return { entries, previous: prior };
}
