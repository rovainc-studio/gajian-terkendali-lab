import { describe, expect, it } from 'vitest';
import { prepareCrossWorkbookProbe } from '../../engineering/journal-continuity/google-actual/cross-workbook';
import { ProofHttpError } from '../../engineering/layout4/sheets-proof/http';
import type { Send } from '../../engineering/layout4/sheets-proof/protocol';
import { encode } from '../../engineering/layout4/wire';

const fixture = { marker: 'a2304c70-2d88-4280-99e8-90d340294e04', parent: 'fixture-parent-12345',
  control: 'fixture-control-12345', successor: 'fixture-successor-12345' };
const owner = 'fixture-owner';
const seal = { journalId: fixture.marker, ownerId: owner, fileId: fixture.parent, ordinal: 0, version: 1024,
  proof: 'fixture-proof', checkpoint: 'fixture-checkpoint' };
const receipts = {
  [fixture.parent]: encode({ seal, fenced: true, pending: false }),
  [fixture.successor]: encode(seal),
};
const parts = new Map([[fixture.parent, 'parent'], [fixture.control, 'control'], [fixture.successor, 'successor']]);

function fake() {
  const metadata = new Map<number, unknown>();
  const writes: string[] = [];
  let marker = fixture.marker;
  const send: Send = async call => {
    const path = new URL(call.url).pathname.split('/');
    if (call.channel === 'drive' && path.at(-1) === 'permissions') {
      return { permissions: [{ id: owner, type: 'user', role: 'owner' }] };
    }
    const id = path.at(-1)?.split(':')[0] ?? '';
    if (call.channel === 'drive') {
      return { id, mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, trashed: false,
        isAppAuthorized: true, appProperties: { gt2Continuity: marker, gt2FixturePart: parts.get(id) } };
    }
    if (call.channel === 'writes') {
      writes.push(id);
      const item = JSON.parse(call.body!).requests[0].createDeveloperMetadata.developerMetadata;
      if (metadata.has(item.metadataId)) throw new ProofHttpError(400, 'writes');
      metadata.set(item.metadataId, item);
      return {};
    }
    if (id === fixture.control) return { spreadsheetId: id, developerMetadata: [...metadata.values()] };
    return { spreadsheetId: id, sheets: [{ data: [{ rowData: [{ values: [{ userEnteredValue: {
      stringValue: receipts[id],
    } }] }] }] }] };
  };
  return { send, writes, metadata, changeMarker: () => { marker = 'other-marker'; } };
}

describe('probe Google lintas workbook dengan transport tiruan', () => {
  it('memilih satu pemenang dan hanya menulis file kontrol', async () => {
    const google = fake();
    const a = await prepareCrossWorkbookProbe(google.send, owner, fixture);
    const b = await prepareCrossWorkbookProbe(google.send, owner, fixture);
    await Promise.all([a.run(), b.run()]);
    expect([a.wonAttempt(), b.wonAttempt()].filter(Boolean)).toHaveLength(1);
    expect([...google.metadata.keys()]).toEqual([1, 2, 3]);
    expect(new Set(google.writes)).toEqual(new Set([fixture.control]));
    expect(await a.verify()).toBe(true);
    expect(await b.verify()).toBe(true);
  });

  it('memulihkan pointer tiga workbook saat ACK slot aktif hilang tanpa mengulang batch', async () => {
    const google = fake();
    const interrupted: Send = async call => {
      const response = await google.send(call);
      if (call.channel === 'writes' &&
        JSON.parse(call.body!).requests[0].createDeveloperMetadata.developerMetadata.metadataId === 3) {
        throw Error('ACK slot aktif hilang');
      }
      return response;
    };
    const a = await prepareCrossWorkbookProbe(interrupted, owner, fixture);
    const b = await prepareCrossWorkbookProbe(google.send, owner, fixture);
    await expect(a.run()).rejects.toThrow('ACK slot aktif hilang');
    expect(a.wonAttempt()).toBe(true);
    expect(await a.verify()).toBe(true);
    expect(await b.verify()).toBe(true);
    expect(google.writes).toEqual([fixture.control, fixture.control, fixture.control]);
  });

  it('menolak marker yang tidak terikat sebelum tulis', async () => {
    const google = fake();
    google.changeMarker();
    await expect(prepareCrossWorkbookProbe(google.send, owner, fixture)).rejects.toThrow('di luar fixture');
    expect(google.writes).toEqual([]);
  });
});
