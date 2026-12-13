import { Layout4, MemoryDevice, readArchive, verifyArchiveCheckpoints } from '../layout4/client';
import type { RecordEntry } from '../layout4/finance';
import type { Archive } from '../layout4/mock';
import { check, decode, encode, encodeEqual, hash } from '../layout4/wire';
import type { Binding, Proof } from '../layout4/wire';
import { reserve } from './transition';
import type { Child, Handoff, VolumeSeal } from './transition';

type ActiveHandoff = Extract<Handoff, { phase: 'active' }>;

type Continuation = Readonly<{
  file: Child;
  head: Proof;
  checkpoint: string;
  records: readonly string[];
  guards: readonly string[];
  manifests: readonly string[];
}>;

export function sealVolume(journalId: string, fileId: string, ordinal: number, proof: Proof, checkpoint: string): VolumeSeal {
  return { journalId, ownerId: proof.binding.ownerId, fileId, ordinal, version: proof.head.version,
    proof: proof.digest, checkpoint: hash(checkpoint) };
}

function verifyLink(file: Child, seal: VolumeSeal, active: ActiveHandoff) {
  check(active.phase === 'active' && active.fileId === file.fileId && active.marker === reserve(seal).marker &&
    encodeEqual(active.parent, seal), 'Pointer penerus belum terverifikasi.');
  check(file.privateToOwner && file.ownerId === seal.ownerId && file.ordinal === seal.ordinal + 1 &&
    file.marker === reserve(seal).marker && encodeEqual(file.seed, seal), 'Rantai, kepemilikan atau seed penerus berbeda.');
}

export function replayContinuity(binding: Binding, root: { raw: string; head: Proof }, successors: readonly Continuation[],
  trustedHead: Proof, trustedHandoffs: readonly ActiveHandoff[]) {
  check(successors.length === trustedHandoffs.length, 'Rantai pointer tidak lengkap.');
  const base = readArchive(root.raw);
  check(base.proof === encode(root.head) && base.records.length === root.head.head.version &&
    base.guards.length === base.records.length + 1 && base.manifests.length === root.head.head.active.segment,
    'Arsip induk berbeda dari head tepercaya.');
  const records = [...base.records], guards = [...base.guards], manifests = [...base.manifests];
  const checkpoints = [{ proof: root.head, checkpoint: base.checkpoint }];
  let seal = sealVolume(binding.datasetId, binding.fileId, 0, root.head, base.checkpoint);
  const seen = new Set([seal.fileId]);

  for (const [index, next] of successors.entries()) {
    check(!seen.has(next.file.fileId), 'Rantai memakai ID workbook berulang.');
    verifyLink(next.file, seal, trustedHandoffs[index]);
    check(next.records.length === next.guards.length && next.head.head.version === seal.version + next.records.length &&
      manifests.length + next.manifests.length === next.head.head.active.segment,
      'Nomor versi atau manifest penerus tidak berkelanjutan.');
    for (const record of next.records) records.push(record);
    for (const guard of next.guards) guards.push(guard);
    for (const manifest of next.manifests) manifests.push(manifest);
    checkpoints.push({ proof: next.head, checkpoint: next.checkpoint });
    seal = sealVolume(seal.journalId, next.file.fileId, next.file.ordinal, next.head, next.checkpoint);
    seen.add(seal.fileId);
  }

  const last = checkpoints[checkpoints.length - 1];
  check(encodeEqual(last.proof, trustedHead), 'Head akhir berbeda dari bukti tepercaya.');
  const archive = encode({ ...base, proof: encode(trustedHead), checkpoint: last.checkpoint, records, guards, manifests });
  const verified = verifyArchiveCheckpoints(binding, archive, trustedHead, checkpoints);
  return { verified, result: { projection: verified.projection, checkpoint: verified.checkpoint, seal,
    history: records.map(record => decode<RecordEntry>(record)), archive } };
}

export function verifyContinuity(binding: Binding, root: { raw: string; head: Proof }, successors: readonly Continuation[],
  trustedHead: Proof, trustedHandoffs: readonly ActiveHandoff[]) {
  return replayContinuity(binding, root, successors, trustedHead, trustedHandoffs).result;
}

// Open a fresh successor in memory after its independently supplied handoff is active.
// The original archive and previous volumes remain untouched.
export function openFixtureSuccessor(binding: Binding, root: { raw: string; head: Proof }, previous: readonly Continuation[],
  trustedHead: Proof, active: ActiveHandoff, file: Child, clock: () => Date, trustedHandoffs: readonly ActiveHandoff[]) {
  const { verified, result } = replayContinuity(binding, root, previous, trustedHead, trustedHandoffs);
  const seed = result.seal;
  check(!previous.some(volume => volume.file.fileId === file.fileId) && file.fileId !== binding.fileId,
    'Rantai memakai ID workbook berulang.');
  verifyLink(file, seed, active);
  const base = decode<Archive>(result.archive);
  const device = new MemoryDevice();
  device.compareAndSet(0, { proof: verified.proof, checkpoint: verified.checkpoint });
  const client = new Layout4(verified.workbook, device, clock);
  return { client, async exportVolume(): Promise<Continuation> {
    const written = decode<Archive>(await client.exportArchive());
    return { file, head: decode<Proof>(written.proof), checkpoint: written.checkpoint,
      records: written.records.slice(base.records.length), guards: written.guards.slice(base.guards.length),
      manifests: written.manifests.slice(base.manifests.length) };
  } };
}

type RollbackWitness = Readonly<{
  head: Proof;
  handoffs: readonly ActiveHandoff[];
  tail: 'clear' | 'unresolved';
}>;

export function openContinuityRollback(
  binding: Binding,
  root: Parameters<typeof verifyContinuity>[1],
  successors: readonly Continuation[],
  witness: RollbackWitness,
) {
  check(witness.tail === 'clear', 'Status handoff atau pending belum terverifikasi.');
  return {
    ...verifyContinuity(binding, root, successors, witness.head, witness.handoffs),
    access: 'read-only' as const,
  };
}
