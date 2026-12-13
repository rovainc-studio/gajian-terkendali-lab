import { check, digest, encodeEqual } from '../layout4/wire';

export type VolumeSeal = Readonly<{
  journalId: string;
  ownerId: string;
  fileId: string;
  ordinal: number;
  version: number;
  proof: string;
  checkpoint: string;
}>;

export type Reservation = Readonly<{
  parent: VolumeSeal;
  marker: string;
}>;
export type Handoff = Reservation & (
  { phase: 'reserved' | 'attempted' } | { phase: 'active'; fileId: string }
);

export type Child = Readonly<{
  fileId: string;
  ownerId: string;
  privateToOwner: boolean;
  ordinal: number;
  marker: string;
  seed?: VolumeSeal;
}>;

export interface ContinuityStore {
  // Each mutation of the control record must enforce this same verified fence atomically.
  readParent(fileId: string): Promise<{ seal: VolumeSeal; fenced: boolean; pending: boolean }>;
  readHandoff(fileId: string): Promise<Handoff | undefined>;
  compareHandoff(parent: VolumeSeal, previous: Handoff | undefined, next: Handoff): Promise<boolean>;
  findChildren(marker: string): Promise<{ complete: boolean; files: readonly Child[] }>;
  createChild(reservation: Reservation): Promise<void>;
  // Repeated calls may confirm the same immutable seed, never replace a different seed.
  confirmSeed(fileId: string, reservation: Reservation): Promise<void>;
}

export function reserve(parent: VolumeSeal): Reservation {
  return { parent, marker: digest(['gt2-continuity', parent]) };
}

type Advance = { status: 'retry' | 'waiting' } | { status: 'active'; fileId: string };

async function findChild(store: ContinuityStore, reservation: Reservation) {
  const { complete, files } = await store.findChildren(reservation.marker);
  if (!complete) return { complete, child: undefined };
  check(files.length <= 1, 'Konflik penerus jurnal.');
  const child = files[0];
  const { parent } = reservation;
  if (child) {
    check(child.fileId !== parent.fileId && child.ownerId === parent.ownerId && child.privateToOwner &&
      child.marker === reservation.marker && child.ordinal === parent.ordinal + 1 &&
      (child.seed === undefined || encodeEqual(child.seed, parent)), 'Identitas, izin atau seed penerus jurnal berbeda.');
  }
  return { complete, child };
}

export async function advanceContinuity(store: ContinuityStore, expected: VolumeSeal): Promise<Advance> {
  const { seal, fenced, pending } = await store.readParent(expected.fileId);
  check(fenced && !pending && encodeEqual(seal, expected), 'Pagar, head atau pending pendahulu belum terverifikasi.');
  const reservation = reserve(expected);
  let handoff = await store.readHandoff(expected.fileId);
  if (!handoff) {
    const reserved = { ...reservation, phase: 'reserved' } as const;
    if (!await store.compareHandoff(expected, undefined, reserved)) return { status: 'retry' };
    handoff = reserved;
  }
  check(handoff.marker === reservation.marker && encodeEqual(handoff.parent, expected), 'Reservasi pendahulu berbeda.');

  if (handoff.phase === 'reserved') {
    const discovery = await findChild(store, reservation);
    if (!discovery.complete) return { status: 'waiting' };
    if (discovery.child) {
      // A different client can advance while this client is discovering.
      const current = await store.readHandoff(expected.fileId);
      check(current && current.phase !== 'reserved' && encodeEqual(current.parent, expected) &&
        current.marker === reservation.marker, 'Penerus ditemukan sebelum percobaan tercatat.');
      handoff = current;
    } else {
      const attempted = { ...reservation, phase: 'attempted' } as const;
      if (!await store.compareHandoff(expected, handoff, attempted)) return { status: 'retry' };
      handoff = attempted;
      // Only the recorded CAS winner can issue this call. An ambiguous outcome is never resent.
      await store.createChild(reservation);
    }
  }

  const discovery = await findChild(store, reservation);
  if (!discovery.complete || !discovery.child) return { status: 'waiting' };
  let child = discovery.child;
  if (handoff.phase === 'active') {
    check(child.fileId === handoff.fileId && child.seed !== undefined, 'Penerus aktif berbeda atau belum punya seed.');
    return { status: 'active', fileId: child.fileId };
  }
  if (!child.seed) {
    await store.confirmSeed(child.fileId, reservation);
    const confirmed = await findChild(store, reservation);
    if (!confirmed.complete || !confirmed.child) return { status: 'waiting' };
    check(confirmed.child.fileId === child.fileId, 'Penerus berubah selama verifikasi seed.');
    child = confirmed.child;
  }
  check(child.seed !== undefined, 'Seed penerus belum terkonfirmasi.');
  const active = { ...reservation, phase: 'active', fileId: child.fileId } as const;
  if (!await store.compareHandoff(expected, handoff, active)) return { status: 'retry' };
  return { status: 'active', fileId: active.fileId };
}
