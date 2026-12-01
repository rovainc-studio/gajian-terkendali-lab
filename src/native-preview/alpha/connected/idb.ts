import { check } from '../archive';
import type { CheckpointStore, LocalState } from '../incremental/checkpoint';
import { checkLocal, matchesLocal, validateAdvance } from '../incremental/checkpoint';
import type { Binding } from '../sheets/schema';

const database = 'gt2-connected-dummy-proof-v1';
const proofStore = 'proofs';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(proofStore); };
    open.onsuccess = () => {
      open.result.onversionchange = () => open.result.close();
      resolve(open.result);
    };
    open.onerror = () => reject(new Error('Penyimpanan checkpoint tidak tersedia.'));
  });
}

/** Resolve only after commit. The CAS get/put run inside the same readwrite transaction across tabs. */
async function transact<T>(
  mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void, fail: (error: unknown) => void) => void,
): Promise<T> {
  const connection = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = mode === 'readwrite' ? connection.transaction(proofStore, mode, { durability: 'strict' })
        : connection.transaction(proofStore, mode);
      const store = tx.objectStore(proofStore);
      let result: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? new Error('Transaksi checkpoint dibatalkan.'));
      run(store, value => { result = value; }, error => {
        failure = error;
        tx.abort();
      });
    });
  } finally {
    connection.close();
  }
}

export async function savedProofs() {
  return transact<LocalState[]>('readonly', (store, done) => {
    const request = store.getAll();
    request.onsuccess = () => done(request.result);
  });
}

export function indexedProofStore(binding: Binding): CheckpointStore {
  const pinned = { ...binding };
  return {
    async read() {
      const state = await transact<LocalState | undefined>('readonly', (store, done) => {
        const request = store.get(pinned.fileId);
        request.onsuccess = () => done(request.result);
      });
      if (state) checkLocal(pinned, state);
      return state;
    },
    async compareAndSet(expected, next) {
      const prior = structuredClone(expected);
      const candidate = structuredClone(next);
      return transact<boolean>('readwrite', (store, done, fail) => {
        const read = store.get(pinned.fileId);
        read.onsuccess = () => {
          try {
            const actual: LocalState | undefined = read.result;
            if (!matchesLocal(actual, prior)) return done(false);
            validateAdvance(actual, candidate, pinned);
            check(candidate.accepted.fileId === pinned.fileId, 'File checkpoint tidak cocok.');
            store.put(candidate, pinned.fileId);
            done(true);
          } catch (error) {
            fail(error);
          }
        };
      });
    },
  };
}
