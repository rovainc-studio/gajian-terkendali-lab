import { bindHandoffControl } from '../handoff-control';
import { advanceContinuity, reserve } from '../transition';
import type { Child, ContinuityStore, VolumeSeal } from '../transition';
import type { Send } from '../../layout4/sheets-proof/protocol';
import { check, decode, encode, encodeEqual } from '../../layout4/wire';
import { readFixtureReceipt, sheetsFixtureControl, verifyFixtureFile } from './sheets-control';

export type FixtureSelection = Readonly<{ marker: string; parent: string; control: string; successor: string }>;

export async function prepareCrossWorkbookProbe(send: Send, ownerId: string, selection: FixtureSelection) {
  const { parent, successor, control, marker } = selection;
  check(new Set([parent, successor, control]).size === 3 && /^[a-f0-9-]{36}$/.test(marker),
    'Tiga workbook fixture terpisah diperlukan.');
  const readParent = async () => {
    await verifyFixtureFile(send, parent, marker, 'parent', ownerId);
    const raw = await readFixtureReceipt(send, parent);
    const value = decode<Awaited<ReturnType<ContinuityStore['readParent']>>>(raw);
    check(value.seal.ownerId === ownerId && value.seal.journalId === marker && value.seal.fileId === parent &&
      value.seal.ordinal === 0 && value.seal.version === 1024 && value.fenced === true && value.pending === false,
      'Receipt fence fixture tidak sah.');
    return value;
  };
  const initial = await readParent();
  const markerForChild = reserve(initial.seal).marker;
  const readChild = async () => {
    await verifyFixtureFile(send, successor, marker, 'successor', ownerId);
    const seed = decode<VolumeSeal>(await readFixtureReceipt(send, successor));
    check(encodeEqual(seed, initial.seal), 'Seed fixture berbeda.');
    return { fileId: successor, ownerId, privateToOwner: true, ordinal: 1, marker: markerForChild, seed } satisfies Child;
  };
  await readChild();

  // Provisioned successor stays inert until the winner acknowledges the attempt slot.
  // The isolated run tests lock and read-back across three real files without issuing a Drive create.
  let childVisible = false;
  const active = sheetsFixtureControl(send, { fileId: control, journalId: marker, ownerId }, marker);
  const bound = bindHandoffControl(active, { fileId: control, journalId: marker, ownerId }, initial.seal, readParent);
  const empty = await bound.readHandoff(parent);
  check(empty === undefined, 'Kontrol fixture bukan kosong.');
  const coordinator: ContinuityStore = {
    ...bound,
    readParent,
    async findChildren() {
      const handoff = await bound.readHandoff(parent);
      return { complete: true, files: childVisible || handoff?.phase === 'active' ? [await readChild()] : [] };
    },
    async createChild() { childVisible = true; },
    async confirmSeed() { throw Error('Seed fixture diharapkan sudah cocok.'); },
  };

  return {
    run: () => advanceContinuity(coordinator, initial.seal),
    wonAttempt: () => childVisible,
    async verify() {
      const handoff = await bound.readHandoff(parent);
      const after = await readParent();
      const child = await readChild();
      check(handoff?.phase === 'active' && handoff.fileId === child.fileId &&
        encode(after) === encode(initial), 'Readback lintas workbook berbeda.');
      return true;
    },
  };
}
