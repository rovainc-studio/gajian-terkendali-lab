import { reserve } from './transition';
import type { VolumeSeal } from './transition';
import { ProofHttpError } from '../layout4/sheets-proof/http';
import { batchCall, verifyPrivateOwner } from '../layout4/sheets-proof/protocol';
import type { Send } from '../layout4/sheets-proof/protocol';
import { check, digest, encodeEqual, hash } from '../layout4/wire';

const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const drive = 'https://www.googleapis.com/drive/v3/files';
const mimeType = 'application/vnd.google-apps.spreadsheet';
const prefix = 'GT2RolloverBootstrap';
const phases = ['reserve', 'attempt', 'active'] as const;
type Phase = typeof phases[number];
type Range = Readonly<{ sheetId: number; startRowIndex: number; endRowIndex: number;
  startColumnIndex: number; endColumnIndex: number }>;
type NamedRange = Readonly<{ namedRangeId: string; name: string; range: Range }>;
type Source = Readonly<{ seal: VolumeSeal; fileId: string; ownerId: string; sheetId: number }>;
type DriveFile = { id?: string; mimeType?: string; ownedByMe?: boolean; trashed?: boolean;
  isAppAuthorized?: boolean; appProperties?: Record<string, string> };
type Result = { status: 'waiting' | 'absent' } | { status: 'active'; fileId: string };
const waiting = { status: 'waiting' } as const;

function fileId(value: unknown): string {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]{15,150}$/.test(value), 'ID workbook rollover tidak sah.');
  return value;
}

/** At most one Drive create per verified terminal predecessor, even across devices.
 * Only named ranges are added to the predecessor. They reference an existing cell
 * without changing grid content, workbook topology or the legacy guard count.
 */
export async function bootstrapHostedControl(send: Send, source: Source, verifyTerminal: () => Promise<void>, readOnly = false): Promise<Result> {
  const { seal, sheetId } = source;
  check(seal.ordinal === 0 && Number.isInteger(sheetId) && sheetId >= 0, 'Anchor bootstrap Hosted tidak sah.');
  const root = fileId(source.fileId);
  check(seal.fileId === 'dummy-file-' + hash(root) && seal.ownerId === 'dummy-owner-' + hash(source.ownerId),
    'Anchor fisik atau pemilik bootstrap berbeda dari bukti Hosted.');
  const marker = reserve(seal).marker;
  const range = { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 };
  // Sheets can omit zero-valued coordinates in a GridRange response.
  const isAnchor = (actual?: Partial<Range>) => !!actual &&
    encodeEqual({ sheetId: 0, startRowIndex: 0, startColumnIndex: 0, ...actual }, range);
  const properties = { gt2ControlVersion: '1', gt2ControlRoot: root, gt2ControlMarker: marker };
  const identifier = (phase: Phase) => prefix + '_' + phase;
  const name = (phase: Phase, controlId?: string) => identifier(phase) + '_' +
    (controlId === undefined ? marker : digest([marker, controlId]));

  async function readSlots() {
    const answer = await send({ channel: 'reads', url: sheets + root + '?fields=spreadsheetId,namedRanges(namedRangeId,name,range)' }) as {
      spreadsheetId?: string; namedRanges?: NamedRange[];
    };
    check(answer?.spreadsheetId === root &&
      (answer.namedRanges === undefined || Array.isArray(answer.namedRanges)), 'Identitas rentang bootstrap berbeda.');
    const slots = (answer.namedRanges ?? []).filter(row => row.namedRangeId?.startsWith(prefix) || row.name?.startsWith(prefix));
    check(slots.length <= phases.length, 'Slot bootstrap ganda.');
    const ordered = phases.map(phase => slots.find(row => row.namedRangeId === identifier(phase)));
    const count = ordered.findIndex(row => row === undefined);
    const length = count === -1 ? phases.length : count;
    check(length === slots.length && ordered.slice(0, length).every((entry, index) => entry && isAnchor(entry.range) &&
      (index < 2 ? entry.name === name(phases[index]) : /^GT2RolloverBootstrap_active_[a-f0-9]{64}$/.test(entry.name))),
      'Rantai slot bootstrap berbeda.');
    return ordered.slice(0, length) as NamedRange[];
  }

  async function append(phase: Phase, controlId?: string) {
    await verifyTerminal();
    const id = identifier(phase);
    const expected = name(phase, controlId);
    const call = batchCall(root, [{ addNamedRange: { namedRange: { namedRangeId: id, name: expected, range } } }]);
    try {
      const answer = await send(call) as { spreadsheetId?: string; replies?: { addNamedRange?: { namedRange?: NamedRange } }[] };
      const response = answer?.replies?.[0]?.addNamedRange?.namedRange;
      check(answer?.spreadsheetId === root && answer.replies?.length === 1 &&
        response?.namedRangeId === id && response.name === expected && isAnchor(response.range),
        'ACK bootstrap rangkaian hilang. Baca ulang sebelum melanjutkan.');
      return true;
    } catch (error) {
      if (!(error instanceof ProofHttpError) || ![400, 409].includes(error.status)) throw error;
      if (!(await readSlots()).some(row => row.namedRangeId === id)) throw error;
      return false;
    }
  }

  async function discover() {
    const query = new URLSearchParams({
      q: "trashed = false and 'me' in owners and mimeType = '" + mimeType + "' and " +
        Object.entries(properties).map(([key, value]) => "appProperties has { key='" + key + "' and value='" + value + "' }").join(' and '),
      fields: 'nextPageToken,incompleteSearch,files(id)', pageSize: '2', corpora: 'user', spaces: 'drive',
    });
    const answer = await send({ channel: 'drive', url: drive + '?' + query }) as {
      files?: DriveFile[]; nextPageToken?: string; incompleteSearch?: boolean;
    };
    if (answer?.incompleteSearch || answer?.nextPageToken || !Array.isArray(answer?.files)) return undefined;
    check(answer.files.length <= 1, 'Terdapat lebih dari satu workbook kontrol untuk induk yang sama.');
    if (answer.files.length === 0) return null;
    const id = fileId(answer.files[0].id);
    check(id !== root, 'Workbook kontrol menunjuk ke induk.');
    const file = await send({ channel: 'drive', url: drive + '/' + id +
      '?fields=id,mimeType,ownedByMe,trashed,isAppAuthorized,appProperties' }) as DriveFile;
    check(file?.id === id && file.mimeType === mimeType && file.ownedByMe === true && file.trashed === false &&
      file.isAppAuthorized === true && encodeEqual(file.appProperties, properties), 'Marker atau identitas workbook kontrol berbeda.');
    await verifyPrivateOwner(send, id, owner => owner === source.ownerId);
    return id;
  }

  await verifyTerminal();
  const slots = await readSlots();
  if (slots.length === 3) {
    const id = await discover();
    check(id && slots[2].name === name('active', id), 'Pointer kontrol aktif berbeda atau belum terbaca.');
    return { status: 'active', fileId: id };
  }
  if (readOnly) {
    if (slots.length > 0) return waiting;
    check(await discover() === null, 'Kontrol ditemukan tanpa anchor tepercaya atau pencarian belum lengkap.');
    return { status: 'absent' };
  }
  if (slots.length === 0 && !await append('reserve')) return waiting;
  let acknowledgedId: string | undefined;
  if (slots.length < 2) {
    const existing = await discover();
    if (existing === undefined) return waiting;
    if (existing !== null) {
      check((await readSlots()).length >= 2, 'Workbook kontrol sudah ada sebelum izin pembuatan.');
      return waiting;
    }
    if (!await append('attempt')) return waiting;
    // An unacknowledged create never grants a second attempt. Only discover can resume it.
    const created = await send({ channel: 'drive', url: drive + '?fields=id', body: JSON.stringify({
      name: 'Gajian Terkendali · Kontrol Jurnal', mimeType, appProperties: properties,
    }) }) as DriveFile;
    acknowledgedId = fileId(created?.id);
    check(acknowledgedId !== root, 'Respons pembuatan workbook kontrol tidak sah.');
  }
  const id = await discover();
  if (!id) return waiting;
  check(!acknowledgedId || id === acknowledgedId, 'Hasil pencarian tidak cocok dengan workbook kontrol yang dibuat.');
  await append('active', id);
  const confirmed = await readSlots();
  check(confirmed.length === 3 && confirmed[2].name === name('active', id), 'Pointer workbook kontrol tidak terkonfirmasi.');
  return { status: 'active', fileId: id };
}
