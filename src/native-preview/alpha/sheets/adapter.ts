import { attest, canonicalJson, check, verifyArchive } from '../archive';
import type { Archive } from '../archive';
import { preflight } from './read-port';
import type { ReadPort } from './read-port';
import { checkBinding, checkWitness, decodeWorkbook, guardUnits, limits, makeRevisionBatch, utf8Bytes } from './schema';
import type { Binding, BoundWitness } from './schema';

function checkSuccessor(previous: BoundWitness, proposed: BoundWitness) {
  const before = previous.witness;
  const after = proposed.witness;
  check(Array.isArray(before.revisions) && Array.isArray(after.revisions) &&
    after.headVersion === before.headVersion + 1 && after.revisions.length === before.revisions.length + 1 &&
    canonicalJson(after.revisions.slice(0, -1)) === canonicalJson(before.revisions),
  'Kandidat harus menambah tepat satu revisi dari kepala yang terverifikasi.');
}

/** Preparation only. A plan is data for review/simulation, never permission to send it. */
export class NativeSheetsAdapter {
  private readonly binding: Binding;

  constructor(binding: Binding, private readonly port: ReadPort) {
    checkBinding(binding);
    this.binding = { ...binding };
  }

  async open(proof: BoundWitness) {
    const trusted = structuredClone(proof);
    checkWitness(this.binding, trusted);
    return decodeWorkbook(this.binding, await preflight(this.binding, this.port), trusted);
  }

  async prepare(candidate: Archive, proof: BoundWitness) {
    const now = structuredClone(proof);
    const raw = canonicalJson(candidate);
    check(candidate.revisions.length <= limits.versions && utf8Bytes(raw) <= limits.archiveBytes,
      'Arsip dummy melampaui batas kapasitas.');
    const archive: Archive = JSON.parse(raw);
    const stored = await this.open(now);
    check(archive.datasetId === this.binding.datasetId, 'Kandidat berasal dari dataset lain.');
    const proposed = { fileId: this.binding.fileId, witness: await attest(archive) };
    checkSuccessor(now, proposed);
    const digest = proposed.witness.revisions.at(-1)!.hash;
    const batch = makeRevisionBatch(this.binding, archive.revisions.at(-1)!, digest);
    check(stored.factRows + batch.requests[1].appendCells.rows.length <= limits.factRows,
      'Batas baris fakta dummy terlampaui.');
    check(stored.metadataUnits + guardUnits(batch.requests[2].createDeveloperMetadata.developerMetadata) <= limits.guardUnits,
      'Batas metadata dummy terlampaui.');
    return { batch, proposed };
  }

  /** After a lost response, use independently retained previous/pending proofs. It never retries a write. */
  async inspectPending(previous: BoundWitness, pending: BoundWitness): Promise<'previous' | 'candidate_on_sheet'> {
    const before = structuredClone(previous);
    const after = structuredClone(pending);
    checkWitness(this.binding, before);
    checkWitness(this.binding, after);
    checkSuccessor(before, after);
    const workbook = await preflight(this.binding, this.port);
    try {
      await decodeWorkbook(this.binding, workbook, before);
      return 'previous';
    } catch {
      // A different head requires an exact match with the independently retained candidate.
    }
    await decodeWorkbook(this.binding, workbook, after);
    return 'candidate_on_sheet';
  }

  /** Validate an exact backup against the accepted proof outside the damaged workbook. */
  async verifyBackup(raw: string, accepted: BoundWitness) {
    const trusted = structuredClone(accepted);
    checkWitness(this.binding, trusted);
    check(utf8Bytes(raw) <= limits.archiveBytes && trusted.witness.revisions?.length <= limits.versions,
      'Cadangan dummy melampaui batas kapasitas.');
    return verifyArchive(raw, trusted.witness);
  }
}
