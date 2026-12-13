import { hostedVolumeSheetId, hostedVolumeStorage } from './hosted-volume-storage';
import { bindHandoffControl } from './handoff-control';
import type { ControlTransport } from './handoff-control';
import { advanceContinuity, reserve } from './transition';
import type { Child, Handoff, VolumeSeal } from './transition';
import { ProofHttpError } from '../layout4/sheets-proof/http';
import { batchCall, verifyPrivateOwner } from '../layout4/sheets-proof/protocol';
import type { Send } from '../layout4/sheets-proof/protocol';
import { check, decode, encode, encodeEqual, hash } from '../layout4/wire';
import type { Binding, Proof } from '../layout4/wire';

const mime = 'application/vnd.google-apps.spreadsheet';
const drive = 'https://www.googleapis.com/drive/v3/files';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const slotKey = 'gt2VolumeHandoff';

type Target = Readonly<{ rootId: string; controlId: string; principal: string; rootSeal: VolumeSeal; parent: VolumeSeal; binding: Binding;
  witness: Proof; checkpoint: string }>;
type DriveIdentity = { id?: string; mimeType?: string; ownedByMe?: boolean; trashed?: boolean;
  isAppAuthorized?: boolean; appProperties?: Record<string, string> };
type Storage = ReturnType<typeof hostedVolumeStorage>;

function safeId(value: unknown) {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]{15,150}$/.test(value), 'ID file Hosted tidak sah.');
  return value;
}

async function readControlSlots(send: Send, id: string) {
  const result = await send({ channel: 'reads', url: sheets + safeId(id) +
    '?prettyPrint=false&fields=spreadsheetId,developerMetadata(metadataId,metadataKey,metadataValue,visibility,location)' }) as {
    spreadsheetId?: string;
    developerMetadata?: { metadataId: number; metadataKey: string; metadataValue: string; visibility: string;
      location?: { spreadsheet?: boolean; locationType?: string } }[];
  };
  check(result?.spreadsheetId === id && (result.developerMetadata === undefined || Array.isArray(result.developerMetadata)),
    'Workbook kontrol tidak cocok.');
  const ids = new Set<number>();
  return (result.developerMetadata ?? []).map(item => {
    check(item.metadataKey === slotKey && item.visibility === 'PROJECT' && item.location?.spreadsheet === true &&
      Number.isSafeInteger(item.metadataId) && item.metadataId > 0 && !ids.has(item.metadataId), 'Metadata workbook kontrol berbeda.');
    ids.add(item.metadataId);
    return { id: item.metadataId, value: decode<Handoff>(item.metadataValue) };
  });
}

export async function verifyHostedHandoffs(send: Send, controlId: string,
  witnesses: readonly Extract<Handoff, { phase: 'active' }>[]) {
  const slots = new Map((await readControlSlots(send, controlId)).map(slot => [slot.id, slot.value]));
  for (const [index, witness] of witnesses.entries()) {
    const start = index * 3 + 1;
    const reservation = reserve(witness.parent);
    check(witness.parent.ordinal === index &&
      encodeEqual(slots.get(start) ?? null, { ...reservation, phase: 'reserved' }) &&
      encodeEqual(slots.get(start + 1) ?? null, { ...reservation, phase: 'attempted' }) &&
      encodeEqual(slots.get(start + 2) ?? null, witness), 'Pointer penerus aktif berubah.');
  }
}

export async function prepareHostedSuccessor(send: Send, target: Target, verifyTerminal: () => Promise<void>, readOnly = false) {
  const { parent, binding, rootId, controlId, principal, rootSeal } = target;
  check(safeId(rootId) !== safeId(controlId) && rootSeal.fileId === binding.fileId && binding.fileId === 'dummy-file-' + hash(rootId) && rootSeal.ordinal === 0 &&
    parent.ownerId === binding.ownerId && parent.journalId === binding.datasetId &&
    parent.proof === target.witness.digest && parent.version === target.witness.head.version,
  'Binding Hosted tidak cocok dengan kontrol.');
  const marker = reserve(parent).marker;
  const controlProps = { gt2ControlVersion: '1', gt2ControlRoot: rootId, gt2ControlMarker: reserve(rootSeal).marker };
  const successorProps = { gt2VolumeVersion: '1', gt2VolumeRoot: rootId, gt2VolumeMarker: marker };

  async function verifyFile(id: string, properties: Record<string, string>) {
    const result = await send({ channel: 'drive', url: drive + '/' + safeId(id) +
      '?fields=id,mimeType,ownedByMe,trashed,isAppAuthorized,appProperties' }) as DriveIdentity;
    check(result?.id === id && result.mimeType === mime && result.ownedByMe === true && result.trashed === false &&
      result.isAppAuthorized === true && encodeEqual(result.appProperties, properties), 'File Hosted bukan bagian rantai yang diotorisasi.');
    await verifyPrivateOwner(send, id, owner => owner === principal);
  }

  const controlBinding = { fileId: controlId, journalId: parent.journalId, ownerId: parent.ownerId };
  const controller: ControlTransport = {
    async read(id, ids) {
      check(id === controlId, 'Target kontrol berubah.');
      await verifyFile(id, controlProps);
      const slots = await readControlSlots(send, id);
      return { binding: controlBinding, privateToOwner: true, slots: slots.filter(slot => ids.includes(slot.id)) };
    },
    async insert(id, slot) {
      check(id === controlId && slot.id > parent.ordinal * 3 && slot.id <= (parent.ordinal + 1) * 3, 'Slot kontrol Hosted di luar rollout awal.');
      await verifyFile(id, controlProps);
      const request = { createDeveloperMetadata: { developerMetadata: { metadataId: slot.id, metadataKey: slotKey,
        metadataValue: encode(slot.value), visibility: 'PROJECT', location: { spreadsheet: true } } } };
      try {
        const answer = await send(batchCall(id, [request])) as { spreadsheetId?: string; replies?: unknown[] };
        check(answer?.spreadsheetId === id && answer.replies?.length === 1, 'ACK pointer belum pasti.');
        return true;
      } catch (error) {
        if (!(error instanceof ProofHttpError) || ![400, 409].includes(error.status)) throw error;
        if (!(await controller.read(id, [slot.id])).slots.some(entry => entry.id === slot.id)) throw error;
        return false;
      }
    },
  };

  const pinned = new Map<string, { child: Child; storage: Storage }>();
  async function volume(id: string) {
    check(safeId(id) !== rootId && id !== controlId && id !== parent.fileId, 'ID penerus sama dengan induk atau kontrol.');
    const existing = pinned.get(id);
    if (existing) return existing;
    await verifyFile(id, successorProps);
    const child = { fileId: id, marker, ownerId: parent.ownerId, ordinal: parent.ordinal + 1, privateToOwner: true };
    const storage = hostedVolumeStorage(send, binding, child, parent, await hostedVolumeSheetId(send, id),
      () => verifyFile(id, successorProps));
    const file = { child, storage };
    pinned.set(id, file);
    return file;
  }

  const readParent = async () => {
    await verifyTerminal();
    return { seal: parent, fenced: true, pending: false };
  };
  const control = bindHandoffControl(controller, controlBinding, parent, readParent);
  async function findChildren(expectedMarker: string) {
    check(expectedMarker === marker, 'Marker pencarian penerus berbeda.');
    const q = new URLSearchParams({
      q: "trashed = false and 'me' in owners and mimeType = '" + mime + "' and " +
        Object.entries(successorProps).map(([key, value]) => "appProperties has { key='" + key + "' and value='" + value + "' }").join(' and '),
      fields: 'nextPageToken,incompleteSearch,files(id)', pageSize: '2', corpora: 'user', spaces: 'drive',
    });
    const answer = await send({ channel: 'drive', url: drive + '?' + q }) as {
      files?: { id?: string }[]; nextPageToken?: string; incompleteSearch?: boolean;
    };
    if (answer?.incompleteSearch || answer?.nextPageToken || !Array.isArray(answer?.files)) return { complete: false, files: [] };
    check(answer.files.length <= 1, 'Terdapat lebih dari satu kandidat penerus.');
    if (answer.files.length === 0) return { complete: true, files: [] };
    const id = safeId(answer.files[0].id);
    const { child, storage } = await volume(id);
    const seeded = await storage.readHead();
    return { complete: true, files: [{ ...child, seed: seeded ? parent : undefined }] };
  }
  async function boundSuccessor(witness: Extract<Handoff, { phase: 'active' }>) {
    const { storage } = await volume(witness.fileId);
    return { status: 'active' as const, fileId: witness.fileId, storage, witness };
  }
  async function existingSuccessor() {
    await verifyTerminal();
    const witness = await control.readHandoff(parent.fileId);
    if (witness && witness.phase !== 'active') return { status: 'waiting' as const };
    const discovery = await findChildren(marker);
    check(discovery.complete, 'Pencarian buku lanjutan belum lengkap untuk rollback.');
    if (!witness) {
      check(discovery.files.length === 0, 'Volume penerus ditemukan tanpa pointer tepercaya.');
      return { status: 'absent' as const };
    }
    const child = discovery.files[0];
    check(child?.fileId === witness.fileId && child.seed, 'Pointer rollback tidak menunjuk ke volume yang memiliki seed.');
    return boundSuccessor(witness);
  }
  if (readOnly) return existingSuccessor();
  const outcome = await advanceContinuity({
    ...control,
    readParent,
    findChildren,
    async createChild(reservation) {
      check(reservation.marker === marker, 'Penanda pembuatan penerus berubah.');
      const answer = await send({ channel: 'drive', url: drive + '?fields=id', body: JSON.stringify({
        name: 'Gajian Terkendali · Jurnal Lanjutan', mimeType: mime, appProperties: successorProps,
      }) }) as { id?: string };
      const id = safeId(answer?.id);
      check(id !== rootId && id !== controlId, 'Identitas penerus tidak sah.');
    },
    async confirmSeed(id, reservation) {
      check(reservation.marker === marker, 'Penanda seed berubah.');
      await verifyTerminal();
      const { storage } = await volume(id);
      await storage.seed({ proof: target.witness, checkpoint: target.checkpoint });
    },
  }, parent);
  if (outcome.status !== 'active') return outcome;
  const witness = await control.readHandoff(parent.fileId);
  check(witness?.phase === 'active' && witness.fileId === outcome.fileId, 'Pointer aktif belum terbaca balik.');
  return boundSuccessor(witness);
}
