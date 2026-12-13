import { describe, expect, it } from 'vitest';
import { verifyHostedHandoffs } from '../../engineering/journal-continuity/hosted-successor';
import { reserve } from '../../engineering/journal-continuity/transition';
import { bootstrapHostedControl } from '../../engineering/journal-continuity/hosted-bootstrap';
import { ProofHttpError } from '../../engineering/layout4/sheets-proof/http';
import type { Call, Send } from '../../engineering/layout4/sheets-proof/protocol';
import { encode, hash } from '../../engineering/layout4/wire';

const root = 'dummy-hosted-root-001';
const control = 'dummy-hosted-control-001';
const owner = 'fixture-owner';
const source = { fileId: root, ownerId: owner, sheetId: 0, seal: { fileId: 'dummy-file-' + hash(root), ordinal: 0,
  ownerId: 'dummy-owner-' + hash(owner), journalId: 'dummy-hosted-journal', version: 1024, proof: hash('proof'),
  checkpoint: hash('checkpoint') } };

function provider() {
  const driveFiles: { id: string; appProperties: object }[] = [];
  const ranges = new Map<string, object>();
  const calls: Call[] = [];
  let fault: 'attempt' | 'create' | undefined;
  let allowOwner = true;
  let terminal = true;

  const send: Send = async call => {
    calls.push(call);
    const url = new URL(call.url);
    const endpoint = url.pathname.split('/').at(-1);
    if (call.channel === 'writes') {
      expect(endpoint).toBe(root + ':batchUpdate');
      const [request] = JSON.parse(call.body!).requests;
      expect(Object.keys(request)).toEqual(['addNamedRange']);
      const range = request.addNamedRange.namedRange;
      if (ranges.has(range.namedRangeId)) throw new ProofHttpError(400, 'writes');
      const serverRange = { ...range };
      const { sheetId, startRowIndex, startColumnIndex, ...positive } = range.range;
      expect([sheetId, startRowIndex, startColumnIndex]).toEqual([0, 0, 0]);
      serverRange.range = positive;
      ranges.set(range.namedRangeId, serverRange);
      if (fault === 'attempt' && range.namedRangeId.endsWith('_attempt')) throw Error('attempt ACK lost');
      return { spreadsheetId: root, replies: [{ addNamedRange: { namedRange: serverRange } }] };
    }
    if (call.channel === 'reads') {
      expect(endpoint).toBe(root);
      return { spreadsheetId: root, namedRanges: [...ranges.values()] };
    }
    if (endpoint === 'files' && call.body) {
      const creation = JSON.parse(call.body);
      expect(creation.mimeType).toBe('application/vnd.google-apps.spreadsheet');
      driveFiles.push({ id: control, appProperties: creation.appProperties });
      if (fault === 'create') throw Error('create ACK lost');
      return { id: control };
    }
    if (endpoint === 'files') return { files: driveFiles.map(({ id }) => ({ id })) };
    if (endpoint === 'permissions') return { permissions: [{ id: owner, role: 'owner', type: allowOwner ? 'user' : 'anyone' }] };
    expect(endpoint).toBe(control);
    return { ...driveFiles[0], mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true,
      trashed: false, isAppAuthorized: true };
  };
  const run = () => bootstrapHostedControl(send, source, async () => { if (!terminal) throw Error('Legacy fence lost'); });
  return { driveFiles, ranges, calls, run, setFault(value: typeof fault) { fault = value; },
    share() { allowOwner = false; }, clearFence() { terminal = false; } };
}

describe('bootstrap kontrol pada workbook Hosted terminal', () => {
  it('memilih satu create native dari dua perangkat tanpa menulis guard atau sel jurnal legacy', async () => {
    const fixture = provider();
    await Promise.all([fixture.run(), fixture.run()]);
    expect(await fixture.run()).toEqual({ status: 'active', fileId: control });
    expect(fixture.driveFiles).toHaveLength(1);
    expect(fixture.ranges.size).toBe(3);
    expect(fixture.calls.filter(call => call.channel === 'drive' && call.body)).toHaveLength(1);
  });

  it('menemukan kontrol sesudah ACK Drive hilang tanpa mengirim create kedua', async () => {
    const fixture = provider();
    fixture.setFault('create');
    await expect(fixture.run()).rejects.toThrow('create ACK lost');
    expect(await fixture.run()).toEqual({ status: 'active', fileId: control });
    expect(fixture.driveFiles).toHaveLength(1);
    expect(fixture.calls.filter(call => call.channel === 'drive' && call.body)).toHaveLength(1);
  });

  it('menahan create jika ACK izin percobaan hilang dan pencarian kosong', async () => {
    const fixture = provider();
    fixture.setFault('attempt');
    await expect(fixture.run()).rejects.toThrow('attempt ACK lost');
    expect(await fixture.run()).toEqual({ status: 'waiting' });
    expect(fixture.driveFiles).toHaveLength(0);
  });

  it('menolak akses publik dan perubahan pagar terminal sebelum membuat kontrol', async () => {
    const first = provider();
    first.clearFence();
    await expect(first.run()).rejects.toThrow('Legacy fence lost');
    expect(first.calls).toHaveLength(0);

    const second = provider();
    second.share();
    await expect(second.run()).rejects.toThrow('harus privat');
    expect(second.ranges.size).toBe(2);
    expect(second.driveFiles).toHaveLength(1);
  });
});


it('memeriksa pointer dua penerus dengan satu pembacaan kontrol dan menolak perubahan pointer', async () => {
  const first = { ...reserve(source.seal), fileId: 'dummy-hosted-volume-001', phase: 'active' as const };
  const second = { ...reserve({ ...source.seal, fileId: first.fileId, ordinal: 1, version: 2_048 }),
    fileId: 'dummy-hosted-volume-002', phase: 'active' as const };
  const slots = [first, second].flatMap((witness, index) =>
    ['reserved', 'attempted', 'active'].map((phase, offset) => ({
      metadataId: index * 3 + offset + 1, metadataKey: 'gt2VolumeHandoff', visibility: 'PROJECT', location: { spreadsheet: true },
      metadataValue: encode(phase === 'active' ? witness : { ...reserve(witness.parent), phase }),
    })));
  let reads = 0;
  const send: Send = async call => {
    reads++;
    expect(call.channel).toBe('reads');
    expect(new URL(call.url).searchParams.get('prettyPrint')).toBe('false');
    return { spreadsheetId: control, developerMetadata: slots };
  };
  await verifyHostedHandoffs(send, control, [first, second]);
  expect(reads).toBe(1);
  slots[2].metadataValue = encode({ ...first, fileId: 'dummy-hosted-orphan-003' });
  await expect(verifyHostedHandoffs(send, control, [first, second])).rejects.toThrow('Pointer penerus aktif berubah');
});