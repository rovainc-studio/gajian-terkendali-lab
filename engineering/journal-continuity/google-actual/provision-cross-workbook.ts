import { check, digest, encode } from '../../layout4/wire';
import type { Send } from '../../layout4/sheets-proof/protocol';
import type { VolumeSeal } from '../transition';
import type { FixtureSelection } from './cross-workbook';
import { readFixtureReceipt, verifyFixtureFile } from './sheets-control';

const drive = 'https://www.googleapis.com/drive/v3/files';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';

// Caller must reserve one setup attempt before any POST. A partial result must
// be investigated by marker before issuing any further creates.
export async function provisionCrossWorkbookProbe(send: Send, ownerId: string, marker: string): Promise<FixtureSelection> {
  const create = async (part: 'parent' | 'control' | 'successor') => {
    const response = await send({ channel: 'drive', url: drive + '?fields=id', body: JSON.stringify({
      name: 'GT2 isolated rollover fixture ' + part + ' ' + marker.slice(0, 8),
      mimeType: 'application/vnd.google-apps.spreadsheet',
      appProperties: { gt2Continuity: marker, gt2FixturePart: part },
    }) }) as { id?: string };
    const id = response.id;
    check(typeof id === 'string' && /^[A-Za-z0-9_-]{15,150}$/.test(id), 'ID fixture Google tidak sah.');
    await verifyFixtureFile(send, id, marker, part, ownerId);
    return id;
  };
  const parent = await create('parent');
  const control = await create('control');
  const successor = await create('successor');
  check(new Set([parent, control, successor]).size === 3, 'ID fixture duplikat.');
  const seal: VolumeSeal = { journalId: marker, ownerId, fileId: parent, ordinal: 0, version: 1024,
    proof: digest(['isolated-fixture-proof', marker]), checkpoint: digest(['isolated-fixture-checkpoint', marker]) };
  const seed = async (id: string, body: string) => {
    const url = sheets + id;
    const workbook = await send({ channel: 'reads', url: url + '?fields=spreadsheetId,sheets(properties(sheetId)' + ')' }) as {
      spreadsheetId?: string; sheets?: { properties?: { sheetId?: number } }[];
    };
    const sheetId = workbook.sheets?.[0]?.properties?.sheetId;
    check(workbook.spreadsheetId === id && workbook.sheets?.length === 1 && Number.isInteger(sheetId), 'Grid fixture berbeda.');
    await send({ channel: 'writes', url: url + ':batchUpdate', body: JSON.stringify({ requests: [
      { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 },
        rows: [{ values: [{ userEnteredValue: { stringValue: body } }] }], fields: 'userEnteredValue' } },
    ] }) });
    check(await readFixtureReceipt(send, id) === body, 'Seed fixture tidak dikonfirmasi.');
  };
  await seed(parent, encode({ seal, fenced: true, pending: false }));
  await seed(successor, encode(seal));
  return { marker, parent, control, successor };
}
