import { ProofHttpError } from '../../layout4/sheets-proof/http';
import { verifyPrivateOwner } from '../../layout4/sheets-proof/protocol';
import type { Send } from '../../layout4/sheets-proof/protocol';
import { check, decode, encode, encodeEqual } from '../../layout4/wire';
import type { ControlTransport } from '../handoff-control';
import type { Handoff } from '../transition';

const prefix = 'https://sheets.googleapis.com/v4/spreadsheets/';
const tag = 'gt2-rollover-fixture';
type FixturePart = 'parent' | 'control' | 'successor';
type ControlBinding = Awaited<ReturnType<ControlTransport['read']>>['binding'];

function sheetUrl(fileId: string) {
  check(/^[\w-]{15,150}$/.test(fileId), 'ID fixture tidak sah.');
  return prefix + fileId;
}

export async function verifyFixtureFile(send: Send, fileId: string, marker: string, part: FixturePart, ownerId: string) {
  sheetUrl(fileId);
  const result = await send({ channel: 'drive', url: 'https://www.googleapis.com/drive/v3/files/' + fileId +
    '?fields=id,mimeType,ownedByMe,trashed,isAppAuthorized,appProperties' }) as {
    id?: string; mimeType?: string; ownedByMe?: boolean; trashed?: boolean; isAppAuthorized?: boolean; appProperties?: object;
  };
  check(result.id === fileId && result.mimeType === 'application/vnd.google-apps.spreadsheet' &&
    result.ownedByMe === true && result.trashed === false && result.isAppAuthorized === true &&
    encodeEqual(result.appProperties, { gt2Continuity: marker, gt2FixturePart: part }), 'File di luar fixture yang disetujui.');
  await verifyPrivateOwner(send, fileId, id => id === ownerId);
}

export async function readFixtureReceipt(send: Send, fileId: string) {
  const query = new URLSearchParams({ ranges: 'A1', includeGridData: 'true',
    fields: 'spreadsheetId,sheets(data(rowData(values(userEnteredValue(stringValue)))) )'.replaceAll(' ', '') });
  const value = await send({ channel: 'reads', url: sheetUrl(fileId) + '?' + query }) as {
    spreadsheetId?: string; sheets?: { data?: { rowData?: { values?: { userEnteredValue?: { stringValue?: string } }[] }[] }[] }[];
  };
  const receipt = value.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.userEnteredValue?.stringValue;
  check(value.spreadsheetId === fileId && value.sheets?.length === 1 && typeof receipt === 'string',
    'Receipt fixture belum tersedia.');
  return receipt;
}

export function sheetsFixtureControl(send: Send, binding: ControlBinding, marker: string): ControlTransport {
  const url = sheetUrl(binding.fileId);
  const read = async (fileId: string, ids: readonly number[]) => {
    check(fileId === binding.fileId, 'Target kontrol berubah.');
    await verifyFixtureFile(send, fileId, marker, 'control', binding.ownerId);
    const raw = await send({ channel: 'reads',
      url: url + '?fields=spreadsheetId,developerMetadata(metadataId,metadataKey,metadataValue,visibility,location)' }) as {
      spreadsheetId?: string;
      developerMetadata?: { metadataId: number; metadataKey: string; metadataValue: string;
        visibility: string; location?: { spreadsheet?: boolean; locationType?: string } }[];
    };
    check(raw.spreadsheetId === fileId, 'ID kontrol Sheets berbeda.');
    const slots = (raw.developerMetadata ?? []).map(item => {
      check(item.metadataKey === tag && item.visibility === 'PROJECT' &&
        item.location?.spreadsheet === true && ids.includes(item.metadataId), 'Metadata kontrol berbeda.');
      return { id: item.metadataId, value: decode<Handoff>(item.metadataValue) };
    });
    return { binding, privateToOwner: true, slots };
  };

  return {
    read,
    async insert(fileId, slot) {
      check(fileId === binding.fileId && slot.id >= 1 && slot.id <= 3 && slot.value.parent.ordinal === 0,
        'Penulisan hanya untuk tiga slot fixture.');
      try {
        await send({ channel: 'writes', url: url + ':batchUpdate', body: JSON.stringify({
          requests: [{ createDeveloperMetadata: { developerMetadata: {
            metadataId: slot.id, metadataKey: tag, metadataValue: encode(slot.value),
            visibility: 'PROJECT', location: { spreadsheet: true },
          } } }],
        }) });
        return true;
      } catch (error) {
        if (!(error instanceof ProofHttpError) || ![400, 409].includes(error.status)) throw error;
        const state = await read(fileId, [1, 2, 3]);
        if (!state.slots.some(entry => entry.id === slot.id)) throw error;
        return false;
      }
    },
  };
}
