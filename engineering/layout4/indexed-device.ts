import type { CheckpointDevice, LocalState } from './client';
import type { RecordEntry } from './finance';
import { verifyTrusted } from './journal';
import type { Batch } from './journal';
import { LIMIT, bind, bytes, check, decode, digest, encodeEqual, guardFor, hash, hashEntry, keys } from './wire';
import type { Binding } from './wire';

export const CHECKPOINT_DATABASE = {
  synthetic: 'gt2-layout4-synthetic-checkpoints-v1',
  connected: 'gt2-layout4-connected-dummy-v1',
  hosted: 'gt2-layout4-hosted-alpha-v1',
} as const;
const store = 'checkpoints';
const storageFailure = 'Checkpoint sintetis tidak dapat diverifikasi atau disimpan. Gunakan bukti independen untuk pemulihan.';
const conflict = 'Checkpoint berubah pada tab lain. Muat ulang dari head terverifikasi.';

type Stored = { revision: number; state?: LocalState; checksum?: string };
const empty: Stored = { revision: 0 };

function validate(binding: Binding, value: Stored) {
  if (!value.state) {
    check(value.revision === 0 && keys(value, ['revision']), storageFailure);
    return;
  }
  const { revision, state } = value;
  const { proof, checkpoint, pending } = state;
  check(keys(value, ['revision', 'state', 'checksum']) && value.checksum === digest({ revision, state }) && keys(state, pending === undefined ?
    ['proof', 'checkpoint'] : ['proof', 'checkpoint', 'pending']) && Number.isSafeInteger(revision) &&
    revision > 0 && revision <= 2 * LIMIT.versions, storageFailure);
  verifyTrusted(binding, proof);
  check(typeof checkpoint === 'string' && bytes(checkpoint) <= LIMIT.checkpointBytes &&
    hash(checkpoint) === proof.head.state, storageFailure);
  if (pending === undefined) return;
  check(typeof pending === 'string' && bytes(pending) <= LIMIT.batchBytes, storageFailure);
  const batch = decode<Batch>(pending);
  check(keys(batch, ['previous', 'proof', 'checkpoint', 'guard', 'record', 'closed', 'cells']), storageFailure);
  verifyTrusted(binding, batch.proof);
  check(batch.previous === proof.digest && batch.proof.head.version === proof.head.version + 1 &&
    typeof batch.checkpoint === 'string' && bytes(batch.checkpoint) <= LIMIT.checkpointBytes &&
    hash(batch.checkpoint) === batch.proof.head.state && typeof batch.record === 'string' &&
    bytes(batch.record) <= LIMIT.recordBytes && hashEntry(binding, batch.record) === batch.proof.head.entry &&
    encodeEqual(batch.guard, guardFor(batch.proof)), storageFailure);
  const entry = decode<RecordEntry>(batch.record);
  check(entry.intent.expectedVersion === proof.head.version, storageFailure);
}

function transition(previous: LocalState | undefined, next: LocalState) {
  if (!previous) return next.pending === undefined;
  if (previous.pending === undefined) {
    return next.pending !== undefined && encodeEqual(previous.proof, next.proof) && previous.checkpoint === next.checkpoint;
  }
  const { proof, checkpoint } = decode<Batch>(previous.pending);
  return next.pending === undefined && encodeEqual(proof, next.proof) && checkpoint === next.checkpoint;
}

class IndexedDevice implements CheckpointDevice {
  private snapshot = empty;
  private closed = false;
  private readonly key: string;
  readonly adoptOwnedHead?: (revision: number, next: LocalState) => Promise<number>;

  constructor(private readonly connection: IDBDatabase, private readonly binding: Binding, hosted: boolean, volume?: string) {
    this.key = volume === undefined ? digest(binding) : digest([binding, volume]);
    if (hosted) this.adoptOwnedHead = (revision, next) => {
      check(next.pending === undefined, storageFailure);
      return this.replace(revision, next, (previous, candidate) =>
        !previous || candidate.proof.head.version > previous.proof.head.version);
    };
    connection.onversionchange = () => this.close();
    connection.onclose = () => this.close();
  }

  close() {
    this.closed = true;
    this.connection.close();
  }

  read() {
    check(!this.closed, storageFailure);
    return structuredClone(this.snapshot);
  }

  private async transaction(mode: IDBTransactionMode, update?: (current: Stored) => Stored | undefined) {
    check(!this.closed, storageFailure);
    try {
      return await new Promise<Stored | undefined>((resolve, reject) => {
        const transaction = mode === 'readwrite'
          ? this.connection.transaction(store, mode, { durability: 'strict' })
          : this.connection.transaction(store, mode);
        let result: Stored | undefined;
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => reject(new Error(storageFailure));
        if (mode === 'readwrite' && transaction.durability !== 'strict') {
          transaction.abort();
          return;
        }
        const table = transaction.objectStore(store);
        const read = table.get(this.key);
        read.onsuccess = () => {
          try {
            const current: Stored = read.result === undefined ? empty : read.result;
            validate(this.binding, current);
            result = update ? update(current) : current;
            if (update && result) table.put(result, this.key);
          } catch {
            transaction.abort();
          }
        };
      });
    } catch {
      this.close();
      throw new Error(storageFailure);
    }
  }

  async refresh() {
    // A racing local refresh must not reintroduce an older snapshot after a later completed write.
    const latest = (await this.transaction('readonly'))!;
    if (latest.revision < this.snapshot.revision ||
        (latest.revision === this.snapshot.revision && !encodeEqual(latest, this.snapshot))) {
      this.close();
      throw new Error(storageFailure);
    }
    this.snapshot = latest;
  }

  async isCurrent(revision: number) {
    const expected = this.read();
    await this.refresh();
    return expected.revision === revision && encodeEqual(expected, this.snapshot);
  }

  async compareAndSet(revision: number, next: LocalState) {
    return this.replace(revision, next, transition);
  }

  private async replace(revision: number, next: LocalState, permitted: typeof transition) {
    const expected = this.read();
    check(revision === expected.revision, conflict);
    const candidate = { revision: revision + 1, state: structuredClone(next) };
    const sealed = { ...candidate, checksum: digest(candidate) };
    const result = await this.transaction('readwrite', current => {
      if (!encodeEqual(current, expected)) return undefined;
      validate(this.binding, sealed);
      check(permitted(current.state, candidate.state), storageFailure);
      return sealed;
    });
    check(result, conflict);
    this.snapshot = result;
    return result.revision;
  }
}

/** Requires explicit opt-in. An external witness is supplied separately to Layout4.pair(). */
export async function openIndexedDevice(binding: Binding, enabled: boolean, namespace: keyof typeof CHECKPOINT_DATABASE = 'synthetic', volume?: string) {
  check(enabled === true, 'Penyimpanan browser sintetis memerlukan opt-in.');
  check(volume === undefined || namespace === 'hosted' && /^[A-Za-z0-9_-]{15,150}$/.test(volume), 'Namespace volume tidak sah.');
  const identity = structuredClone(binding);
  bind(identity);
  check(typeof indexedDB !== 'undefined', storageFailure);
  const connection = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(CHECKPOINT_DATABASE[namespace], 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (blocked) request.transaction?.abort();
      else request.result.createObjectStore(store);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error(storageFailure));
    };
    request.onerror = () => reject(new Error(storageFailure));
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
  const device = new IndexedDevice(connection, identity, namespace === 'hosted', volume);
  try {
    await device.refresh();
    return device;
  } catch (error) {
    device.close();
    throw error;
  }
}
