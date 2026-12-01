import { check } from '../../native-preview/alpha/archive';
import { checkLocal, matchesLocal, validateAdvance } from '../../native-preview/alpha/incremental/checkpoint';
import type { LocalState } from '../../native-preview/alpha/incremental/checkpoint';
import { keys, same } from '../../native-preview/alpha/incremental/model';
import type { Binding } from '../../native-preview/alpha/sheets/schema';
import type { ReviewChange } from '../incremental-format';
import type { ReviewStore } from '../incremental';

type Stored = { proof: LocalState; candidate?: ReviewChange };
const storeName = 'checkpoints';

async function transact<T>(mode: IDBTransactionMode, execute: (
  store: IDBObjectStore, done: (result: T) => void, fail: (error: unknown) => void,
) => void) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('gt2-connected-v050-proof-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Penyimpanan checkpoint tidak tersedia.'));
    request.onblocked = () => reject(new Error('Tutup tab GT2 lain sebelum memeriksa penyimpanan.'));
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = mode === 'readwrite' ? db.transaction(storeName, mode, { durability: 'strict' }) : db.transaction(storeName, mode);
      let result: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? new Error('Transaksi checkpoint dibatalkan.'));
      execute(tx.objectStore(storeName), value => { result = value; }, error => { failure = error; tx.abort(); });
    });
  } finally { db.close(); }
}

function verified(binding: Binding, stored?: Stored) {
  if (!stored) return undefined;
  check(keys(stored, stored.proof?.pending ? ['proof', 'candidate'] : ['proof']), 'Struktur checkpoint Connected rusak.');
  checkLocal(binding, stored.proof);
  check(!stored.proof.pending || stored.candidate?.id === stored.proof.pending.id, 'Kandidat pending berbeda.');
  return stored;
}

export async function savedConnectedProofs() {
  const stored = await transact<Stored[]>('readonly', (store, done) => {
    const read = store.getAll();
    read.onsuccess = () => done(read.result);
  });
  return stored.map(row => verified(row.proof.accepted, row)!.proof.accepted);
}

/** The synthetic intent and pending digest become durable in the same CAS transaction. */
export function connectedProofStore(binding: Binding): ReviewStore {
  const pinned = { ...binding };
  const read = async () => verified(pinned, await transact<Stored | undefined>('readonly', (store, done) => {
    const get = store.get(pinned.fileId);
    get.onsuccess = () => done(get.result);
  }));
  return {
    async read() { return (await read())?.proof; },
    async readCandidate(expected) {
      const stored = await read();
      check(matchesLocal(stored?.proof, expected), 'Checkpoint berubah. Buka ulang sebelum retry.');
      return stored?.candidate;
    },
    compareAndSet(expected, next, change) {
      const prior = structuredClone(expected);
      const proof = structuredClone(next);
      const candidate = structuredClone(change);
      return transact<boolean>('readwrite', (store, done, fail) => {
        const get = store.get(pinned.fileId);
        get.onsuccess = () => {
          try {
            const actual = verified(pinned, get.result);
            if (!matchesLocal(actual?.proof, prior)) return done(false);
            validateAdvance(prior, proof, pinned);
            if (proof.pending) {
              check(candidate?.id === proof.pending.id && (!actual?.candidate || same(candidate, actual.candidate)),
                'Retry hanya menerima kandidat pending yang sama.');
            }
            const stored = { proof, ...(proof.pending ? { candidate } : {}) };
            verified(pinned, stored);
            store.put(stored, pinned.fileId);
            done(true);
          } catch (error) { fail(error); }
        };
      });
    },
  };
}
