import { check } from '../archive';
import type { Binding } from '../sheets/schema';
import { LAYOUT, MAX_ARCHIVE_BYTES, bytes, checkCheckpoint, keys, parseCanonical, same, validDigest, validId } from './model';
import type { Checkpoint, Entry } from './model';
import { verifyChain } from './sheet';

export type Pending = Readonly<{ id: string; version: number; digest: string }>;
export type LocalState = Readonly<{ accepted: Checkpoint; pending?: Pending }>;

/** Proposal for a device-local store. The sandbox never uses this interface. */
export interface CheckpointStore {
  read(): LocalState | undefined | Promise<LocalState | undefined>;
  compareAndSet(expected: LocalState | undefined, next: LocalState): boolean | Promise<boolean>;
}

export function checkLocal(binding: Binding, state: LocalState) {
  check(keys(state, state?.pending === undefined ? ['accepted'] : ['accepted', 'pending']),
    'Struktur checkpoint lokal tidak sah.');
  checkCheckpoint(binding, state.accepted);
  const pending = state.pending;
  check(pending === undefined || (keys(pending, ['id', 'version', 'digest']) && validId(pending.id) &&
    pending.version === state.accepted.version + 1 && validDigest(pending.digest)), 'Bukti pending tidak sah.');
}

export function validateAdvance(before: LocalState | undefined, next: LocalState, binding: Binding) {
  checkLocal(binding, next);
  if (before) {
    checkLocal(binding, before);
    check(next.accepted.version >= before.accepted.version &&
      (next.accepted.version !== before.accepted.version || next.accepted.digest === before.accepted.digest),
    'Checkpoint lokal tidak dapat dimundurkan atau diganti pada versi yang sama.');
    if (before.pending && next.accepted.version === before.accepted.version) {
      check(next.pending && same(before.pending, next.pending), 'Pending tidak boleh dibuang atau diganti.');
    }
  }
}

export function matchesLocal(left: LocalState | undefined, right: LocalState | undefined) {
  return left === undefined || right === undefined ? left === right : same(left, right);
}

export class MemoryCheckpointStore implements CheckpointStore {
  private state?: LocalState;

  read() {
    return structuredClone(this.state);
  }

  compareAndSet(expected: LocalState | undefined, next: LocalState) {
    if (!matchesLocal(this.state, expected)) return false;
    validateAdvance(this.state, next, this.state?.accepted ?? next.accepted);
    this.state = structuredClone(next);
    return true;
  }
}

export function checkPrefix(binding: Binding, entries: readonly Entry[], proof: Checkpoint) {
  checkCheckpoint(binding, proof);
  check(entries[proof.version]?.digest === proof.digest, 'Rollback atau histori menyimpang dari checkpoint. Mutasi dibekukan.');
}

/** Recovery checks a user-held export against a separately obtained accepted checkpoint. */
export async function verifyBackup(binding: Binding, raw: string, accepted: Checkpoint) {
  checkCheckpoint(binding, accepted);
  check(bytes(raw) <= MAX_ARCHIVE_BYTES, 'Cadangan melampaui batas.');
  const envelope = parseCanonical(raw) as { layout: number; fileId: string; datasetId: string; entries: readonly Entry[] };
  check(keys(envelope, ['layout', 'fileId', 'datasetId', 'entries']) && envelope.layout === LAYOUT &&
    envelope.fileId === binding.fileId && envelope.datasetId === binding.datasetId, 'Cadangan berasal dari file atau layout lain.');
  const verified = await verifyChain(binding, envelope.entries);
  checkPrefix(binding, verified.entries, accepted);
  check(verified.tip.version === accepted.version, 'Cadangan harus sama persis dengan kepala yang diterima.');
  return verified;
}
