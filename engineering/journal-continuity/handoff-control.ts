import { check, encodeEqual } from '../layout4/wire';
import { reserve } from './transition';
import type { ContinuityStore, Handoff, VolumeSeal } from './transition';

type ControlBinding = Readonly<{ fileId: string; journalId: string; ownerId: string }>;
type Slot = Readonly<{ id: number; value: Handoff }>;
type Parent = Awaited<ReturnType<ContinuityStore['readParent']>>;

export interface ControlTransport {
  read(fileId: string, ids: readonly number[]): Promise<{
    binding: ControlBinding;
    privateToOwner: boolean;
    slots: readonly Slot[];
  }>;
  // Create-only, with a spreadsheet-unique ID. Return true only on an acknowledged
  // create and false only on a definite ID conflict. Ambiguous writes must throw.
  insert(fileId: string, slot: Slot): Promise<boolean>;
}

const phases = ['reserved', 'attempted', 'active'] as const;

function slotIds(ordinal: number) {
  check(Number.isInteger(ordinal) && ordinal >= 0 && ordinal <= 715_827_881, 'Ordinal kontrol tidak sah.');
  return phases.map((_, index) => ordinal * 3 + index + 1);
}

// Enrollment must independently pin the control file. The predecessor fence is
// permanent once verified, so the protocol never needs a cross-file transaction.
export function bindHandoffControl(
  transport: ControlTransport,
  binding: ControlBinding,
  parent: VolumeSeal,
  readParent: () => Promise<Parent>,
): Pick<ContinuityStore, 'readHandoff' | 'compareHandoff'> {
  check(binding.fileId !== parent.fileId && binding.journalId === parent.journalId &&
    binding.ownerId === parent.ownerId, 'Kontrol jurnal tidak terikat ke pendahulu.');
  const ids = slotIds(parent.ordinal);
  const marker = reserve(parent).marker;

  const read = async () => {
    const state = await transport.read(binding.fileId, ids);
    check(state.privateToOwner && encodeEqual(state.binding, binding), 'Identitas atau izin workbook kontrol berbeda.');
    const slots = [...state.slots].sort((a, b) => a.id - b.id);
    for (const [index, { id, value }] of slots.entries()) {
      check(id === ids[index] && value.phase === phases[index] &&
        value.marker === marker && encodeEqual(value.parent, parent), 'Rantai kontrol tidak valid.');
      if (value.phase === 'active') {
        check(value.fileId && value.fileId !== parent.fileId && value.fileId !== binding.fileId, 'ID penerus tidak sah.');
      }
    }
    return slots;
  };

  return {
    async readHandoff(fileId) {
      check(fileId === parent.fileId, 'Pendahulu kontrol berbeda.');
      return (await read()).at(-1)?.value;
    },
    async compareHandoff(expected, previous, next) {
      const fence = await readParent();
      check(fence.fenced && !fence.pending && encodeEqual(fence.seal, parent) &&
        encodeEqual(expected, parent), 'Pagar permanen pendahulu belum terverifikasi.');
      const slots = await read();
      const before = slots.at(-1)?.value;
      if (previous === undefined ? before !== undefined : !before || !encodeEqual(before, previous)) return false;
      check(next.phase === phases[slots.length] && next.marker === marker &&
        encodeEqual(next.parent, parent), 'Transisi kontrol tidak sah.');
      if (next.phase === 'active') {
        check(next.fileId && next.fileId !== parent.fileId && next.fileId !== binding.fileId, 'ID penerus tidak sah.');
      }
      return transport.insert(binding.fileId, { id: ids[slots.length], value: next });
    },
  };
}
