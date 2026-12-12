import { describe, expect, it, vi } from 'vitest';
import { Layout4, MemoryDevice, verifyArchive } from '../../engineering/layout4/client';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { ProofHttp, ProofHttpResponseTooLarge } from '../../engineering/layout4/sheets-proof/http';
import * as protocol from '../../engineering/layout4/sheets-proof/protocol';
import { CAP, appProperties, batchCall, fileCreate, findHostedWorkbook, maxVersion, metadataGuard, ownerBinding, readRequest, topology } from '../../engineering/layout4/sheets-proof/protocol';
import { clock, expense, income, opening } from './fixtures';
import { FILE, OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import type { State } from '../../engineering/layout4/finance';
import type { LocalState } from '../../engineering/layout4/client';
import { DENSE_COLUMNS, DENSE_ROWS, denseOffsets } from '../../engineering/layout4/sheets-grid';
import { LIMIT, bytes, decode } from '../../engineering/layout4/wire';

async function paired(provider: SheetsProvider, beforeWrite?: () => Promise<void>) {
  const initial = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, beforeWrite);
  const client = new Layout4(initial.workbook, new MemoryDevice(), clock);
  await client.pair(initial.invitation.witness);
  return { ...initial, client };
}

type Client = Layout4<RestProofWorkbook>;
const draft = (client: Client, id: string, amount = '200') => ({ ...client.stamp(id), kind: 'post' as const, payload: expense(amount) });
const writes = (provider: SheetsProvider) => provider.calls.filter(call => call.channel === 'writes');
const amount = (n: number) => String(980000 - n);

describe('Layout 4 Sheets dummy transport with a provider-shaped mock', () => {
  it('checks exact Drive and Sheets request shapes and reuses the financial projection', async () => {
    const provider = new SheetsProvider();
    const { client } = await paired(provider);
    const result = await client.commit(draft(client, 'dummy-one'));
    expect(result.projection).toMatchObject({ tracked: amount(223), difference: '0', count: 1 });
    expect([...provider.guards.keys()]).toEqual([1, 2]);
    expect(writes(provider)).toHaveLength(2);
  });

  it('exports the final allowed head and refuses another mutation before sending or saving pending', async () => {
    // Exercise the physical fixture at its format limit independently of a run's HTTP call budget.
    const provider = new SheetsProvider();
    const { client, workbook } = await paired(provider);
    for (let version = 1; version <= 64; version++) {
      await client.commit(draft(client, 'limit-' + version, '1'));
    }
    const witness = client.witness();
    expect(witness.head.version).toBe(64);
    expect(writes(provider)).toHaveLength(65);

    const beforeLimit = client.device.read();
    await expect(client.commit(draft(client, 'over-limit', '1'))).rejects.toThrow(/Batas 64 mutasi/);
    expect(client.device.read()).toEqual(beforeLimit);
    expect(writes(provider)).toHaveLength(65);

    const beforeExport = provider.calls.length;
    const archive = await client.exportArchive();
    const exportCalls = provider.calls.slice(beforeExport);
    expect(exportCalls.filter(call => call.channel === 'drive')).toHaveLength(3);
    expect(exportCalls.filter(call => call.channel === 'reads')).toHaveLength(11);
    expect(exportCalls.filter(call => call.channel === 'writes')).toHaveLength(0);
    expect(verifyArchive(workbook.binding, archive, witness).projection).toMatchObject({
      tracked: amount(64 * 24), difference: '0', count: 64,
    });
  });

  it('adopts a private Hosted workbook on a fresh browser and preserves atomic conflict and ACK behavior', async () => {
    class HostedDevice extends MemoryDevice {
      async adoptOwnedHead(revision: number, next: LocalState) { return this.compareAndSet(revision, next); }
    }
    const provider = new SheetsProvider('hosted-alpha');
    const build = (book: RestProofWorkbook) => new Layout4(book, new HostedDevice(), clock);
    expect(await findHostedWorkbook(provider.send, RUN)).toBeUndefined();
    const { workbook } = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, 'hosted-alpha');
    const a = build(workbook);
    await a.adoptOwnedWorkbook();
    const beforeReopen = provider.calls.length;
    expect(await a.adoptOwnedWorkbook()).toBe('current');
    expect(provider.calls.slice(beforeReopen).filter(call => call.channel === 'reads')).toHaveLength(1);
    expect(await findHostedWorkbook(provider.send, RUN)).toBe(FILE);
    const b = build(await RestProofWorkbook.openHosted(FILE, RUN, provider.send, OWNER));
    await b.adoptOwnedWorkbook();
    expect(await b.open()).toMatchObject({ tracked: '980000', difference: '0' });

    provider.refuseBeforeApply = true;
    await expect(b.commit(draft(b, 'competing-debit'))).rejects.toThrow(/not applied/);
    await a.commit(draft(a, 'winning-debit'));
    expect(await b.adoptOwnedWorkbook()).toBe('conflict');
    expect(b.device.read().state?.pending).toBeUndefined();
    expect(b.witness()).toEqual(a.witness());

    const beforeHistoryReuse = provider.calls.length;
    const histories: string[][] = [];
    expect(await b.adoptOwnedWorkbook(({ proofDigest, records }) => {
      expect(proofDigest).toBe(b.witness().digest);
      histories.push(records.map(record => record.intent.id));
    })).toBe('current');
    expect(histories).toEqual([['winning-debit']]);
    const reopened = provider.calls.slice(beforeHistoryReuse);
    expect(reopened.filter(call => call.channel === 'reads')).toHaveLength(1);
    expect(reopened.filter(call => call.channel === 'drive')).toHaveLength(3);
    expect(reopened.some(call => call.channel === 'writes')).toBe(false);

    provider.failAck = true;
    await expect(a.commit(draft(a, 'lost-ack'))).rejects.toThrow(/applied and response lost/);
    const writeCount = writes(provider).length;
    expect(await a.adoptOwnedWorkbook()).toBe('confirmed');
    expect(writes(provider)).toHaveLength(writeCount);
    expect(await a.open()).toMatchObject({ tracked: '979554', difference: '0' });
    for (let version = 3; version <= 65; version++) await a.commit(draft(a, 'daily-' + version, '1'));
    expect(await b.adoptOwnedWorkbook()).toBe('current');
    expect(b.witness().head.version).toBe(65);
    const beforeExport = provider.calls.length;
    const archive = await b.exportArchive();
    expect(provider.calls.slice(beforeExport).filter(call => call.channel === 'reads')).toHaveLength(7);
    expect(verifyArchive(workbook.binding, archive, a.witness()).projection.difference).toBe('0');

    let oversized = false;
    let reads = 0;
    const limited = async (call: Parameters<typeof provider.send>[0]) => {
      const response = await provider.send(call);
      if (call.channel === 'reads' && ++reads === 2) {
        oversized = true;
        throw new ProofHttpResponseTooLarge();
      }
      return response;
    };
    const fallback = await RestProofWorkbook.openHosted(FILE, RUN, limited, OWNER);
    reads = 0;
    const beforeFallback = provider.calls.length;
    expect(await fallback.exportRaw()).toBe(archive);
    expect(oversized).toBe(true);
    expect(provider.calls.slice(beforeFallback).filter(call => call.channel === 'reads')).toHaveLength(12);
    expect(provider.calls.slice(beforeFallback).filter(call => call.channel === 'writes')).toHaveLength(0);
    expect(maxVersion('hosted-alpha')).toBe(1024);
    expect(() => metadataGuard(1024, 'hosted-alpha')).not.toThrow();
    expect(() => metadataGuard(1025, 'hosted-alpha')).toThrow(/1024/);

    provider.permissions = { permissions: [{ id: provider.principal, type: 'user', role: 'owner' },
      { id: 'someone-else', type: 'user', role: 'writer' }] };
    await expect(b.adoptOwnedWorkbook()).rejects.toThrow(/privat/);
    await expect(RestProofWorkbook.openHosted(FILE, RUN, provider.send, OWNER)).rejects.toThrow(/privat/);
  });

  it('fails closed when Hosted Drive listing is incomplete or finds duplicate files', async () => {
    await expect(findHostedWorkbook(async () => ({ incompleteSearch: true, files: [] }), RUN)).rejects.toThrow(/belum lengkap/);
    await expect(findHostedWorkbook(async () => ({ files: [{ id: FILE }, { id: FILE }] }), RUN)).rejects.toThrow(/lebih dari satu/);
  });

  it('identifies each incompatible Sheets response without accepting absent ranges or guards', () => {
    const { ranges } = readRequest(FILE, 17, ['proof', 'setup']);
    const props = { sheetId: 17, title: protocol.TITLE, sheetType: 'GRID', gridProperties: { rowCount: DENSE_ROWS, columnCount: DENSE_COLUMNS } };
    const data = [{ startColumn: 6 }, { startColumn: 1, rowData: [{ values: [{ userEnteredValue: { stringValue: 'proof' } }] }] }];
    const book = { spreadsheetId: FILE, sheets: [{ properties: props, data }], developerMetadata: [] };
    expect(protocol.decodeGrid(FILE, 17, ranges, book).cells).toEqual(new Map([[6, null], [1, 'proof']]));
    const sheet = (properties: object) => ({ ...book, sheets: [{ properties, data }] });
    const cases = [
      [{ ...book, spreadsheetId: 'other' }, 'GT2-BOOK', undefined],
      [{ ...book, sheets: [] }, 'GT2-TAB', 'JUMLAH'],
      [sheet({ ...props, sheetId: 0 }), 'GT2-TAB', 'ID'],
      [sheet({ ...props, title: 'Sheet1' }), 'GT2-TAB', 'NAMA'],
      [sheet({ ...props, sheetType: 'OBJECT' }), 'GT2-TAB', 'TIPE'],
      [sheet({ ...props, gridProperties: { rowCount: DENSE_ROWS + 1, columnCount: DENSE_COLUMNS } }), 'GT2-SIZE', 'BARIS'],
      [sheet({ ...props, gridProperties: { rowCount: DENSE_ROWS, columnCount: DENSE_COLUMNS + 1 } }), 'GT2-SIZE', 'KOLOM'],
      [{ ...book, developerMetadata: undefined }, 'GT2-GUARD', 'RESPONS'],
      [{ ...book, sheets: [{ properties: props, data: [data[1]] }] }, 'GT2-RANGE', 'JUMLAH'],
      [{ ...book, sheets: [{ properties: props, data: [data[1], data[1]] }] }, 'GT2-RANGE', 'POSISI'],
    ] as const;
    for (const [response, code, detail] of cases) {
      expect(() => protocol.decodeGrid(FILE, 17, ranges, response)).toThrow(expect.objectContaining({ code, detail }));
    }
    expect(() => protocol.verifyGuards([], 0, 'hosted-alpha')).toThrow(expect.objectContaining({ code: 'GT2-GUARD', detail: 'JUMLAH' }));
  });

  it('reuses the authenticated Drive principal for cold reads and verifies it again before adoption', async () => {
    class HostedDevice extends MemoryDevice {
      async adoptOwnedHead(revision: number, next: LocalState) { return this.compareAndSet(revision, next); }
    }
    const provider = new SheetsProvider('hosted-alpha');
    await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, 'hosted-alpha');
    const authenticated = await protocol.googleOwner(provider.send);
    const start = provider.calls.length;
    const book = await RestProofWorkbook.openHosted(FILE, RUN, provider.send, OWNER, authenticated);
    const client = new Layout4(book, new HostedDevice(), clock);
    await expect(client.adoptOwnedWorkbook()).resolves.toBe('current');
    const reads = provider.calls.slice(start).filter(call => call.channel === 'drive');
    expect(reads.filter(call => call.url.includes('/about?'))).toHaveLength(1);
    expect(reads.filter(call => call.url.includes('/permissions?'))).toHaveLength(3);
    expect(reads.filter(call => call.url.includes('/files/' + FILE + '?'))).toHaveLength(3);

    const next = new Layout4(book, new HostedDevice(), clock);
    provider.changeRead = () => { provider.email = 'different@example.invalid'; };
    await expect(next.adoptOwnedWorkbook()).rejects.toThrow(/Akun Google berbeda/);
    expect(next.device.read().state).toBeUndefined();
  });

  it('continues the same Hosted workbook past 512 and verifies the full journal at 1024', async () => {
    const provider = new SheetsProvider('hosted-alpha');
    class OwnedDevice extends MemoryDevice {
      async adoptOwnedHead(revision: number, next: LocalState) { return this.compareAndSet(revision, next); }
    }
    let largestRead = 0, largestWrite = 0, forceHistoryFallback = false;
    const send: typeof provider.send = async call => {
      const response = await provider.send(call);
      if (call.channel === 'writes') largestWrite = Math.max(largestWrite, bytes(call.body!));
      if (call.channel === 'reads') {
        const size = bytes(JSON.stringify(response));
        if (forceHistoryFallback || size > LIMIT.routineBytes) {
          forceHistoryFallback = false;
          throw new ProofHttpResponseTooLarge();
        }
        largestRead = Math.max(largestRead, size);
      }
      return response;
    };
    const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, send, OWNER,
      undefined, undefined, 'hosted-alpha');
    const device = new OwnedDevice();
    const writer = new Layout4(workbook, device, clock);
    await writer.pair(invitation.witness);
    await writer.commit({ ...writer.stamp('payday'), kind: 'cycle', payload: { day: 1, estimate: null } });
    await writer.commit({ ...writer.stamp('salary'), kind: 'post', payload: income('10000', '2026-12-01') });
    await writer.commit({ ...writer.stamp('plan'), kind: 'budget', payload: {
      start: '2026-12-01', preset: '50/30/20', basis: { origin: 'salary', salary: '10000', extra: '0', total: '10000' },
      shares: ['5000', '3000', '2000'], includeExtra: false, overageAcknowledged: false,
    } });
    await writer.commit({ ...writer.stamp('loan'), kind: 'debt-open', payload: {
      label: 'Utang fiktif', obligation: '1000', dueOn: '2026-12-30',
    } });
    for (let version = 5; version <= 512; version++) await writer.commit(draft(writer, 'daily-' + version, '1'));

    const hosted = await RestProofWorkbook.openHosted(FILE, RUN, send, OWNER);
    const continued = new Layout4(hosted, device, clock);
    expect(await continued.adoptOwnedWorkbook()).toBe('current');
    expect(continued.witness().head.version).toBe(512);

    provider.failAck = true;
    await expect(continued.commit({ ...continued.stamp('installment'), kind: 'debt-pay', payload: {
      debtId: 'loan', account: 'ops', date: '2026-12-01', observedDebit: '110',
      split: { principal: '100', interest: '10', admin: '0', penalty: '0' },
    } })).rejects.toThrow(/applied and response lost/);
    const afterAck = writes(provider).length;
    const restarted = new Layout4(await RestProofWorkbook.openHosted(FILE, RUN, send, OWNER), device, clock);
    expect(await restarted.adoptOwnedWorkbook()).toBe('confirmed');
    expect(restarted.witness().head.version).toBe(513);
    expect(writes(provider)).toHaveLength(afterAck);

    const reviewed = await restarted.review('daily-5');
    expect(reviewed.version).toBe(5);
    expect(restarted.witness().head.active.first).toBeGreaterThan(reviewed.version);
    await restarted.commit({ ...restarted.stamp('correct-old'), kind: 'correct', payload: {
      target: reviewed, replacement: expense('10'), reason: 'Bukti fiktif',
    } });
    for (let version = 515; version <= 1024; version++) await restarted.commit(draft(restarted, 'daily-' + version, '1'));

    const witness = restarted.witness();
    expect(witness.head.version).toBe(1024);
    const beforeRead = writes(provider).length;
    const checkpoint = device.read();
    await expect(restarted.commit(draft(restarted, 'blocked-1025'))).rejects.toThrow(/1024/);
    expect(device.read()).toEqual(checkpoint);

    const reopened = new Layout4(await RestProofWorkbook.openHosted(FILE, RUN, send, OWNER), new OwnedDevice(), clock);
    expect(await reopened.adoptOwnedWorkbook()).toBe('current');
    expect(reopened.witness()).toEqual(witness);
    forceHistoryFallback = true;
    const versions: number[] = [];
    for await (const page of reopened.historySegments()) {
      expect(page.proofDigest).toBe(witness.digest);
      versions.unshift(...page.records.map(row => row.version));
    }
    expect(forceHistoryFallback).toBe(false);
    expect(versions).toEqual(Array.from({ length: 1024 }, (_, index) => index + 1));
    const replay = verifyArchive(hosted.binding, await reopened.exportArchive(), witness);
    expect(replay.projection).toMatchObject({ tracked: '965449', operational: '885449', savings: '80000', difference: '0' });
    expect(decode<State>(replay.checkpoint).pilot).toMatchObject({
      debts: [{ principalPaid: '100' }], financingCosts: '10', budgets: [{ shares: ['5000', '3000', '2000'] }],
    });
    expect(writes(provider)).toHaveLength(beforeRead);
    expect(largestRead).toBeLessThanOrEqual(LIMIT.routineBytes);
    expect(largestWrite).toBeLessThanOrEqual(LIMIT.batchBytes);
    provider.guards.delete(1025);
    await expect(reopened.exportArchive()).rejects.toThrow(/Jumlah guard/);
    console.log(JSON.stringify({ head: witness.head.version, largestRead, largestWrite, fixtureBatches: beforeRead }));
  }, 180_000);

  it('bounds the pilot history at 512 versions and verifies each segment from the independently supplied head', async () => {
    const provider = new SheetsProvider('pilot-fixture');
    let largestRead = 0;
    let largestWrite = 0;
    const send: typeof provider.send = async call => {
      const result = await provider.send(call);
      if (call.channel === 'reads') largestRead = Math.max(largestRead, bytes(JSON.stringify(result)));
      if (call.channel === 'writes') largestWrite = Math.max(largestWrite, bytes(call.body!));
      return result;
    };
    const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, send, OWNER,
      undefined, undefined, 'pilot-fixture');
    const writer = new Layout4(workbook, new MemoryDevice(), clock);
    await writer.pair(invitation.witness);
    for (let version = 1; version <= 511; version++) {
      const beforeWrite = provider.calls.length;
      await writer.commit(draft(writer, 'pilot-' + version, String(version % 17 + 1)));
      expect(provider.calls.slice(beforeWrite).map(call => call.channel)).toEqual(['reads', 'writes', 'reads']);
    }
    const earlier = writer.historySegments();
    await earlier.next();
    await writer.commit(draft(writer, 'pilot-512', '3'));
    await expect(earlier.next()).rejects.toThrow(/Checkpoint berubah/);
    const witness = writer.witness();
    expect(witness.head.version).toBe(512);
    expect(witness.head.active.segment).toBeGreaterThanOrEqual(2);
    const beforeLimit = writer.device.read();
    await expect(writer.commit(draft(writer, 'pilot-513'))).rejects.toThrow(/Batas 512 mutasi/);
    expect(writer.device.read()).toEqual(beforeLimit);
    expect(writes(provider)).toHaveLength(513);

    await expect(RestProofWorkbook.join({ ...invitation, witness }, send, OWNER)).rejects.toThrow(/dummy/);
    const joined = await RestProofWorkbook.join({ ...invitation, witness }, send, OWNER,
      undefined, 'pilot-fixture');
    const replacement = new Layout4(joined, new MemoryDevice(), clock);
    const totalDebit = Array.from({ length: 511 }, (_, i) => (i + 1) % 17 + 24).reduce((sum, debit) => sum + debit, 26);
    expect(await replacement.pair(witness)).toMatchObject({ count: 512, tracked: amount(totalDebit), difference: '0' });
    const visited: number[] = [];
    let reads = 0;
    const beforeHistory = provider.calls.length;
    for await (const page of replacement.historySegments()) {
      reads++;
      visited.unshift(...page.records.map(row => row.version));
    }
    expect(visited).toEqual(Array.from({ length: 512 }, (_, index) => index + 1));
    expect(reads).toBe(witness.head.active.segment + 1);
    expect(provider.calls.slice(beforeHistory).filter(call => call.channel === 'reads')).toHaveLength(reads);

    const [offset] = denseOffsets(['record/1']);
    const saved = provider.cells.get(offset)!;
    provider.tamper('record/1', { userEnteredValue: { stringValue: 'changed record' } });
    const damaged = replacement.historySegments();
    for (let i = 0; i < reads - 1; i++) expect((await damaged.next()).done).toBe(false);
    await expect(damaged.next()).rejects.toThrow(/Segmen histori hilang atau berubah/);
    provider.tamper('record/1', saved);
    const archive = await replacement.exportArchive();
    expect(verifyArchive(joined.binding, archive, witness).projection)
      .toMatchObject({ count: 512, difference: '0', tracked: amount(totalDebit) });
    expect(writes(provider)).toHaveLength(513);
    expect(largestRead).toBeLessThanOrEqual(LIMIT.routineBytes);
    expect(largestWrite).toBeLessThanOrEqual(LIMIT.batchBytes);
  }, 60000);

  it('checks the approved account before any workbook is created', async () => {
    const provider = new SheetsProvider();
    provider.email = 'other@example.invalid';
    await expect(RestProofWorkbook.create(RUN, opening, provider.send, OWNER)).rejects.toThrow(/akun uji/);
    expect(provider.calls.map(call => new URL(call.url).pathname)).toEqual(['/drive/v3/about']);
  });

  it('rejects a non-owner profile, visible sharing, incomplete permission pages, and forged application provenance', async () => {
    const provider = new SheetsProvider();
    await paired(provider);
    const ownerPermission = provider.permissions;
    provider.principal = 'other-user';
    await expect(ownerBinding(provider.send, FILE, RUN, OWNER)).rejects.toThrow(/satu pemilik/);
    provider.principal = 'fictional-owner-permission';
    for (const invalid of [
      { nextPageToken: 'unseen', ...ownerPermission as object },
      { permissions: [{ id: provider.principal, type: 'user', role: 'owner', view: 'published' }] },
      { permissions: [{ id: provider.principal, type: 'user', role: 'owner' }, { type: 'anyone', role: 'reader' }] },
    ]) {
      provider.permissions = invalid;
      await expect(ownerBinding(provider.send, FILE, RUN, OWNER)).rejects.toThrow(/satu pemilik/);
    }
    provider.permissions = ownerPermission;
    provider.identity.isAppAuthorized = false;
    await expect(ownerBinding(provider.send, FILE, RUN, OWNER)).rejects.toThrow(/diotorisasi/);
    provider.identity.isAppAuthorized = true;
    provider.identity.appProperties = { ...appProperties(RUN), gt2Harness: 'forged' };
    await expect(ownerBinding(provider.send, FILE, RUN, OWNER)).rejects.toThrow(/diotorisasi/);
    expect(writes(provider)).toHaveLength(1);
  });

  it('rejects tempting calculated values, duplicate range offsets, and missing metadata before a write', async () => {
    const provider = new SheetsProvider();
    const { client } = await paired(provider);
    provider.changeRead = result => { result.sheets[0].data[0] = result.sheets[0].data[1]; };
    await expect(client.open()).rejects.toThrow(/dua kali/);
    provider.changeRead = undefined;
    provider.guards.get(1)!.visibility = 'DOCUMENT';
    await expect(client.open()).rejects.toThrow(/guard PROJECT/);
    provider.guards.get(1)!.visibility = 'PROJECT';
    for (const userEnteredValue of [{ formulaValue: '="dummy"' }, { numberValue: 1 }]) {
      provider.tamper('proof', { userEnteredValue });
      await expect(client.commit(draft(client, 'blocked'))).rejects.toThrow();
    }
    expect(writes(provider)).toHaveLength(1);
  });

  it('releases two different candidates from the same head and retains only the accepted one', async () => {
    const provider = new SheetsProvider();
    let staged = 0;
    let release!: () => void;
    let ready!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const both = new Promise<void>(resolve => { ready = resolve; });
    const wait = () => {
      if (++staged === 2) ready();
      return gate;
    };
    const { client: a, invitation } = await paired(provider, wait);
    const wb = await RestProofWorkbook.join(invitation, provider.send, OWNER, wait);
    const b = new Layout4(wb, new MemoryDevice(), clock);
    await b.pair(invitation.witness);
    const outcomes = Promise.allSettled([a.commit(draft(a, 'candidate-a', '1100')), b.commit(draft(b, 'candidate-b', '1300'))]);
    await both;
    expect(writes(provider)).toHaveLength(1);
    expect(a.device.read().state?.pending).not.toEqual(b.device.read().state?.pending);
    release();
    const [first, second] = await outcomes;
    expect([first.status, second.status].sort()).toEqual(['fulfilled', 'rejected']);
    const [winner, loser] = first.status === 'fulfilled' ? [a, b] : [b, a];
    const expected = first.status === 'fulfilled' ? 1123 : 1323;
    expect(await winner.open()).toMatchObject({ tracked: amount(expected), difference: '0', count: 1 });
    const accepted = writes(provider).length;
    await expect(loser.retry()).rejects.toThrow();
    expect(writes(provider)).toHaveLength(accepted);
    expect(loser.device.read().state?.pending).toBeTruthy();
    expect([...provider.guards.keys()]).toEqual([1, 2]);
  });

  it('resends byte-identical staged JSON on verified old head and recovers a lost provider ACK by readback', async () => {
    const provider = new SheetsProvider();
    const { client } = await paired(provider);
    await expect(client.commit(draft(client, 'before-send'), 'before')).rejects.toThrow(/Simulasi/);
    expect(writes(provider)).toHaveLength(1);
    const pending = client.device.read().state?.pending;
    await expect(client.retry('after')).rejects.toThrow(/Simulasi/);
    expect(client.device.read().state?.pending).toBe(pending);
    const transmitted = writes(provider).at(-1)?.body;
    await client.retry();
    expect(writes(provider).filter(call => call.body === transmitted)).toHaveLength(1);
    provider.refuseBeforeApply = true;
    await expect(client.commit(draft(client, 'no-ack-no-apply'))).rejects.toThrow(/not applied/);
    const firstAttempt = writes(provider).at(-1)?.body;
    await client.retry();
    expect(writes(provider).at(-1)?.body).toBe(firstAttempt);
    expect(writes(provider).filter(call => call.body === firstAttempt)).toHaveLength(2);
    provider.failAck = true;
    await expect(client.commit(draft(client, 'lost-ack'))).rejects.toThrow(/response lost/);
    expect(client.device.read().state?.proof.head.version).toBe(2);
    await client.retry();
    expect(writes(provider)).toHaveLength(5);
    expect(await client.open()).toMatchObject({ tracked: amount(669), difference: '0', count: 3 });
    await expect(client.commit(draft(client, 'lost-ack'))).rejects.toThrow(/sudah dipakai/);
    expect(writes(provider)).toHaveLength(5);
  });

  it('halts a staged retry if physical current data was changed and detects partial atomic rejection', async () => {
    const provider = new SheetsProvider();
    const { client, workbook } = await paired(provider);
    expect(await workbook.proveAtomicRejection()).toBe(400);
    provider.violateAtomicity = true;
    await expect(workbook.proveAtomicRejection()).rejects.toThrow(/sel fixture/);
    const before = writes(provider).length;
    await expect(client.commit(draft(client, 'pending-physical'), 'before')).rejects.toThrow(/Simulasi/);
    provider.tamper('checkpoint', { userEnteredValue: { stringValue: 'altered' } });
    await expect(client.retry()).rejects.toThrow();
    expect(writes(provider)).toHaveLength(before);
  });

  it('downloads bounded archive ranges and verifies replay against a separately held witness', async () => {
    const provider = new SheetsProvider();
    const { client, workbook, invitation } = await paired(provider);
    for (let n = 1; n <= 9; n++) await client.commit(draft(client, 'archive-' + n));
    const independent = client.witness();
    const archive = await client.exportArchive();
    expect(verifyArchive(workbook.binding, archive, independent)).toBeDefined();
    expect(() => verifyArchive(workbook.binding, archive, invitation.witness)).toThrow(/head/);
    provider.tamper('record/1', { userEnteredValue: { stringValue: 'tamper' } });
    await expect(client.exportArchive()).rejects.toThrow();
  });
});

describe('Proof HTTP limits using an injected fetch', () => {
  it('identifies an oversized successful response without retrying the request', async () => {
    const payload = JSON.stringify({ notes: 'a'.repeat(LIMIT.routineBytes) });
    const fetcher = vi.fn<typeof fetch>(async () => new Response(payload, { status: 200 }));
    const now = Date.now();
    const http = new ProofHttp({ token: 'mock-token', expiresAt: now + 10000 }, now + 10000,
      new AbortController().signal, fetcher);
    await expect(http.send(topology(FILE))).rejects.toBeInstanceOf(ProofHttpResponseTooLarge);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  function environment(statuses: number[], retryAfter?: string, lifetime = 1_000_000) {
    let now = 0;
    const sleep = vi.fn(async (ms: number) => { now += ms; });
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{}', { status: statuses.shift() ?? 200,
      headers: retryAfter ? { 'Retry-After': retryAfter } : {} }));
    const http = new ProofHttp({ token: 'mock-token', expiresAt: lifetime }, lifetime, new AbortController().signal, fetcher, () => now, sleep);
    return { http, fetcher, sleep };
  }

  it.each([401, 403])('stops the profile on HTTP %i with no subsequent network call', async status => {
    const { http, fetcher } = environment([status, 200]);
    await expect(http.send(topology(FILE))).rejects.toMatchObject({ status });
    await expect(http.send(topology(FILE))).rejects.toThrow(/otorisasi/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('uses bounded paced retries for read-only POST and never retries an HTTP write or Drive create', async () => {
    const { http, fetcher, sleep } = environment([429, 429, 200, 429, 429], '1');
    const filteredRead = readRequest(FILE, 0, ['proof']).call;
    await expect(http.send(filteredRead)).resolves.toEqual({});
    expect(sleep.mock.calls).toEqual([[2100], [2100]]);
    expect(http.counts.reads).toBe(3);
    await expect(http.send(batchCall(FILE, []))).rejects.toMatchObject({ status: 429 });
    await expect(http.send(fileCreate(RUN))).rejects.toMatchObject({ status: 429 });
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  });

  it('does not exceed retry count, aborts long backoff or deadline, and blocks endpoint mismatch', async () => {
    const fast = environment([429, 429, 429, 200]);
    await expect(fast.http.send(topology(FILE))).rejects.toMatchObject({ status: 429 });
    expect(fast.fetcher).toHaveBeenCalledTimes(3);
    const slow = environment([429, 200], '6');
    await expect(slow.http.send(topology(FILE))).rejects.toMatchObject({ status: 429 });
    await expect(slow.http.send({ ...topology(FILE), url: 'https://example.com/sheets' })).rejects.toThrow(/daftar izin/);
    expect(slow.fetcher).toHaveBeenCalledTimes(1);
    const short = environment([429, 200], '1', 2000);
    await expect(short.http.send(topology(FILE))).rejects.toThrow(/berakhir/);
    expect(short.fetcher).toHaveBeenCalledTimes(1);
  });

  it('counts requests including retries and stops at the per-profile budget', async () => {
    const { http, fetcher } = environment([]);
    for (let n = 0; n < CAP.drive; n++) await http.send(fileCreate(RUN));
    await expect(http.send(fileCreate(RUN))).rejects.toThrow(/Batas permintaan/);
    expect(fetcher).toHaveBeenCalledTimes(CAP.drive);
    expect(http.counts).toMatchObject({ drive: CAP.drive, statuses: { 200: CAP.drive } });
  });
});
