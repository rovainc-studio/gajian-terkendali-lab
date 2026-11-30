import { canonicalJson, check } from '../archive';
import { checkBinding, checkOwner, DUMMY_MARKER } from '../sheets/schema';
import type { Binding, Row } from '../sheets/schema';
import { MAX_GUARDS, same } from './model';
import type { Entry, Tip } from './model';
import { compactGuard, FACT_HEADER, identity, makeBatch, MAX_FACT_ROWS, OP_HEADER, row, tabs, tipOf } from './sheet';
import type { Batch, Guard, Workbook } from './sheet';

export type Fault = 'before' | 'after';

/** Models the proposed API requests entirely in memory, with no HTTP transport. */
export class DummyWorkbook {
  private _owner: unknown;
  private readonly binding: Binding;
  private identityRows: Row[];
  private operations: Row[] = [row(OP_HEADER)];
  private facts: Row[] = [row(FACT_HEADER)];
  private metadata = new Map<number, Guard>();

  constructor(binding: Binding, entries: readonly Entry[]) {
    checkBinding(binding);
    this.binding = { ...binding };
    this._owner = {
      id: binding.fileId, mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, trashed: false,
      appProperties: { gt2Native: DUMMY_MARKER, gt2Dataset: binding.datasetId }, capabilities: { canEdit: true },
    };
    check(entries.length > 0, 'File dummy memerlukan genesa.');
    this.identityRows = identity(binding, tipOf(entries[0]));
    for (const entry of entries) this.apply(makeBatch(entry));
  }

  read(binding: Binding): Workbook {
    check(binding.fileId === this.binding.fileId && binding.datasetId === this.binding.datasetId, 'File dummy tidak terikat.');
    checkOwner(binding, this._owner);
    return structuredClone({ spreadsheetId: this.binding.fileId, sheetIds: tabs,
      identity: this.identityRows, operations: this.operations, facts: this.facts, metadata: [...this.metadata.values()] });
  }

  apply(batch: Batch, fault?: Fault) {
    if (fault === 'before') throw new Error('Simulasi request hilang sebelum commit.');
    const [operation, facts, head, create] = structuredClone(batch.requests);
    const guard = create?.createDeveloperMetadata?.developerMetadata;
    const id = guard?.metadataId;
    check(Number.isInteger(id) && id >= 1 && id <= MAX_GUARDS && same(guard, compactGuard(id - 1)), 'Guard dummy tidak sah.');
    check(!this.metadata.has(id), 'ID metadata duplikat. Seluruh batch ditolak.');
    check(this.metadata.size < MAX_GUARDS && operation.appendCells.sheetId === tabs.NativeOperations &&
      operation.appendCells.rows.length === 1 && facts.appendCells.sheetId === tabs.NativeFacts &&
      facts.appendCells.rows.length > 0 && this.facts.length + facts.appendCells.rows.length <= MAX_FACT_ROWS + 1 &&
      same(head.updateCells.start, { sheetId: tabs.NativeIdentity, rowIndex: 6, columnIndex: 1 }) &&
      head.updateCells.rows.length === 2 &&
      batch.requests.length === 4 && [operation.appendCells, facts.appendCells, head.updateCells]
        .every(request => request.fields === 'userEnteredValue'), 'Subrequest dummy tidak sah.');
    const [version, digest] = head.updateCells.rows.map(item => item.values[0]?.userEnteredValue.stringValue);
    const tip: Tip = { version: Number(version), digest };
    // All validation above precedes mutation. This models batch atomicity, not ownership of the underlying history.
    this.operations.push(...operation.appendCells.rows);
    this.facts.push(...facts.appendCells.rows);
    this.identityRows = identity(this.binding, tip);
    this.metadata.set(id, guard);
    if (fault === 'after') throw new Error('Simulasi respons hilang sesudah commit.');
  }

  /** Fixture-only out-of-band changes. They demonstrate where the guard and local proof differ. */
  simulateEdit(change: (book: Workbook) => Workbook) {
    const changed = change(this.read(this.binding));
    check(changed.spreadsheetId === this.binding.fileId && canonicalJson(changed.sheetIds) === canonicalJson(tabs),
      'Fixture edit harus memakai file dan tab yang sama.');
    this.identityRows = [...changed.identity];
    this.operations = [...changed.operations];
    this.facts = [...changed.facts];
    this.metadata = new Map((changed.metadata as readonly Guard[]).map(guard => [guard.metadataId, guard]));
  }

  simulateAccess(owner: unknown) {
    this._owner = owner;
  }
}
