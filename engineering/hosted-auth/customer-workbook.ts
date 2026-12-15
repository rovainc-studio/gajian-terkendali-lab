import { reserve } from '../journal-continuity/transition';
import { verifyCommittedHostedSeed } from '../journal-continuity/hosted-volume-storage';
import type { Handoff } from '../journal-continuity/transition';
import { appProperties, topology, verifyPrivateOwner } from '../layout4/sheets-proof/protocol';
import type { Send } from '../layout4/sheets-proof/protocol';
import { decode, digest as canonicalDigest, encodeEqual, hash, keys, MARKER } from '../layout4/wire';
import { bootstrapFields, controlFields, drive, fileFields, listFields, sheets, workbookId, workbookMime } from './customer-google';
import type { WorkbookKind } from './customer-google';
import { AuthError, digest, hostedOwner } from './security';

type Properties = Record<string, string>;
type Role = { kind: 'root' } | { kind: 'control' | 'volume'; root: string; marker: string };
type DriveFile = { id?: string; mimeType?: string; ownedByMe?: boolean; trashed?: boolean; driveId?: string;
  isAppAuthorized?: boolean; appProperties?: Properties; capabilities?: { canEdit?: boolean } };
const names = { root: 'Gajian Terkendali Alpha', control: 'Gajian Terkendali · Kontrol Jurnal',
  volume: 'Gajian Terkendali · Jurnal Lanjutan' } as const;
const bootstrap = 'GT2RolloverBootstrap_';
const markerPattern = /^[a-f0-9]{64}$/;
const stages = ['reserved', 'attempted', 'active'] as const;
const rootRun = (owner: string) => [owner.slice(0, 8), owner.slice(8, 12), owner.slice(12, 16),
  owner.slice(16, 20), owner.slice(20, 32)].join('-');

function allow(valid: unknown): asserts valid {
  if (!valid) throw new AuthError(403);
}

function related(kind: 'control' | 'volume', root: string, marker: string): Properties {
  const prefix = kind === 'control' ? 'gt2Control' : 'gt2Volume';
  return { [prefix + 'Version']: '1', [prefix + 'Root']: root, [prefix + 'Marker']: marker };
}

function workbookRole(properties: unknown, owner: string): Role {
  if (encodeEqual(properties ?? null, appProperties(rootRun(owner), 'hosted-alpha'))) return { kind: 'root' };
  for (const [kind, prefix] of [['control', 'gt2Control'], ['volume', 'gt2Volume']] as const) {
    if (!keys(properties, [prefix + 'Version', prefix + 'Root', prefix + 'Marker'])) continue;
    const p = properties as Properties;
    const root = p[prefix + 'Root'], marker = p[prefix + 'Marker'];
    if (p[prefix + 'Version'] === '1' && typeof root === 'string' && workbookId.test(root) &&
        typeof marker === 'string' && markerPattern.test(marker)) return { kind, root, marker };
  }
  throw new AuthError(403);
}

export function createContract(body: unknown, owner: string) {
  if (!keys(body, ['name', 'mimeType', 'appProperties'])) throw new AuthError(400);
  const file = body as { name: unknown; mimeType: unknown; appProperties: Properties };
  const role = workbookRole(file.appProperties, owner);
  if (file.name !== names[role.kind] || file.mimeType !== workbookMime) throw new AuthError(400);
  return { role, properties: file.appProperties };
}

const queryPrefix = "trashed = false and 'me' in owners and mimeType = '" + workbookMime + "' and ";
const clause = /^appProperties has \{ key='(\w+)' and value='([\w-]+)' \}$/;
export function listContract(query: string | null, owner: string) {
  if (!query?.startsWith(queryPrefix)) throw new AuthError(400);
  const parts = query.slice(queryPrefix.length).split(' and appProperties ');
  const pairs = parts.map((part, index) => clause.exec(index ? 'appProperties ' + part : part));
  if (pairs.length !== 3 || pairs.some(pair => !pair)) throw new AuthError(400);
  const properties = Object.fromEntries(pairs.map(pair => [pair![1], pair![2]]));
  return workbookRole(properties, owner);
}

export function workbookAccess(send: Send, owner: string) {
  const dataset = appProperties(rootRun(owner), 'hosted-alpha').gt2Dataset;
  const files = new Map<string, Promise<{ file: DriveFile; role: Role; ownerId: string; permissions: unknown }>>();
  function privateFile(id: string) {
    if (!files.has(id)) files.set(id, (async () => {
      allow(workbookId.test(id));
      const file = await send({ channel: 'drive', url: drive + '/' + id + '?fields=' + encodeURIComponent(fileFields) }) as DriveFile;
      allow(file?.id === id && file.mimeType === workbookMime && file.ownedByMe === true && file.trashed === false &&
        !file.driveId && file.isAppAuthorized === true && file.capabilities?.canEdit === true);
      const role = workbookRole(file.appProperties, owner);
      let ownerId = '';
      let permissions: unknown;
      try {
        await verifyPrivateOwner(async call => {
          permissions = await send(call);
          const entries = (permissions as { permissions?: { id?: string }[] })?.permissions;
          const observed = Array.isArray(entries) ? entries[0]?.id : undefined;
          if (typeof observed === 'string' && observed.length <= 256 && await hostedOwner(observed) === owner) ownerId = observed;
          return permissions;
        }, id, candidate => !!ownerId && candidate === ownerId);
      } catch (error) {
        if (error instanceof AuthError) throw error;
        throw new AuthError(403);
      }
      return { file, role, ownerId, permissions };
    })());
    return files.get(id)!;
  }

  async function find(properties: Properties) {
    const query = new URLSearchParams({ q: queryPrefix + Object.entries(properties).map(([key, value]) =>
      "appProperties has { key='" + key + "' and value='" + value + "' }").join(' and '),
      fields: listFields, pageSize: '2', corpora: 'user', spaces: 'drive' });
    const answer = await send({ channel: 'drive', url: drive + '?' + query }) as
      { files?: { id?: string }[]; nextPageToken?: string; incompleteSearch?: boolean };
    allow(answer?.incompleteSearch !== true && !answer?.nextPageToken && Array.isArray(answer?.files) && answer.files.length <= 1);
    const id = answer.files[0]?.id;
    allow(!answer.files.length || typeof id === 'string' && workbookId.test(id));
    return id;
  }

  async function root(id: string) {
    const verified = await privateFile(id);
    allow(verified.role.kind === 'root');
    return verified;
  }

  async function rootSlots(id: string) {
    await root(id);
    const answer = await send(topology(id, bootstrapFields)) as { spreadsheetId?: string; namedRanges?: {
      namedRangeId?: string; name?: string; range?: { sheetId?: number; startRowIndex?: number; startColumnIndex?: number;
        endRowIndex?: number; endColumnIndex?: number } }[] };
    allow(answer?.spreadsheetId === id && (answer.namedRanges === undefined || Array.isArray(answer.namedRanges)));
    const slots = (answer.namedRanges ?? []).filter(slot => slot?.namedRangeId?.startsWith(bootstrap) || slot?.name?.startsWith(bootstrap));
    const ids = ['reserve', 'attempt', 'active'].map(stage => bootstrap + stage);
    const ordered = ids.slice(0, slots.length).map(slotId => slots.find(item => item.namedRangeId === slotId));
    allow(slots.length <= 3 && ordered.every((slot, index) => slot && typeof slot.name === 'string' &&
      slot.name.startsWith(ids[index] + '_') && markerPattern.test(slot.name.slice(ids[index].length + 1)) &&
      slot.range?.endRowIndex === 1 && slot.range.endColumnIndex === 1 &&
      (slot.range.startRowIndex ?? 0) === 0 && (slot.range.startColumnIndex ?? 0) === 0 &&
      (slot.range.sheetId ?? 0) === (ordered[0]?.range?.sheetId ?? 0)));
    const markers = ordered.map((slot, index) => slot!.name!.slice(ids[index].length + 1));
    allow(markers.length < 2 || markers[0] === markers[1]);
    return markers;
  }

  async function activeControl(rootId: string, slots: string[]) {
    allow(slots.length === 3);
    const id = await find(related('control', rootId, slots[0]));
    allow(id && id !== rootId && slots[2] === canonicalDigest([slots[0], id]));
    const control = (await privateFile(id)).role;
    allow(control.kind === 'control' && control.root === rootId && control.marker === slots[0]);
    return id;
  }

  function handoff(raw: unknown, rootId: string, ownerId: string, previous: string, index: number) {
    const value = typeof raw === 'string' && raw.length <= 2048 ? decode<Handoff>(raw) : null;
    const phase = stages[index % 3];
    allow(value && keys(value, phase === 'active' ? ['parent', 'marker', 'phase', 'fileId'] : ['parent', 'marker', 'phase']) &&
      value.phase === phase && keys(value.parent, ['journalId', 'ownerId', 'fileId', 'ordinal', 'version', 'proof', 'checkpoint']));
    const { parent } = value;
    allow(parent.journalId === dataset && parent.ownerId === 'dummy-owner-' + hash(ownerId) &&
      parent.fileId === previous && parent.ordinal === Math.floor(index / 3) &&
      Number.isSafeInteger(parent.version) && parent.version > 0 && parent.version < 30_000 &&
      markerPattern.test(parent.proof) && markerPattern.test(parent.checkpoint) && value.marker === reserve(parent).marker);
    allow(value.phase !== 'active' || workbookId.test(value.fileId) && value.fileId !== rootId && value.fileId !== previous);
    return value;
  }

  async function volumeSlots(rootId: string, control: string) {
    const { ownerId } = await root(rootId);
    const answer = await send(topology(control, controlFields)) as { spreadsheetId?: string; developerMetadata?: {
      metadataId?: number; metadataKey?: string; metadataValue?: string; visibility?: string; location?: { spreadsheet?: boolean } }[] };
    allow(answer?.spreadsheetId === control && (answer.developerMetadata === undefined || Array.isArray(answer.developerMetadata)));
    const slots = [...(answer.developerMetadata ?? [])].sort((a, b) => (a?.metadataId ?? 0) - (b?.metadataId ?? 0));
    allow(slots.length <= 90);
    let previous = 'dummy-file-' + hash(rootId);
    const used = new Set([rootId, control]);
    const values: Handoff[] = [];
    for (const [index, row] of slots.entries()) {
      allow(row?.metadataId === index + 1 && row.metadataKey === 'gt2VolumeHandoff' &&
        row.visibility === 'PROJECT' && row.location?.spreadsheet === true);
      const value = handoff(row.metadataValue, rootId, ownerId, previous, index);
      if (index % 3) allow(encodeEqual(values[index - 1].parent, value.parent));
      if (value.phase === 'active') {
        allow(!used.has(value.fileId));
        used.add(value.fileId);
        previous = value.fileId;
      }
      values.push(value);
    }
    return { values, previous, ownerId };
  }

  async function authorize(id: string) {
    const found = await privateFile(id);
    const role = found.role;
    if (role.kind === 'root') return { ...found, pending: false };
    allow(id !== role.root);
    const slots = await rootSlots(role.root);
    if (role.kind === 'control') {
      allow(slots.length >= 2 && slots[0] === role.marker &&
        (slots.length === 3 ? slots[2] === canonicalDigest([role.marker, id]) : await find(related('control', role.root, role.marker)) === id));
      return { ...found, pending: slots.length === 2 };
    }
    const control = await activeControl(role.root, slots);
    allow(id !== control);
    const { values } = await volumeSlots(role.root, control);
    const active = values.find(entry => entry.phase === 'active' && entry.marker === role.marker);
    if (active?.phase === 'active') allow(active.fileId === id);
    else {
      const last = values.at(-1);
      allow(last?.phase === 'attempted' && last.marker === role.marker && await find(related('volume', role.root, role.marker)) === id);
    }
    return { ...found, pending: !active };
  }

  async function allowCreate(role: Role, properties: Properties) {
    if (role.kind === 'control') {
      const slots = await rootSlots(role.root);
      allow(slots.length === 2 && slots[0] === role.marker);
    }
    if (role.kind === 'volume') {
      const control = await activeControl(role.root, await rootSlots(role.root));
      const { values } = await volumeSlots(role.root, control);
      const last = values.at(-1);
      allow(last?.phase === 'attempted' && last.marker === role.marker);
    }
    if (await find(properties)) throw new AuthError(409);
    return digest(JSON.stringify(Object.entries(properties).sort(([a], [b]) => a.localeCompare(b))));
  }

  async function allowHandoff(id: string, rootId: string, metadata: { metadataId: number; metadataValue: string }) {
    const { values, ownerId, previous } = await volumeSlots(rootId, id);
    const index = metadata.metadataId - 1;
    allow(index <= values.length);
    if (index < values.length) {
      allow(encodeEqual(decode(metadata.metadataValue), values[index]));
      // A lost ACK is recovered by the client rereading the immutable slot.
      throw new AuthError(409);
    }
    const value = handoff(metadata.metadataValue, rootId, ownerId, previous, index);
    if (index % 3) allow(encodeEqual(values[index - 1].parent, value.parent));
    if (value.phase === 'active') {
      const candidate = (await privateFile(value.fileId)).role;
      allow(candidate.kind === 'volume' && candidate.root === rootId && candidate.marker === value.marker &&
        await find(related('volume', rootId, value.marker)) === value.fileId);
      const { parent } = value;
      try {
        await verifyCommittedHostedSeed(send, {
          marker: MARKER, fileId: 'dummy-file-' + hash(rootId), datasetId: dataset, ownerId: parent.ownerId,
        }, {
          fileId: value.fileId, ownerId: parent.ownerId, ordinal: parent.ordinal + 1, marker: value.marker, privateToOwner: true,
        }, parent);
      } catch (error) {
        if (error instanceof AuthError) throw error;
        throw new AuthError(403);
      }
    }
  }

  async function allowBootstrap(id: string, range: { namedRangeId: string; name: string }) {
    const slots = await rootSlots(id);
    const phase = ['reserve', 'attempt', 'active'].indexOf(range.namedRangeId.slice(bootstrap.length));
    const marker = range.name.slice(range.namedRangeId.length + 1);
    allow(phase >= 0 && phase <= slots.length);
    if (phase < slots.length) {
      allow(slots[phase] === marker);
    } else if (phase === 1) {
      allow(slots[0] === marker);
    } else if (phase === 2) {
      await activeControl(id, [...slots, marker]);
    }
  }

  return { authorize, allowCreate, allowHandoff, allowBootstrap, root };
}
