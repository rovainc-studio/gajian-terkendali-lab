import { describe, expect, it } from 'vitest';
import { bindHandoffControl } from '../../engineering/journal-continuity/handoff-control';
import type { ControlTransport } from '../../engineering/journal-continuity/handoff-control';
import { reserve } from '../../engineering/journal-continuity/transition';

const seal = { journalId: 'test', ownerId: 'owner', fileId: 'parent', ordinal: 0, version: 1024,
  proof: 'proof', checkpoint: 'checkpoint' };
const binding = { fileId: 'control', ownerId: seal.ownerId, journalId: seal.journalId };
const reservation = reserve(seal);
const reserved = { ...reservation, phase: 'reserved' } as const;
const attempted = { ...reservation, phase: 'attempted' } as const;

function fixture() {
  const state: Awaited<ReturnType<ControlTransport['read']>> = { binding, privateToOwner: true, slots: [] };
  const slots = [...state.slots];
  let loseAck = false;
  let pending = false;
  let otherIdentity = false;
  const transport: ControlTransport = {
    async read() {
      return structuredClone({ ...state, slots, binding: otherIdentity ? { ...binding, fileId: 'other' } : binding });
    },
    async insert(_, slot) {
      if (slots.some(entry => entry.id === slot.id)) return false;
      slots.push(structuredClone(slot));
      if (loseAck) throw Error('ACK lost');
      return true;
    },
  };
  const device = () => bindHandoffControl(transport, binding, seal, async () => ({ seal, fenced: true, pending }));
  return { device, slots, loseAck: () => { loseAck = true; }, setPending: () => { pending = true; },
    swapIdentity: () => { otherIdentity = true; } };
}

describe('kontrol rollover terikat workbook', () => {
  it('memilih satu reservasi dan satu izin create dari dua perangkat', async () => {
    const shared = fixture();
    const a = shared.device();
    const b = shared.device();
    expect((await Promise.all([a.compareHandoff(seal, undefined, reserved),
      b.compareHandoff(seal, undefined, reserved)])).sort()).toEqual([false, true]);
    expect((await Promise.all([a.compareHandoff(seal, reserved, attempted),
      b.compareHandoff(seal, reserved, attempted)])).sort()).toEqual([false, true]);
    const active = { ...reservation, phase: 'active', fileId: 'child' } as const;
    expect(await a.compareHandoff(seal, attempted, active)).toBe(true);
    expect(await b.readHandoff(seal.fileId)).toEqual(active);
    expect(shared.slots).toHaveLength(3);
  });

  it('membaca percobaan tercatat setelah ACK hilang tanpa izin create kedua', async () => {
    const shared = fixture();
    await shared.device().compareHandoff(seal, undefined, reserved);
    shared.loseAck();
    await expect(shared.device().compareHandoff(seal, reserved, attempted)).rejects.toThrow('ACK lost');
    expect(await shared.device().readHandoff(seal.fileId)).toEqual(attempted);
    expect(await shared.device().compareHandoff(seal, reserved, attempted)).toBe(false);
    expect(shared.slots).toHaveLength(2);
  });

  it('menolak fence pending, control ditukar dan slot yang dilompati', async () => {
    const shared = fixture();
    const device = shared.device();
    await expect(device.compareHandoff(seal, undefined, attempted)).rejects.toThrow('Transisi');
    shared.setPending();
    await expect(device.compareHandoff(seal, undefined, reserved)).rejects.toThrow('Pagar');
    shared.swapIdentity();
    await expect(device.readHandoff(seal.fileId)).rejects.toThrow('Identitas');
    expect(shared.slots).toHaveLength(0);
  });
});
