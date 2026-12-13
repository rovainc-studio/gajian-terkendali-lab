import { replayContinuity } from './archive';
import type { hostedVolumeStorage } from './hosted-volume-storage';
import type { Handoff } from './transition';
import type { WorkbookTransport } from '../layout4/client';
import type { Batch, ReadPlan, View } from '../layout4/journal';
import { SimulatedAcknowledgmentLoss } from '../layout4/mock';
import type { Fault } from '../layout4/mock';
import { check, decode, encode, encodeEqual, guardFor } from '../layout4/wire';
import type { Binding, Proof } from '../layout4/wire';

type Storage = ReturnType<typeof hostedVolumeStorage>;
type Volume = Awaited<ReturnType<Storage['snapshot']>>;
type Pointer = Extract<Handoff, { phase: 'active' }>;

export function mountedHostedVolume(binding: Binding, root: { raw: string; head: Proof },
  previous: readonly Volume[], pointers: readonly Pointer[], storage: Storage, verifyChain: () => Promise<void>,
  limit: number, readOnly = false): WorkbookTransport {
  let workbook: ReturnType<typeof replayContinuity>['verified']['workbook'] | undefined;

  async function synchronize() {
    const remote = await storage.readHead();
    check(remote, 'Seed penerus Hosted belum terkonfirmasi.');
    if (workbook && encodeEqual(workbook.currentForEmulator(), remote)) return workbook;
    const volume = await storage.snapshot();
    if (workbook) {
      const known = workbook.currentForEmulator().proof;
      const offset = known.head.version - pointers[pointers.length - 1].parent.version;
      check(volume.head.head.version >= known.head.version &&
        (offset === 0 || volume.guards[offset - 1] === encode(guardFor(known))),
      'Histori volume berbeda dari checkpoint yang sudah diterima.');
    }
    workbook = replayContinuity(binding, root, [...previous, volume], volume.head, pointers).verified.workbook;
    return workbook;
  }

  return {
    binding,
    async read(plan: ReadPlan) {
      return (await synchronize()).read(plan, false);
    },
    async preflight(plan: ReadPlan) {
      check(!readOnly, 'Pemulihan baca-saja menolak penulisan.');
      check(plan.guard < limit, 'Batas mutasi volume tercapai. Buka buku lanjutan sebelum menulis.');
      await verifyChain();
    },
    async restorePending(plan: ReadPlan) {
      check(!readOnly, 'Pemulihan baca-saja menolak penulisan.');
      check(plan.guard < limit, 'Penerus sudah mencapai batas mutasi. Periksa ulang pending.');
      await verifyChain();
    },
    async atomic(raw: string, fault?: Fault) {
      check(!readOnly, 'Pemulihan baca-saja menolak penulisan.');
      const batch = decode<Batch>(raw);
      const view = await synchronize();
      const before = view.currentForEmulator().proof;
      check(batch.previous === before.digest && batch.proof.head.version <= limit, 'Head atau batas volume telah berubah.');
      check(fault !== 'before', 'Respons hilang sebelum batch dikirim.');
      await verifyChain();
      await storage.append(before, batch);
      if (fault === 'after') throw new SimulatedAcknowledgmentLoss();
      view.atomic(raw, undefined, false);
    },
    async exportRaw() {
      await verifyChain();
      return (await synchronize()).exportRaw();
    },
    async recheckOwner() {
      await verifyChain();
      check(await storage.readHead(), 'Head volume tidak terverifikasi.');
    },
    async readHistorySegment(trusted, range) {
      const view = await synchronize();
      check(encodeEqual(view.currentForEmulator().proof, trusted), 'Head berubah selama membaca histori.');
      const page = JSON.parse(view.read({ active: range, guard: trusted.head.version, manifest: range.segment - 1, cells: [] }, false)) as View;
      check(page.active.every((row): row is string => typeof row === 'string'), 'Halaman histori volume belum lengkap.');
      return { records: page.active, manifest: page.manifest };
    },
  };
}
