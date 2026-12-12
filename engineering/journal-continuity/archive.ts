import { restoreLayout4, verifyArchive } from '../layout4/client';
import type { RecordEntry } from '../layout4/finance';
import type { Archive } from '../layout4/mock';
import { check, decode, encode, encodeEqual, hash } from '../layout4/wire';
import type { Binding, Proof } from '../layout4/wire';
import { reserve } from './transition';
import type { Child, Handoff, VolumeSeal } from './transition';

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

function verifyLink(file: Child, seal: VolumeSeal) {
  check(file.privateToOwner && file.ownerId === seal.ownerId && file.ordinal === seal.ordinal + 1 &&
    file.marker === reserve(seal).marker && encodeEqual(file.seed, seal), 'Rantai, kepemilikan atau seed penerus berbeda.');
}

// The prototype exposes a full verified replay. It never treats a cached seed as financial truth.
export function verifyContinuity(binding: Binding, root: { raw: string; head: Proof }, successors: readonly Continuation[],
  trustedHead: Proof) {
  let verified = verifyArchive(binding, root.raw, root.head);
  let archive = decode<Archive>(root.raw);
  let seal = sealVolume(binding.datasetId, binding.fileId, 0, verified.proof, verified.checkpoint);
  const seen = new Set([seal.fileId]);

  for (const next of successors) {
    const { file, head, records, guards, manifests } = next;
    check(!seen.has(file.fileId), 'Rantai memakai ID workbook berulang.');
    verifyLink(file, seal);
    check(records.length === guards.length && head.head.version === seal.version + records.length,
      'Nomor versi penerus tidak berkelanjutan.');
    archive = { ...archive, proof: encode(head), checkpoint: next.checkpoint,
      records: [...archive.records, ...records], guards: [...archive.guards, ...guards],
      manifests: [...archive.manifests, ...manifests] };
    verified = verifyArchive(binding, encode(archive), head);
    seal = sealVolume(seal.journalId, file.fileId, file.ordinal, verified.proof, verified.checkpoint);
    seen.add(file.fileId);
  }

  check(encodeEqual(verified.proof, trustedHead), 'Head akhir berbeda dari bukti tepercaya.');
  return { projection: verified.projection, checkpoint: verified.checkpoint, seal,
    history: archive.records.map(record => decode<RecordEntry>(record)), archive: encode(archive) };
}

// Open a fresh successor in memory after its independently supplied handoff is active.
// The original archive and previous volumes remain untouched.
export function openFixtureSuccessor(binding: Binding, root: { raw: string; head: Proof }, previous: readonly Continuation[],
  trustedHead: Proof, active: Extract<Handoff, { phase: 'active' }>, file: Child, clock: () => Date) {
  const verified = verifyContinuity(binding, root, previous, trustedHead);
  const seed = verified.seal;
  check(active.phase === 'active' && active.fileId === file.fileId && active.marker === reserve(seed).marker &&
    encodeEqual(active.parent, seed) && !previous.some(volume => volume.file.fileId === file.fileId) &&
    file.fileId !== binding.fileId, 'Pointer penerus belum terverifikasi.');
  verifyLink(file, seed);
  const base = decode<Archive>(verified.archive);
  const client = restoreLayout4(binding, verified.archive, trustedHead, clock);
  return { client, async exportVolume(): Promise<Continuation> {
    const written = decode<Archive>(await client.exportArchive());
    return { file, head: decode<Proof>(written.proof), checkpoint: written.checkpoint,
      records: written.records.slice(base.records.length), guards: written.guards.slice(base.guards.length),
      manifests: written.manifests.slice(base.manifests.length) };
  } };
}
