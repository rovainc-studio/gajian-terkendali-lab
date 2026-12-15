import { check, encodeEqual, hash } from '../engineering/layout4/wire';
import { DENSE_COLUMNS, DENSE_ROWS, denseOffsets } from '../engineering/layout4/sheets-grid';
import { ProofHttpError } from '../engineering/layout4/sheets-proof/http';
import type { WorkbookProfile } from '../engineering/layout4/sheets-proof/protocol';
import { appProperties, archivePageFields, gridFields, hostedDiagnosticsFields, hostedTopologyFields, MIME, TITLE, topologyFields } from '../engineering/layout4/sheets-proof/protocol';
import type { Call } from '../engineering/layout4/sheets-proof/protocol';

export const FILE = 'dummy-google-file-123';
export const RUN = '12345678-abcd-4abc-8abc-123456789012';
const owner = 'fictional-owner-permission';
const email = 'dummy-owner@example.invalid';
export const OWNER = hash(email);
type Guard = { metadataId: number; metadataKey: string; visibility: string; location: object };
type Range = { sheetId: number; startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number };
type Cell = { userEnteredValue?: { stringValue?: string; formulaValue?: string; numberValue?: number } };
type Request = { updateSheetProperties?: { properties: object; fields: string };
  updateCells?: { start: { sheetId: number; rowIndex: number; columnIndex: number }; rows: { values: Cell[] }[]; fields: string };
  createDeveloperMetadata?: { developerMetadata: Guard } };

function assert(condition: unknown): asserts condition {
  check(condition, 'Permintaan fixture REST tidak sesuai.');
}

export class SheetsProvider {
  constructor(private readonly profile: WorkbookProfile = 'proof', private readonly run = RUN) {
    this.identity = { id: FILE, mimeType: MIME, ownedByMe: true, trashed: false, isAppAuthorized: true,
      capabilities: { canEdit: true }, appProperties: appProperties(run, profile) };
  }
  readonly calls: Call[] = [];
  readonly identity;
  permissions: unknown = { permissions: [{ id: owner, type: 'user', role: 'owner' }] };
  principal = owner;
  email = email;
  cells = new Map<number, Cell>();
  guards = new Map<number, Guard>();
  changeRead?: (result: { sheets: { data: unknown[] }[] }) => void;
  failAck = false;
  refuseBeforeApply = false;
  violateAtomicity = false;
  private created = false;
  private seeded = false;

  tamper(address: string, value: Cell) {
    this.cells.set(denseOffsets([address])[0], value);
  }

  readonly send = async (call: Call): Promise<unknown> => {
    this.calls.push(call);
    const { origin, pathname, searchParams } = new URL(call.url);
    const channel = pathname.startsWith('/drive/') ? 'drive' : pathname.endsWith(':batchUpdate') ? 'writes' : 'reads';
    assert(call.channel === channel && origin === (channel === 'drive' ? 'https://www.googleapis.com' : 'https://sheets.googleapis.com'));
    const listing = this.profile === 'hosted-alpha' && pathname === '/drive/v3/files' && call.body === undefined;
    if (listing) {
      assert(searchParams.get('fields') === 'nextPageToken,incompleteSearch,files(id)' && searchParams.get('pageSize') === '2' &&
        searchParams.get('q')?.includes(appProperties(this.run, this.profile).gt2Dataset));
      return { files: this.created ? [{ id: FILE }] : [] };
    }
    assert((call.body !== undefined) === (pathname === '/drive/v3/files' || channel === 'writes' || pathname.endsWith(':getByDataFilter')));
    const body = call.body === undefined ? undefined : JSON.parse(call.body);
    if (pathname === '/drive/v3/files') {
      assert(!this.created);
      assert(searchParams.get('fields') === 'id');
      const name = this.profile === 'hosted-alpha' ? 'Gajian Terkendali Alpha' : TITLE;
      assert(encodeEqual(body, { name, mimeType: MIME, appProperties: appProperties(this.run, this.profile) }));
      this.created = true;
      return { id: FILE };
    }
    if (pathname === '/drive/v3/about') {
      assert(searchParams.get('fields') === 'user(permissionId,emailAddress)');
      return { user: { permissionId: this.principal, emailAddress: this.email } };
    }
    assert(this.created);
    if (pathname === '/drive/v3/files/' + FILE) {
      assert(searchParams.get('fields') === 'id,mimeType,ownedByMe,trashed,driveId,isAppAuthorized,appProperties,capabilities(canEdit)');
      return structuredClone(this.identity);
    }
    if (pathname === '/drive/v3/files/' + FILE + '/permissions') {
      assert(searchParams.get('includePermissionsForView') === 'published');
      assert(searchParams.get('fields') === 'nextPageToken,permissions(id,type,role,view,deleted)');
      return structuredClone(this.permissions);
    }
    const prefix = '/v4/spreadsheets/' + FILE;
    if (pathname === prefix) {
      const fields = searchParams.get('fields');
      if (this.profile === 'hosted-alpha' && (fields === hostedTopologyFields || fields === hostedDiagnosticsFields)) {
        const properties = this.seeded ? { sheetId: 0, title: TITLE, sheetType: 'GRID',
          gridProperties: { rowCount: DENSE_ROWS, columnCount: DENSE_COLUMNS } } :
          { sheetId: 0, title: 'Sheet1', sheetType: 'GRID', gridProperties: { rowCount: 1000, columnCount: 26 } };
        return { spreadsheetId: FILE, sheets: [{ properties }],
          ...(fields === hostedDiagnosticsFields && this.guards.size ? { developerMetadata: [...this.guards.values()] } : {}) };
      }
      assert(searchParams.get('fields') === topologyFields || this.profile === 'hosted-alpha' &&
        searchParams.get('fields') === 'spreadsheetId,sheets(properties(sheetId,sheetType))');
      return { spreadsheetId: FILE, sheets: [{ properties: { sheetId: 0, sheetType: 'GRID' } }] };
    }
    if (pathname === prefix + ':getByDataFilter') {
      const includeMetadata = searchParams.get('fields') === gridFields;
      assert(includeMetadata || this.profile === 'pilot-fixture' && searchParams.get('fields') === archivePageFields);
      assert(this.seeded);
      const data = (body.dataFilters as { gridRange: Range }[]).map(({ gridRange: range }) => {
        const { startRowIndex: row, endRowIndex, startColumnIndex: col, endColumnIndex: end, sheetId } = range;
        assert(sheetId === 0 && endRowIndex === row + 1 && row >= 0 && row < DENSE_ROWS && col >= 0 && end > col && end <= DENSE_COLUMNS);
        const values = Array.from({ length: end - col }, (_, i) => this.cells.get(row * DENSE_COLUMNS + col + i) ?? {});
        while (values.length && !values.at(-1)?.userEnteredValue) values.pop();
        return { ...(row ? { startRow: row } : {}), ...(col ? { startColumn: col } : {}),
          ...(values.length ? { rowData: [{ values }] } : {}) };
      }).reverse();
      const result = { spreadsheetId: FILE, ...(includeMetadata ? { developerMetadata: [...this.guards.values()] } : {}), sheets: [{
        properties: { sheetId: 0, title: TITLE, sheetType: 'GRID', gridProperties: { rowCount: DENSE_ROWS, columnCount: DENSE_COLUMNS } }, data,
      }] };
      this.changeRead?.(result);
      return structuredClone(result);
    }
    assert(pathname === prefix + ':batchUpdate');
    if (this.refuseBeforeApply) {
      this.refuseBeforeApply = false;
      throw new Error('Mock: batch not applied and response lost.');
    }
    const cells = new Map(this.cells), guards = new Map(this.guards);
    const requests = body.requests as Request[];
    const seed = !this.seeded;
    for (const [index, request] of requests.entries()) {
      if (request.updateSheetProperties) {
        assert(seed && index === 0);
        assert(encodeEqual(request.updateSheetProperties, {
          properties: { sheetId: 0, title: TITLE, gridProperties: { rowCount: DENSE_ROWS, columnCount: DENSE_COLUMNS } },
          fields: 'title,gridProperties.rowCount,gridProperties.columnCount',
        }));
      } else if (request.updateCells) {
        const { start, rows, fields } = request.updateCells;
        assert(start.sheetId === 0);
        assert(fields === 'userEnteredValue');
        assert(rows.length === 1);
        assert(start.rowIndex >= 0 && start.rowIndex < DENSE_ROWS && start.columnIndex >= 0 && start.columnIndex + rows[0].values.length <= DENSE_COLUMNS);
        for (const [column, value] of rows[0].values.entries()) {
          const offset = start.rowIndex * DENSE_COLUMNS + start.columnIndex + column;
          if (value.userEnteredValue) {
            assert(Object.keys(value.userEnteredValue).length === 1 && typeof value.userEnteredValue.stringValue === 'string');
            cells.set(offset, value);
          } else cells.delete(offset);
        }
      } else {
        const guard = request.createDeveloperMetadata!.developerMetadata;
        assert(index === requests.length - 1);
        assert(Number.isSafeInteger(guard.metadataId) && encodeEqual(guard, { metadataId: guard.metadataId, metadataKey: 'g', visibility: 'PROJECT', location: { spreadsheet: true } }));
        if (guards.has(guard.metadataId)) {
          if (this.violateAtomicity) this.cells = cells;
          throw new ProofHttpError(400, 'writes');
        }
        assert(guard.metadataId === guards.size + 1);
        guards.set(guard.metadataId, { ...guard, location: { spreadsheet: true, locationType: 'SPREADSHEET' } });
      }
    }
    this.cells = cells;
    this.guards = guards;
    this.seeded = true;
    if (this.failAck) {
      this.failAck = false;
      throw new Error('Mock: batch applied and response lost.');
    }
    return { spreadsheetId: FILE, replies: requests.map(() => ({})) };
  };
}
