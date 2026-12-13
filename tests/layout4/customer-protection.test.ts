import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { CustomerAdmission } from '../../engineering/hosted-auth/admission-worker';
import { admissionLimits } from '../../engineering/hosted-auth/admission';
import type { AdmissionBinding } from '../../engineering/hosted-auth/admission';
import { bootstrapFields, controlFields, permissionsFields } from '../../engineering/hosted-auth/customer-google';
import { FLOW, SESSION } from '../../engineering/hosted-auth/security';
import { reserve } from '../../engineering/journal-continuity/transition';
import { appProperties, batchCall, gridFields, readRequest, topology, topologyFields } from '../../engineering/layout4/sheets-proof/protocol';
import type { Call } from '../../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { digest, encode, hash } from '../../engineering/layout4/wire';
import { FILE, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { customerFixture, fixtureEmail, fixtureOrigin, fixtureOwner } from './customer-auth-fixture';
import { opening } from './fixtures';

const root = 'gt2-fixture-root-001';
const control = 'gt2-fixture-control-001';
const volume = 'gt2-fixture-volume-001';
const owner = hash('gt2-hosted-alpha:' + fixtureOwner);
const run = owner.slice(0, 32).replace(/^(........)(....)(....)(....)/, '$1-$2-$3-$4-');
const rootProps = appProperties(run, 'hosted-alpha');
const parent = {
  fileId: 'dummy-file-' + hash(root), ownerId: 'dummy-owner-' + hash(fixtureOwner), journalId: rootProps.gt2Dataset,
  ordinal: 0, version: 1024, proof: 'a'.repeat(64), checkpoint: 'b'.repeat(64),
};
const reservation = reserve(parent);
const controlProps = { gt2ControlVersion: '1', gt2ControlRoot: root, gt2ControlMarker: reservation.marker };
const volumeProps = { gt2VolumeVersion: '1', gt2VolumeRoot: root, gt2VolumeMarker: reservation.marker };
const sheet = 'https://sheets.googleapis.com/v4/spreadsheets/';
const mime = 'application/vnd.google-apps.spreadsheet';
const authorization = (response: Response, key: string) =>
  response.headers.getSetCookie().find(cookie => cookie.startsWith(key + '='))!.split(';')[0];
const cell = { updateCells: { start: { sheetId: 0, rowIndex: 0, columnIndex: 0 },
  rows: [{ values: [{ userEnteredValue: { stringValue: 'test only' } }] }], fields: 'userEnteredValue' } };
const guard = (metadataKey = 'g', metadataId = 2, metadataValue?: string) => ({
  createDeveloperMetadata: { developerMetadata: { metadataKey, metadataId, visibility: 'PROJECT',
    location: { spreadsheet: true }, ...(metadataValue !== undefined && { metadataValue }) } },
});

async function fixture(admission?: { binding?: AdmissionBinding }, providerOverride?: typeof fetch) {
  const files = new Map<string, { appProperties: object; ownerId?: string; owned?: boolean; shared?: boolean; trashed?: boolean }>([
    [root, { appProperties: rootProps }], [control, { appProperties: controlProps }], [volume, { appProperties: volumeProps }],
  ]);
  let bootstrap = 3, handoff = 3;
  const provider = async (raw: string, init?: RequestInit) => {
    const url = new URL(raw);
    if (url.pathname.endsWith('/about')) {
      return Response.json({ user: { permissionId: fixtureOwner, emailAddress: fixtureEmail } });
    }
    if (url.pathname === '/drive/v3/files') {
      if (init?.method === 'POST') return Response.json({ id: 'fixture-created-file' });
      const query = url.searchParams.get('q')!;
      return Response.json({ files: [...files].filter(([, file]) => Object.entries(file.appProperties).every(([key, value]) =>
        query.includes("key='" + key + "' and value='" + value + "'"))).map(([id]) => ({ id })) });
    }
    const id = url.pathname.split('/')[url.origin === 'https://www.googleapis.com' ? 4 : 3]?.split(':')[0];
    const f = files.get(id);
    if (!f) return Response.json({}, { status: 404 });
    if (url.origin === 'https://www.googleapis.com') {
      if (url.searchParams.get('fields') === permissionsFields) {
        return Response.json({ permissions: [{ id: f.ownerId ?? fixtureOwner, type: 'user', role: 'owner' },
          ...(f.shared ? [{ id: 'someone-else', type: 'user', role: 'writer' }] : [])] });
      }
      return Response.json({ id, mimeType: mime, ownedByMe: f.owned ?? true, trashed: f.trashed ?? false,
        isAppAuthorized: true, appProperties: f.appProperties, capabilities: { canEdit: true } });
    }
    const fields = url.searchParams.get('fields');
    if (fields === bootstrapFields) return Response.json({
      spreadsheetId: id,
      namedRanges: ['reserve', 'attempt', 'active'].slice(0, bootstrap).map((phase, index) => ({
        namedRangeId: 'GT2RolloverBootstrap_' + phase,
        name: 'GT2RolloverBootstrap_' + phase + '_' + (index === 2 ? digest([reservation.marker, control]) : reservation.marker),
        range: { endRowIndex: 1, endColumnIndex: 1 },
      })),
    });
    if (fields === controlFields) return Response.json({
      spreadsheetId: id,
      developerMetadata: ['reserved', 'attempted', 'active'].slice(0, handoff).map((phase, index) =>
        guard('gt2VolumeHandoff', index + 1, encode({ ...reservation, phase, ...(index === 2 && { fileId: volume }) }))
          .createDeveloperMetadata.developerMetadata),
    });
    return Response.json({ spreadsheetId: id, sheets: [{ properties: { sheetId: 0, sheetType: 'GRID' } }] });
  };
  const f = await customerFixture(providerOverride ?? provider, undefined, undefined, admission);
  const start = (receipt = '', ip = '192.0.2.7', isolate = 0) => f.handle(new Request(fixtureOrigin + '/auth/start', {
    method: 'POST', headers: { Origin: fixtureOrigin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ receipt }),
  }), isolate);
  async function login(receipt: string, isolate = 0) {
    const flow = await start(receipt, '192.0.2.8', isolate);
    expect(flow.status).toBe(200);
    const next = f.authorize(new URL((await flow.json()).next));
    const result = await f.handle(new Request(next, { headers: { Cookie: authorization(flow, FLOW) } }), isolate);
    expect(result.headers.get('location')).toBe('/');
    const cookie = authorization(result, SESSION);
    const { csrf } = await (await f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } }))).json();
    return { cookie, csrf };
  }
  function proxy(auth: { cookie: string; csrf: string }, url: string, body?: string, isolate = 0) {
    const target = new URL(url);
    return f.handle(new Request(fixtureOrigin + '/auth/google' + target.pathname + target.search, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: fixtureOrigin, Cookie: auth.cookie, 'X-GT2-CSRF': auth.csrf, 'Content-Type': 'application/json' },
      body,
    }), isolate);
  }
  return { ...f, files, login, proxy, start, pending: () => { handoff = 2; }, bootstrapAttempt: () => { bootstrap = 2; } };
}

it('blocks shared, foreign, trashed and non-GT2 files before a protected Sheets call or D1 write', async () => {
  const f = await fixture();
  const auth = await f.login(await f.sign());
  for (const untrusted of [
    { appProperties: rootProps, shared: true }, { appProperties: rootProps, owned: false },
    { appProperties: rootProps, ownerId: 'owner-on-other-account' }, { appProperties: rootProps, trashed: true },
    { appProperties: { ...rootProps, gt2Dataset: rootProps.gt2Dataset.replace(/.$/, 'z') } },
    { appProperties: volumeProps },
  ]) {
    const id = 'foreign-fixture-id';
    f.files.set(id, untrusted);
    const before = { ...f.metrics }, writes = f.calls.writes;
    const rejected = await f.proxy(auth, batchCall(id, [cell, guard()]).url, batchCall(id, [cell, guard()]).body);
    expect(rejected.status).toBe(403);
    expect(f.metrics.mutations).toBe(before.mutations);
    expect(f.calls.writes).toBe(writes);
  }
});

it('provisions and rediscovers the owner-derived root using the actual Hosted workbook adapter', async () => {
  const google = new SheetsProvider('hosted-alpha', run);
  google.email = fixtureEmail;
  const f = await fixture(undefined, async (input, init) => {
    const url = new URL(String(input));
    const channel = url.pathname.startsWith('/drive/') ? 'drive' : url.pathname.endsWith(':batchUpdate') ? 'writes' : 'reads';
    return Response.json(await google.send({ channel, url: url.href, body: init?.body as string | undefined }));
  });
  const auth = await f.login(await f.sign());
  const send = async (call: Call) => {
    const response = await f.proxy(auth, call.url, call.body);
    expect(response.status, call.url).toBe(200);
    return response.json();
  };
  const account = hash(fixtureEmail);
  const created = await RestProofWorkbook.create(run, opening,
    send, account, undefined, undefined, 'hosted-alpha');
  expect(created.invitation.fileId).toBe(FILE);
  expect((await RestProofWorkbook.openHosted(FILE, run, send, account)).binding).toEqual(created.workbook.binding);
  expect(f.calls.create).toBe(1);
});

it('permits the existing legacy root contract and rejects arbitrary read, write and creation payloads before any upstream call', async () => {
  const f = await fixture();
  const auth = await f.login(await f.sign());
  expect((await f.proxy(auth, topology(root).url)).status).toBe(200);
  const batch = batchCall(root, [cell, guard()]);
  expect((await f.proxy(auth, batch.url, batch.body)).status).toBe(200);
  const read = readRequest(root, 0, ['proof']);
  expect((await f.proxy(auth, read.call.url, read.call.body)).status).toBe(200);
  const calls = { ...f.calls }, mutations = f.metrics.mutations;
  const post = (value: object) => JSON.stringify(value);
  const create = 'https://www.googleapis.com/drive/v3/files?fields=id';
  for (const [url, body] of [
    [batch.url, post({ requests: [{ deleteSheet: { sheetId: 0 } }] })],
    [batch.url, post({ requests: [cell, guard()], includeSpreadsheetInResponse: true })],
    [batch.url, post({ requests: [{ ...cell, updateCells: { ...cell.updateCells,
      rows: [{ values: [{ userEnteredValue: { formulaValue: '=1' } }] }] } }, guard()] })],
    [sheet + root + ':getByDataFilter?fields=' + encodeURIComponent(gridFields), post({ dataFilters: [{ a1Range: 'A:A' }] })],
    [create, post({ name: 'Gajian Terkendali Alpha', mimeType: mime, appProperties: rootProps, parents: ['foreign'] })],
    ['https://www.googleapis.com/drive/v3/files?fields=*', undefined],
  ] as const) expect((await f.proxy(auth, url, body)).status).toBe(400);
  expect(f.metrics.mutations).toBe(mutations);
  expect(f.calls).toEqual(calls);
  const wrongGrid = readRequest(root, 17, ['proof']);
  expect((await f.proxy(auth, wrongGrid.call.url, wrongGrid.call.body)).status).toBe(403);
  // One topology probe; the requested grid read did not reach Sheets.
  expect(f.calls.reads - calls.reads).toBe(1);
  expect(f.metrics.mutations).toBe(mutations);
});

it('allows control and successor reads and writes only with the root anchor and current handoff', async () => {
  const f = await fixture();
  const auth = await f.login(await f.sign());
  expect((await f.proxy(auth, topology(control, controlFields).url)).status).toBe(200);
  const volumeRead = topology(volume, 'spreadsheetId,sheets(properties(sheetId,sheetType))').url;
  expect((await f.proxy(auth, volumeRead)).status).toBe(200);
  const rows = { ...cell, updateCells: { ...cell.updateCells, start: { sheetId: 0, rowIndex: 1, columnIndex: 0 } } };
  const append = batchCall(volume, [rows, cell, guard('gt2VolumeGuard')]);
  expect((await f.proxy(auth, append.url, append.body)).status).toBe(200);
  f.pending();
  expect((await f.proxy(auth, volumeRead)).status).toBe(200);
  expect((await f.proxy(auth, append.url, append.body)).status).toBe(400);
  const seed = batchCall(volume, [{ updateSheetProperties: { properties: { sheetId: 0, gridProperties: { rowCount: 1025 } },
    fields: 'gridProperties.rowCount' } }, cell, guard('gt2VolumeGuard', 1)]);
  expect((await f.proxy(auth, seed.url, seed.body)).status).toBe(200);
  const activeSlot = batchCall(control, [guard('gt2VolumeHandoff', 3, encode({ ...reservation, phase: 'active', fileId: volume }))]);
  expect((await f.proxy(auth, activeSlot.url, activeSlot.body)).status).toBe(200);
  f.bootstrapAttempt();
  expect((await f.proxy(auth, topology(control, controlFields).url)).status).toBe(403);
  expect((await f.proxy(auth, volumeRead)).status).toBe(403);
  const { create, writes } = f.calls, changes = f.metrics.mutations;
  const invalid = JSON.stringify({ name: 'Gajian Terkendali · Jurnal Lanjutan', mimeType: mime, appProperties: volumeProps });
  expect((await f.proxy(auth, 'https://www.googleapis.com/drive/v3/files?fields=id', invalid)).status).toBe(403);
  expect(f.calls).toMatchObject({ create, writes });
  expect(f.metrics.mutations).toBe(changes);
});

function admissionFixture() {
  const db = new DatabaseSync(':memory:');
  const object = new CustomerAdmission({ storage: {
    sql: { exec: (statement, ...args) => db.prepare(statement).all(...args) as never },
    transactionSync: fn => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  } });
  let now = 1_000_000;
  const take = (lane: 'start' | 'proxy', subject: string) => object.take(lane, subject, now);
  const binding: AdmissionBinding = { getByName: () => ({ fetch: async request =>
    new Response(null, { status: take(new URL(request.url).pathname === '/start' ? 'start' : 'proxy', await request.text()) ? 204 : 429 }) }) };
  return { binding, take, advance: () => { now += 60_000; } };
}

it('fails closed before anonymous OAuth mutates D1 or calls Google, including across isolates and IPv6 interfaces', async () => {
  for (const binding of [undefined, { getByName() { throw new Error('fixture unavailable'); } }]) {
    const f = await fixture({ binding });
    expect((await f.start()).status).toBe(503);
    expect(f.metrics.mutations).toBe(0);
    expect(f.calls).toMatchObject({ exchange: 0, drive: 0 });
  }
  const gate = admissionFixture();
  const f = await fixture(gate);
  for (let i = 1; i <= admissionLimits.start.subject; i++) expect((await f.start('', '2001:db8:9:8::' + i, i % 2)).status).toBe(200);
  const before = { ...f.metrics };
  expect((await f.start('', '2001:db8:9:8::a', 1)).status).toBe(429);
  expect(f.metrics).toEqual(before);
  expect(f.calls).toMatchObject({ exchange: 0, drive: 0 });
  expect((await f.start('', '2001:db8:9:9::1')).status).toBe(200);
  gate.advance();
  expect((await f.start('', '2001:db8:9:8::a')).status).toBe(200);
});

it('caps anonymous traffic across subjects and rejects rate-limited or unavailable proxy before Google or D1 writes', async () => {
  const gate = admissionFixture();
  for (let i = 0; i < admissionLimits.start.minute; i++) expect(gate.take('start', String(i))).toBe(true);
  expect(gate.take('start', 'another-subject')).toBe(false);

  for (const denied of [429, 503]) {
    const f = await fixture({ binding: { getByName: () => ({ fetch: async req => new Response(null, {
      status: req.url.endsWith('/start') ? 204 : denied,
    }) }) } });
    f.shortGrant();
    const auth = await f.login(await f.sign());
    f.advance(16_000);
    const before = { ...f.metrics }, calls = { ...f.calls };
    expect((await f.proxy(auth, topology(root, topologyFields).url, undefined, 1)).status).toBe(denied);
    expect(f.metrics.mutations).toBe(before.mutations);
    expect(f.calls).toEqual(calls);
  }

  const limited = admissionFixture();
  const f = await fixture(limited);
  const auth = await f.login(await f.sign()), restored = await f.login('', 1);
  const read = topology(root).url;
  for (let i = 0; i < admissionLimits.proxy.subject; i++) expect((await f.proxy(auth, read)).status).toBe(200);
  const calls = { ...f.calls };
  const response = await f.proxy(restored, read, undefined, 1);
  expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('60');
  expect(f.calls).toEqual(calls);
  limited.advance();
  expect((await f.proxy(restored, read, undefined, 1)).status).toBe(200);
});
