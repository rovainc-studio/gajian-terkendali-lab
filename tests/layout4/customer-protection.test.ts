import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { CustomerAdmission } from '../../engineering/hosted-auth/admission-worker';
import { admissionLimits } from '../../engineering/hosted-auth/admission';
import type { AdmissionBinding, AdmissionLane } from '../../engineering/hosted-auth/admission';
import { bootstrapFields, controlFields, permissionsFields } from '../../engineering/hosted-auth/customer-google';
import { GOOGLE_PROXY, GOOGLE_TARGET_HEADER } from '../../engineering/hosted-auth/google-transport';
import { FLOW, SESSION, digest as cookieDigest, encryptionKey, nonce, seal, unseal } from '../../engineering/hosted-auth/security';
import { hostedVolumeStorage, volumeSeedRange } from '../../engineering/journal-continuity/hosted-volume-storage';
import { reserve } from '../../engineering/journal-continuity/transition';
import { appProperties, batchCall, gridFields, readRequest, topology, topologyFields } from '../../engineering/layout4/sheets-proof/protocol';
import type { Call } from '../../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { digest, encode, hash, MARKER, proofFor } from '../../engineering/layout4/wire';
import { FILE, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { customerFixture, fixtureEmail, fixtureOrigin, fixtureOwner } from './customer-auth-fixture';
import { opening } from './fixtures';

const root = 'gt2-fixture-root-001';
const control = 'gt2-fixture-control-001';
const volume = 'gt2-fixture-volume-001';
const owner = hash('gt2-hosted-alpha:' + fixtureOwner);
const run = owner.slice(0, 32).replace(/^(........)(....)(....)(....)/, '$1-$2-$3-$4-');
const rootProps = appProperties(run, 'hosted-alpha');
const rootBinding = { fileId: 'dummy-file-' + hash(root), ownerId: 'dummy-owner-' + hash(fixtureOwner),
  datasetId: rootProps.gt2Dataset, marker: MARKER } as const;
const checkpoint = 'x'.repeat(75_000);
const proof = proofFor(rootBinding, {
  version: 1024, entry: 'a'.repeat(64), state: hash(checkpoint), index: 'b'.repeat(64), manifest: 'c'.repeat(64),
  historyBytes: 120_000, active: { segment: 5, first: 1025, count: 0, size: 0, digest: hash('') },
});
const parent = {
  fileId: rootBinding.fileId, ownerId: rootBinding.ownerId, journalId: rootProps.gt2Dataset,
  ordinal: 0, version: proof.head.version, proof: proof.digest, checkpoint: proof.head.state,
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
type VolumeRow = typeof cell.updateCells.rows[number];

async function fixture(admission?: { binding?: AdmissionBinding }, providerOverride?: typeof fetch) {
  const files = new Map<string, { appProperties: object; ownerId?: string; owned?: boolean; shared?: boolean; trashed?: boolean }>([
    [root, { appProperties: rootProps }], [control, { appProperties: controlProps }], [volume, { appProperties: volumeProps }],
  ]);
  let bootstrap = 3, lostAck: string | undefined;
  const slots = ['reserved', 'attempted', 'active'].map((phase, index) =>
    guard('gt2VolumeHandoff', index + 1, encode({ ...reservation, phase, ...(index === 2 && { fileId: volume }) }))
      .createDeveloperMetadata.developerMetadata);
  const rows = new Map<number, VolumeRow>();
  const guards = new Map<number, ReturnType<typeof guard>['createDeveloperMetadata']['developerMetadata']>();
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
    if (init?.method === 'POST' && url.pathname.endsWith(':batchUpdate') && (id === volume || id === control)) {
      const { requests } = JSON.parse(String(init.body));
      const metadata = requests.at(-1).createDeveloperMetadata.developerMetadata;
      if (id === control) {
        if (metadata.metadataId !== slots.length + 1) return new Response(null, { status: 409 });
        slots.push(metadata);
      } else {
        if (guards.has(metadata.metadataId)) return new Response(null, { status: 409 });
        for (const request of requests) {
          if (request.updateCells) rows.set(request.updateCells.start.rowIndex, request.updateCells.rows[0]);
        }
        guards.set(metadata.metadataId, metadata);
      }
      if (lostAck === id) {
        lostAck = undefined;
        throw new Error('fixture: acknowledgment lost after commit');
      }
      return Response.json({ spreadsheetId: id, replies: requests.map(() => ({})) });
    }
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
      developerMetadata: slots,
    });
    if (id === volume && url.searchParams.get('ranges') === volumeSeedRange) return Response.json({
      spreadsheetId: id, developerMetadata: [...guards.values()],
      sheets: [{ properties: { sheetId: 0 }, data: [{ rowData: rows.has(0) ? [rows.get(0)] : [] }] }],
    });
    return Response.json({ spreadsheetId: id, sheets: [{ properties: { sheetId: 0, sheetType: 'GRID' } }] });
  };
  const f = await customerFixture(providerOverride ?? provider, undefined, undefined, admission);
  const start = (receipt = '', ip = '192.0.2.7', isolate = 0) => f.handle(new Request(fixtureOrigin + '/auth/start', {
    method: 'POST', headers: { Origin: fixtureOrigin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ receipt }),
  }), isolate);
  async function login(receipt: string, isolate = 0, claims = {}) {
    const flow = await start(receipt, '192.0.2.8', isolate);
    expect(flow.status).toBe(200);
    const next = f.authorize(new URL((await flow.json()).next), claims);
    const result = await f.handle(new Request(next, { headers: { Cookie: authorization(flow, FLOW) } }), isolate);
    expect(result.headers.get('location')).toBe('/');
    const cookie = authorization(result, SESSION);
    const { csrf } = await (await f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } }))).json();
    return { cookie, csrf };
  }
  function proxy(auth: { cookie: string; csrf: string }, url: string, body?: string, isolate = 0) {
    const target = new URL(url);
    return f.handle(new Request(fixtureOrigin + GOOGLE_PROXY, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: fixtureOrigin, Cookie: auth.cookie, 'X-GT2-CSRF': auth.csrf, 'Content-Type': 'application/json',
        [GOOGLE_TARGET_HEADER]: encodeURIComponent(target.pathname + target.search) },
      body,
    }), isolate);
  }
  return { ...f, files, login, proxy, start, rows, guards, slots, loseAck: (id: string) => { lostAck = id; },
    pending: () => { slots.length = 2; rows.clear(); guards.clear(); }, bootstrapAttempt: () => { bootstrap = 2; } };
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

it('sends the browser workbook transport to one fixed path while keeping the legacy transport compatible', async () => {
  const f = await fixture();
  const auth = await f.login(await f.sign());
  const send = vi.fn(async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set('Cookie', auth.cookie);
    return f.handle(new Request(fixtureOrigin + input, { ...init, headers }));
  });
  vi.stubGlobal('__GT2_COMMERCIAL_HOSTED_SESSION__', true);
  vi.stubGlobal('fetch', send);
  try {
    const { restorePersistentAuth } = await import('../../layout4-connected/persistent-auth');
    const session = await restorePersistentAuth(new AbortController().signal);
    const url = new URL(topology(root).url);
    const response = await session!.transport!(url);
    expect(response.status).toBe(200);
    const [path, init] = send.mock.calls[1];
    expect(path).toBe(GOOGLE_PROXY);
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get(GOOGLE_TARGET_HEADER)).toBe(encodeURIComponent(url.pathname + url.search));
    const legacy = await f.handle(new Request(fixtureOrigin + GOOGLE_PROXY + url.pathname + url.search, {
      headers: { Cookie: auth.cookie, 'X-GT2-CSRF': auth.csrf },
    }));
    expect(legacy.status).toBe(200);
    expect(await legacy.json()).toEqual(await response.json());
  } finally {
    vi.unstubAllGlobals();
  }
});

it('reuses the verified Drive account on onboarding and falls back after the short window', async () => {
  const f = await fixture();
  const auth = await f.login(await f.sign());
  const url = 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)';
  const callsAfterCallback = f.calls.drive;
  const first = await f.proxy(auth, url);
  expect(first.headers.get('Server-Timing')).toBe('gt2-drive-reuse;dur=0');
  expect(await first.json()).toEqual({ user: { permissionId: fixtureOwner, emailAddress: fixtureEmail } });
  expect(f.calls.drive).toBe(callsAfterCallback);
  f.advance(60_001);
  const next = await f.proxy(auth, url);
  expect(next.headers.get('Server-Timing')).toMatch(/^gt2-drive;dur=\d+$/);
  expect(f.calls.drive).toBe(callsAfterCallback + 1);
});

it('rejects an unauthorized fixed transport target or ambiguous header before D1 or Google', async () => {
  const f = await fixture();
  const shape = '/drive/v3/about?fields=user(permissionId,emailAddress)';
  const encode = encodeURIComponent;
  const valid = encode(shape);
  const request = (header?: string, search = '') => f.handle(new Request(fixtureOrigin + GOOGLE_PROXY + search, {
    headers: { ...(header === undefined ? {} : { [GOOGLE_TARGET_HEADER]: header }), 'X-GT2-CSRF': nonce() },
  }));
  const before = { ...f.metrics }, calls = { ...f.calls };
  for (const header of [undefined, '%ZZ', valid + ', ' + valid, encode('https://other.invalid' + shape),
    encode(shape + '&fields=duplicate'), encode('/drive/v3/files/' + root + '/unused'),
    encode('/v4/spreadsheets/' + root + '/unused'), encode('/drive/v3/../v3/about?fields=user(permissionId,emailAddress)')]) {
    expect((await request(header)).status).toBe(400);
  }
  expect((await request(valid, '?extra=target')).status).toBe(400);
  expect((await request(valid)).status).toBe(401);
  expect(f.metrics).toEqual(before);
  expect(f.calls).toEqual(calls);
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
  f.bootstrapAttempt();
  expect((await f.proxy(auth, topology(control, controlFields).url)).status).toBe(403);
  expect((await f.proxy(auth, volumeRead)).status).toBe(403);
  const { create, writes } = f.calls, changes = f.metrics.mutations;
  const invalid = JSON.stringify({ name: 'Gajian Terkendali · Jurnal Lanjutan', mimeType: mime, appProperties: volumeProps });
  expect((await f.proxy(auth, 'https://www.googleapis.com/drive/v3/files?fields=id', invalid)).status).toBe(403);
  expect(f.calls).toMatchObject({ create, writes });
  expect(f.metrics.mutations).toBe(changes);
});

it('requires a committed seed matching predecessor receipt, proof, checkpoint and PROJECT guard before activation', async () => {
  const f = await fixture();
  f.pending();
  const auth = await f.login(await f.sign());
  const pointer = batchCall(control, [guard('gt2VolumeHandoff', 3, encode({ ...reservation, phase: 'active', fileId: volume }))]);
  const publish = () => f.proxy(auth, pointer.url, pointer.body, 1);
  const reject = async () => {
    const writes = f.calls.writes, mutations = f.metrics.mutations;
    expect((await publish()).status).toBe(403);
    expect(f.calls.writes).toBe(writes);
    expect(f.metrics.mutations).toBe(mutations);
    expect(f.slots).toHaveLength(2);
  };
  await reject();
  const send = async (call: Call) => {
    const response = await f.proxy(auth, call.url, call.body);
    if (!response.ok) throw new Error('fixture status ' + response.status);
    return response.json();
  };
  const storage = hostedVolumeStorage(send, rootBinding,
    { fileId: volume, ownerId: parent.ownerId, ordinal: 1, marker: reservation.marker, privateToOwner: true }, parent, 0, async () => {});
  f.loseAck(volume);
  await expect(storage.seed({ proof, checkpoint })).rejects.toThrow('fixture status 503');
  expect(f.rows.get(0)?.values.map(cell => cell.userEnteredValue.stringValue).join('').length).toBeGreaterThan(65_536);
  const stored = structuredClone(f.rows.get(0)!);
  const storedGuard = structuredClone(f.guards.get(1)!);
  const malformed = structuredClone(stored);
  malformed.values[0].userEnteredValue.stringValue = encode({
    layout: 'gt2-volume-v1', fileId: volume, parent: { ...parent, fileId: root }, marker: reservation.marker,
  });
  f.rows.set(0, malformed);
  await reject();
  const wrongProof = structuredClone(stored);
  wrongProof.values[1].userEnteredValue.stringValue = encode(proofFor(rootBinding, { ...proof.head, entry: 'f'.repeat(64) }));
  f.rows.set(0, wrongProof);
  await reject();
  const corruptCheckpoint = structuredClone(stored);
  corruptCheckpoint.values[2].userEnteredValue.stringValue += 'tampered';
  f.rows.set(0, corruptCheckpoint);
  await reject();
  f.rows.set(0, stored);
  f.guards.delete(1);
  await reject();
  f.guards.set(1, { ...storedGuard, visibility: 'DOCUMENT' });
  await reject();
  f.guards.set(1, storedGuard);
  const advanced = structuredClone(stored);
  advanced.values[1].userEnteredValue.stringValue = encode(proofFor(rootBinding, {
    ...proof.head, version: 1025, active: { ...proof.head.active, count: 1 },
  }));
  f.rows.set(0, advanced);
  f.guards.set(2, guard('gt2VolumeGuard', 2).createDeveloperMetadata.developerMetadata);
  await reject();
  f.rows.set(0, stored);
  f.guards.delete(2);
  const beforeSeedReplay = f.calls.writes;
  await storage.seed({ proof, checkpoint });
  expect(f.calls.writes).toBe(beforeSeedReplay);

  f.loseAck(control);
  expect((await publish()).status).toBe(503);
  expect(f.slots).toHaveLength(3);
  const beforePointerReplay = f.calls.writes;
  expect((await publish()).status).toBe(409);
  expect(f.calls.writes).toBe(beforePointerReplay);
  const readback = await f.proxy(auth, topology(control, controlFields).url);
  expect(await readback.json()).toMatchObject({ developerMetadata: f.slots });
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
  const take = (lane: AdmissionLane, subject = '') => object.take(lane, subject, now);
  const binding: AdmissionBinding = { getByName: () => ({ fetch: async request =>
    new Response(null, { status: take(new URL(request.url).pathname.slice(1) as AdmissionLane, await request.text()) ? 204 : 429 }) }) };
  return { binding, take, object, db, advance: () => { now += 60_000; } };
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

it('caps anonymous traffic across subjects and stops ingress denial before any D1 or Google work', async () => {
  const gate = admissionFixture();
  for (let i = 0; i < admissionLimits.start.minute; i++) expect(gate.take('start', String(i))).toBe(true);
  expect(gate.take('start', 'another-subject')).toBe(false);

  for (const denied of [429, 503]) {
    const f = await fixture({ binding: { getByName: () => ({ fetch: async req => new Response(null, {
      status: new URL(req.url).pathname === '/proxy-ingress' ? denied : 204,
    }) }) } });
    f.shortGrant();
    const auth = await f.login(await f.sign());
    f.advance(16_000);
    const before = { ...f.metrics }, calls = { ...f.calls };
    expect((await f.proxy(auth, topology(root, topologyFields).url, undefined, 1)).status).toBe(denied);
    expect(f.metrics).toEqual(before);
    expect(f.calls).toEqual(calls);
  }
  const unbound = await fixture({ binding: undefined });
  const before = { ...unbound.metrics }, calls = { ...unbound.calls };
  expect((await unbound.proxy({ cookie: SESSION + '=' + nonce(), csrf: nonce() }, topology(root).url)).status).toBe(503);
  expect(unbound.metrics).toEqual(before);
  expect(unbound.calls).toEqual(calls);
});

it('keeps legacy cookie traffic bounded before D1 across isolates', async () => {
  const gate = admissionFixture();
  const routes = (f: Awaited<ReturnType<typeof fixture>>) => {
    const cookie = SESSION + '=' + nonce();
    return [
      () => f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } })),
      () => f.handle(new Request(fixtureOrigin + '/auth/logout', { method: 'POST',
        headers: { Origin: fixtureOrigin, Cookie: cookie, 'X-GT2-CSRF': nonce() } }), 1),
      () => f.handle(new Request(fixtureOrigin + '/auth/callback?state=' + nonce() + '&code=fixture',
        { headers: { Cookie: FLOW + '=' + nonce() } }), 1),
    ];
  };
  const f = await fixture(gate);
  expect((await gate.object.fetch(new Request('https://admission.invalid/session-ingress', { method: 'POST', body: nonce() }))).status).toBe(400);
  expect(await (await routes(f)[0]()).json()).toEqual({ authenticated: false });
  expect(f.metrics.selects).toBe(1);
  for (let i = 1; i < admissionLimits['session-ingress'].minute; i++) expect(gate.take('session-ingress')).toBe(true);
  expect(gate.take('proxy-ingress')).toBe(true);
  expect(gate.take('lynk-ingress')).toBe(true);

  const unavailable = await fixture({ binding: undefined });
  for (const [runtime, denied] of [[f, 429], [unavailable, 503]] as const) {
    const before = { ...runtime.metrics }, calls = { ...runtime.calls };
    const [state, logout, callback] = await Promise.all(routes(runtime).map(send => send()));
    expect([state.status, logout.status, callback.status]).toEqual([denied, denied, 303]);
    expect(callback.headers.get('Location')).toBe('/?auth=retry');
    expect(await (await runtime.handle(new Request(fixtureOrigin + '/auth/state'))).json()).toEqual({ authenticated: false });
    expect((await runtime.handle(new Request(fixtureOrigin + '/auth/logout', { method: 'POST', headers: { Origin: fixtureOrigin } }))).status).toBe(200);
    expect(runtime.metrics).toEqual(before);
    expect(runtime.calls).toEqual(calls);
  }
});

it('reserves state, logout and OAuth capacity after the legacy daily budget is exhausted', async () => {
  const gate = admissionFixture();
  const f = await fixture(gate);
  const auth = await f.login(await f.sign());
  expect(gate.take('session-ingress')).toBe(true);
  gate.db.prepare('UPDATE counters SET hits = ? WHERE id = ?').run(admissionLimits['session-ingress'].daily, 'session-ingress:day');
  const state = (cookie: string) => f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } }), 1);
  const before = { ...f.metrics };
  expect((await state(SESSION + '=' + nonce())).status).toBe(429);
  const tampered = auth.cookie.replace(/\.[^.]+$/, '.' + nonce());
  expect((await state(tampered)).status).toBe(403);
  expect(f.metrics).toEqual(before);
  expect(await (await state(auth.cookie)).json()).toMatchObject({ authenticated: true });

  const flow = await f.start();
  const callback = f.authorize(new URL((await flow.json()).next));
  const cookie = authorization(flow, FLOW);
  const send = (url: URL, value = cookie, isolate = 1) => f.handle(new Request(url, { headers: { Cookie: value } }), isolate);
  const wrongState = new URL(callback);
  wrongState.searchParams.set('state', nonce());
  const beforeCallback = { ...f.metrics }, calls = { ...f.calls };
  expect((await send(wrongState)).headers.get('Location')).toBe('/?auth=license');
  expect((await send(callback, cookie.replace(/\.[^.]+$/, '.' + nonce()))).headers.get('Location')).toBe('/?auth=license');
  expect(f.metrics).toEqual(beforeCallback);
  expect(f.calls).toEqual(calls);
  const results = await Promise.all([send(callback), send(callback, cookie, 0)]);
  expect(results.map(result => result.headers.get('Location')).sort()).toEqual(['/', '/?auth=retry']);
  expect(f.calls.exchange).toBe(calls.exchange + 1);

  const afterCallback = { ...f.metrics }, afterCalls = { ...f.calls };
  gate.advance();
  expect((await send(callback)).headers.get('Location')).toBe('/?auth=retry');
  expect(f.metrics).toEqual(afterCallback);
  expect(f.calls).toEqual(afterCalls);
  const logout = await f.handle(new Request(fixtureOrigin + '/auth/logout', { method: 'POST',
    headers: { Origin: fixtureOrigin, Cookie: auth.cookie, 'X-GT2-CSRF': auth.csrf } }), 1);
  expect(logout.status).toBe(200);
  expect(await (await state(auth.cookie)).json()).toEqual({ authenticated: false });
});

it('rejects expired proofs and closes verified lanes before D1 when admission denies or fails', async () => {
  let deny: number | undefined;
  const f = await fixture({ binding: { getByName: () => ({ fetch: async req => {
    const lane = new URL(req.url).pathname;
    return new Response(null, { status: lane.startsWith('/verified-') ? deny ?? 204 : 204 });
  } }) } });
  const auth = await f.login(await f.sign());
  const flow = await f.start();
  const callback = f.authorize(new URL((await flow.json()).next));
  const state = () => f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: auth.cookie } }), 1);
  const logout = () => f.handle(new Request(fixtureOrigin + '/auth/logout', { method: 'POST',
    headers: { Origin: fixtureOrigin, Cookie: auth.cookie, 'X-GT2-CSRF': auth.csrf } }), 1);
  const complete = () => f.handle(new Request(callback, { headers: { Cookie: authorization(flow, FLOW) } }), 1);
  const before = { ...f.metrics }, calls = { ...f.calls };
  for (deny of [429, 503]) {
    expect((await state()).status).toBe(deny);
    expect((await logout()).status).toBe(deny);
    expect((await complete()).headers.get('Location')).toBe('/?auth=retry');
  }
  deny = undefined;
  f.advance(1_800_000);
  expect(await (await state()).json()).toEqual({ authenticated: false });
  expect((await logout()).status).toBe(200);
  expect((await complete()).headers.get('Location')).toBe('/?auth=license');
  expect(f.metrics).toEqual(before);
  expect(f.calls).toEqual(calls);
});

it('limits verified sessions separately and reserves logout capacity when state is saturated', async () => {
  const gate = admissionFixture();
  const f = await fixture(gate);
  const a = await f.login(await f.sign());
  const b = await f.login(await f.sign({ order: 'lynk.other-customer' }), 1, { sub: 'other-customer' });
  const state = (cookie: string, isolate = 0) =>
    f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } }), isolate);
  const logout = ({ cookie, csrf }: typeof a, isolate = 1) =>
    f.handle(new Request(fixtureOrigin + '/auth/logout', { method: 'POST',
      headers: { Origin: fixtureOrigin, Cookie: cookie, 'X-GT2-CSRF': csrf } }), isolate);
  const receipt = await f.sign({ purpose: 'withdraw', status: 'revoked' });
  expect((await f.handle(new Request(fixtureOrigin + '/auth/order-withdrawal', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ receipt }) }))).status).toBe(200);
  expect(await (await state(a.cookie)).json()).toMatchObject({ authenticated: false });
  expect((await f.proxy(a, topology(root).url)).status).toBe(401);
  expect((await logout(a)).status).toBe(200);
  for (let i = 2; i < admissionLimits['verified-state'].perSession; i++) {
    expect(await (await state(a.cookie, i % 2)).json()).toEqual({ authenticated: false });
  }
  for (let i = 1; i < admissionLimits['verified-logout'].perSession; i++) expect((await logout(a, i % 2)).status).toBe(200);
  gate.advance();
  const before = { ...f.metrics }, calls = { ...f.calls };
  expect((await state(a.cookie, 1)).status).toBe(429);
  expect((await logout(a, 0)).status).toBe(429);
  expect(f.metrics).toEqual(before);
  expect(f.calls).toEqual(calls);
  expect(await (await state(b.cookie, 1)).json()).toMatchObject({ authenticated: true });
  gate.db.prepare('UPDATE counters SET hits = ? WHERE id = ?').run(admissionLimits['verified-state'].daily, 'verified-state:day');
  const saturated = { ...f.metrics };
  expect((await state(b.cookie)).status).toBe(429);
  expect(f.metrics).toEqual(saturated);
  expect((await logout(b)).status).toBe(200);
  gate.db.prepare('UPDATE counters SET hits = ? WHERE id = ?').run(admissionLimits['verified-logout'].daily, 'verified-logout:day');
  const afterLogout = { ...f.metrics };
  expect((await logout(b)).status).toBe(429);
  expect(f.metrics).toEqual(afterLogout);
});

it('validates session cookies before lookup on proxy, reconnect and callback without breaking expired-session recovery', async () => {
  const f = await fixture();
  const auth = await f.login(await f.sign());
  f.advance(1_800_001);
  const flow = await f.start();
  const callback = f.authorize(new URL((await flow.json()).next));
  const reconnect = (cookie: string) => f.handle(new Request(fixtureOrigin + '/auth/start', { method: 'POST',
    headers: { Origin: fixtureOrigin, Cookie: cookie, 'X-GT2-CSRF': auth.csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify({ receipt: '' }) }), 1);
  const complete = (cookie: string) => f.handle(new Request(callback, {
    headers: { Cookie: cookie + '; ' + authorization(flow, FLOW) },
  }), 1);
  const before = { ...f.metrics };
  for (const cookie of [auth.cookie.replace(/\.[^.]+$/, '.' + nonce()), SESSION + '=v1.' + nonce()]) {
    expect((await f.proxy({ ...auth, cookie }, topology(root).url)).status).toBe(403);
    expect((await reconnect(cookie)).status).toBe(403);
    expect((await complete(cookie)).headers.get('Location')).toBe('/?auth=license');
  }
  expect((await f.proxy(auth, topology(root).url)).status).toBe(401);
  expect(f.metrics).toEqual(before);
  expect((await reconnect(auth.cookie)).status).toBe(200);
  expect(f.metrics.selects).toBe(before.selects);
  // The expired row is already cleaned up by start. A lookup would still have been counted.
  const priorCallback = { ...f.metrics };
  expect((await complete(auth.cookie)).headers.get('Location')).toBe('/');
  expect(f.metrics.selects).toBe(priorCallback.selects + 1); // entitlement only
});

it('continues to restore and log out legacy sessions and consume pending legacy flows', async () => {
  const f = await fixture(admissionFixture());
  const auth = await f.login(await f.sign());
  const legacySession = nonce();
  const signedId = await cookieDigest(auth.cookie.slice(SESSION.length + 1));
  f.db.prepare('UPDATE gt2_auth_sessions SET id = ? WHERE id = ?').run(await cookieDigest(legacySession), signedId);
  const cookie = SESSION + '=' + legacySession;
  expect(await (await f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } }), 1)).json())
    .toMatchObject({ authenticated: true, csrf: auth.csrf });
  expect((await f.handle(new Request(fixtureOrigin + '/auth/logout', { method: 'POST',
    headers: { Origin: fixtureOrigin, Cookie: cookie, 'X-GT2-CSRF': auth.csrf } }), 1)).status).toBe(200);

  const start = await f.start();
  const callback = f.authorize(new URL((await start.json()).next));
  const id = await cookieDigest(authorization(start, FLOW).slice(FLOW.length + 1));
  const flow = f.db.prepare('SELECT state, verifier, expires FROM gt2_auth_flows WHERE id = ?').get(id) as
    { state: string; verifier: string; expires: number };
  const key = await encryptionKey(f.authKey);
  const plaintext = await unseal(key, flow.verifier, ['gt2-customer-flow-v1', id, flow.state, flow.expires]);
  const legacyFlow = nonce();
  const legacyId = await cookieDigest(legacyFlow);
  const verifier = await seal(key, plaintext, ['gt2-customer-flow-v1', legacyId, flow.state, flow.expires]);
  f.db.prepare('UPDATE gt2_auth_flows SET id = ?, verifier = ? WHERE id = ?').run(legacyId, verifier, id);
  expect((await f.handle(new Request(callback, { headers: { Cookie: FLOW + '=' + legacyFlow } }), 1)).headers.get('Location')).toBe('/');
});

it('shares the aggregate proxy budget across forged cookies, methods and isolates before D1', async () => {
  const gate = admissionFixture();
  const f = await fixture(gate);
  const auth = await f.login(await f.sign());
  const ingressLimit = admissionLimits['proxy-ingress'].minute;
  const read = topology(root).url;
  const write = batchCall(root, [cell, guard()]);
  const before = { ...f.metrics }, calls = { ...f.calls };
  const forged = () => ({ cookie: SESSION + '=' + nonce(), csrf: nonce() });
  for (let i = 0; i < ingressLimit; i++) {
    const response = i % 2 ? await f.proxy(forged(), read) : await f.proxy(forged(), write.url, write.body, 1);
    expect(response.status).toBe(401);
  }
  // Only indexed session lookup is reachable with a valid-shaped but unknown cookie.
  const bounded = { ...before, selects: before.selects + ingressLimit };
  expect(f.metrics).toEqual(bounded);
  expect(await Promise.all([
    f.proxy(forged(), read, undefined, 1),
    f.proxy(auth, write.url, write.body),
    f.proxy(auth, read, undefined, 1),
  ]).then(results => results.map(response => response.status))).toEqual([429, 429, 429]);
  expect(f.metrics).toEqual(bounded);
  expect(f.calls).toEqual(calls);
  expect((await f.proxy({ cookie: '', csrf: '' }, read)).status).toBe(401);
  expect((await f.proxy({ ...auth, csrf: 'malformed' }, read)).status).toBe(403);
  expect((await f.proxy({ ...auth, cookie: auth.cookie + '; ' + auth.cookie }, read)).status).toBe(403);
  expect((await f.proxy(auth, read + '&fields=duplicate')).status).toBe(400);
  expect(f.metrics).toEqual(bounded);
  gate.advance();
  expect((await f.proxy(auth, read)).status).toBe(200);
});

it('keeps the aggregate daily boundary across minute resets and rejects a nonempty ingress subject', async () => {
  const gate = admissionFixture();
  expect((await gate.object.fetch(new Request('https://admission.invalid/proxy-ingress', {
    method: 'POST', body: nonce(),
  }))).status).toBe(400);
  expect(gate.db.prepare('SELECT COUNT(*) AS n FROM counters').get()?.n).toBe(0);
  gate.db.prepare('INSERT INTO counters VALUES (?, ?, ?)').run(
    'proxy-ingress:day', 86_400_000, admissionLimits['proxy-ingress'].daily - 1,
  );
  expect(gate.take('proxy-ingress')).toBe(true);
  gate.advance();
  expect(gate.take('proxy-ingress')).toBe(false);
});

it('shares the Lynk minute and daily budget without consuming the OAuth or proxy counters', async () => {
  const gate = admissionFixture();
  const request = (body?: string) => new Request('https://admission.invalid/lynk-ingress', { method: 'POST', body });
  expect((await gate.object.fetch(request(nonce()))).status).toBe(400);
  expect((await gate.object.fetch(request())).status).toBe(204);
  gate.db.exec('DELETE FROM counters');
  for (let count = 0; count < admissionLimits['lynk-ingress'].minute; count++) {
    expect(gate.take('lynk-ingress')).toBe(true);
  }
  expect(gate.take('lynk-ingress')).toBe(false);
  expect(gate.take('proxy-ingress')).toBe(true);
  expect(gate.take('start', nonce())).toBe(true);
  gate.db.prepare('UPDATE counters SET hits = ? WHERE id = ?').run(admissionLimits['lynk-ingress'].daily, 'lynk-ingress:day');
  gate.advance();
  expect(gate.take('lynk-ingress')).toBe(false);
});

it('retains the per-identity budget across sessions with only the bounded identity reads', async () => {
  const limited = admissionFixture();
  const f = await fixture(limited);
  const auth = await f.login(await f.sign()), restored = await f.login('', 1);
  const read = topology(root).url;
  for (let i = 0; i < admissionLimits.proxy.subject; i++) expect((await f.proxy(auth, read)).status).toBe(200);
  const before = { ...f.metrics }, calls = { ...f.calls };
  const response = await f.proxy(restored, read, undefined, 1);
  expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('60');
  expect(f.metrics).toEqual({ ...before, selects: before.selects + 2 });
  expect(f.calls).toEqual(calls);
  limited.advance();
  expect((await f.proxy(restored, read, undefined, 1)).status).toBe(200);
});
