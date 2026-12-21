import { expect, it } from 'vitest';
import { Layout4, MemoryDevice, readArchive } from '../../engineering/layout4/client';
import type { Intent, RecordEntry, State } from '../../engineering/layout4/finance';
import type { Send } from '../../engineering/layout4/sheets-proof/protocol';
import { LIMIT, bytes, decode, encode, guardFor } from '../../engineering/layout4/wire';
import { sealVolume } from '../../engineering/journal-continuity/archive';
import { hostedVolumeStorage } from '../../engineering/journal-continuity/hosted-volume-storage';
import { mountedHostedVolume } from '../../engineering/journal-continuity/hosted-volume-transport';
import { reserve } from '../../engineering/journal-continuity/transition';
import { activeEntries, historyCsv } from '../../layout4-daily/history-export';
import { binding as dummyBinding, clock, expense, income, opening } from './fixtures';

const binding = { ...dummyBinding, datasetId: 'dummy-pilot-depth' };
const volumeCapacity = 1_024;
const maxDepth = LIMIT.versions - 1;
const date = '2026-12-01';

const rowData = (values: string[]) => ({ values: values.map(stringValue => ({ userEnteredValue: { stringValue } })) });

it.runIf(process.env.GT2_MAX_DEPTH_READBACK === '1')(
  'cold-reads the maximum Hosted chain with no writes and preserves the complete financial archive and CSV',
  async () => {
    const writer = await Layout4.create(binding, opening, undefined, clock);
    const initial = async (version: number): Promise<Intent> => {
      const stamp = writer.stamp('deep-' + version);
      switch (version) {
        case 1: return { ...stamp, kind: 'post', payload: expense('100', date) };
        case 2: return { ...stamp, kind: 'debt-open', payload: { label: 'Utang uji', obligation: '400', dueOn: date } };
        case 3: return { ...stamp, kind: 'cycle', payload: { day: 1, estimate: '1000' } };
        case 4: return { ...stamp, kind: 'budget', payload: { start: date, preset: '50/30/20',
          basis: { origin: 'salary', salary: '1000', extra: '0', total: '1000' }, shares: ['500', '300', '200'],
          includeExtra: false, overageAcknowledged: false } };
        case 1_025: return { ...stamp, kind: 'debt-pay', payload: {
          debtId: 'deep-2', account: 'ops', date, observedDebit: '100',
        } };
        case 2_049: return { ...stamp, kind: 'correct', payload: {
          target: await writer.review('deep-1'), replacement: expense('50', date), reason: 'Koreksi lintas buku',
        } };
        case 3_073: return { ...stamp, kind: 'debt-allocate', payload: {
          paymentId: 'deep-1025', split: { principal: '80', interest: '15', admin: '5', penalty: '0' }, reason: 'Alokasi lintas buku',
        } };
        default: return { ...stamp, kind: 'post', payload: income('1', date) };
      }
    };

    for (let version = 1; version <= volumeCapacity; version++) await writer.commit(await initial(version));
    const root = { raw: writer.workbook.exportRaw(), head: writer.witness() };
    let parent = sealVolume(binding.datasetId, binding.fileId, 0, root.head, readArchive(root.raw).checkpoint);
    const pointers = [];
    const stores = [];
    let reads = 0, pageReads = 0, maxBytes = 0;
    for (let start = volumeCapacity; start < maxDepth; start += volumeCapacity) {
      const fileId = 'dummy-hosted-depth-' + start;
      const reservation = reserve(parent);
      const child = { fileId, marker: reservation.marker, ownerId: parent.ownerId, ordinal: parent.ordinal + 1,
        privateToOwner: true };
      pointers.push({ ...reservation, phase: 'active' as const, fileId });
      const rows = [rowData([])];
      const guard = (index: number, size?: number) => ({
        metadataId: index, metadataKey: 'gt2VolumeGuard', ...(size === undefined ? {} : { metadataValue: String(size) }),
        visibility: 'PROJECT', location: { spreadsheet: true },
      });
      const metadata = [guard(1)];
      const end = Math.min(start + volumeCapacity, maxDepth);
      for (let version = start + 1; version <= end; version++) {
        const oldHead = writer.witness().head;
        const saved = await writer.commit(await initial(version));
        const manifest = saved.proof.head.active.segment > oldHead.active.segment
          ? encode({ previous: oldHead.manifest, closed: oldHead.active }) : '';
        const row = rowData([encode(saved.record), encode(guardFor(saved.proof)), manifest]);
        rows.push(row);
        metadata.push(guard(rows.length, bytes(JSON.stringify(row)) + 128));
      }
      const head = writer.workbook.currentForEmulator();
      const receipt = encode({ layout: 'gt2-volume-v1', fileId, parent, marker: child.marker });
      rows[0] = rowData([receipt, encode(head.proof), head.checkpoint]);

      const send: Send = async call => {
        expect(call.channel).toBe('reads');
        const url = new URL(call.url);
        expect(url.pathname).toBe('/v4/spreadsheets/' + fileId);
        expect(url.searchParams.get('prettyPrint')).toBe('false');
        const match = /^A(\d+):[CF](\d+)$/.exec(url.searchParams.get('ranges') ?? '');
        if (!match) throw Error('Rentang fixture tidak sah.');
        const first = Number(match[1]) - 1;
        const stop = Number(match[2]);
        const response = { spreadsheetId: fileId,
          ...(first === 0 ? { developerMetadata: metadata } : {}),
          sheets: [{ properties: { sheetId: 9 }, data: [{ startRow: first, rowData: rows.slice(first, stop) }] }],
        };
        const responseBytes = bytes(JSON.stringify(response));
        expect(responseBytes).toBeLessThanOrEqual(LIMIT.routineBytes);
        maxBytes = Math.max(maxBytes, responseBytes);
        reads++;
        if (first > 0) pageReads++;
        return response;
      };
      stores.push(hostedVolumeStorage(send, binding, child, parent, 9, async () => {}));
      parent = sealVolume(binding.datasetId, fileId, child.ordinal, head.proof, head.checkpoint);
    }
    console.info('Max-depth synthetic journal prepared', { versions: maxDepth, volumes: stores.length + 1 });

    const active = stores.at(-1);
    if (!active) throw Error('Fixture harus mempunyai penerus.');
    const closed = [];
    for (const storage of stores.slice(0, -1)) closed.push(await storage.snapshot());
    const recovered = new Layout4(mountedHostedVolume(binding, root, closed, pointers, active, async () => {},
      maxDepth, true), new MemoryDevice(), clock);
    const proof = writer.witness();
    expect(await recovered.pair(proof)).toMatchObject({
      tracked: '1009819', operational: '929819', savings: '80000', difference: '0', income: '29992',
    });
    const exported = readArchive(await recovered.exportArchive());
    expect(exported).toEqual(readArchive(writer.workbook.exportRaw()));
    expect(exported.records).toHaveLength(maxDepth);
    expect(exported.guards).toHaveLength(maxDepth + 1);
    const state = decode<State>(exported.checkpoint);
    expect(state.pilot).toMatchObject({
      budgets: [{ shares: ['500', '300', '200'] }], debts: [{ id: 'deep-2', principalPaid: '80' }],
    });

    const records: RecordEntry[] = [];
    for await (const page of recovered.historySegments()) {
      expect(page.proofDigest).toBe(proof.digest);
      records.unshift(...page.records);
    }
    expect(records).toHaveLength(maxDepth);
    const csv = historyCsv(activeEntries(records), state, records);
    const exportedRecords = exported.records.map(row => decode<RecordEntry>(row));
    expect(csv).toBe(historyCsv(activeEntries(exportedRecords), state, exportedRecords));
    expect(csv.trimEnd().split('\r\n')).toHaveLength(29_995);
    expect(csv).toContain('"Cicilan · Utang uji","Kas operasional","",100,"",0,100');
    expect(csv).toContain('"Kas operasional","",50,"",23,"",0,0,0,"Belanja sintetis"');
    expect(reads).toBeLessThan(600);
    console.info('Max-depth synthetic Hosted read', { reads, pageReads, maxBytes, versions: proof.head.version,
      volumes: stores.length + 1, csvRows: 29_994, difference: '0' });
  }, 900_000,
);
