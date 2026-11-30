import { PreviewController } from '../../src/native-preview/controller';
import type { TransactionDraft } from '../../src/native-preview/controller';
import { attest, canonicalJson } from '../../src/native-preview/alpha/archive';
import type { Archive } from '../../src/native-preview/alpha/archive';
import { sheetTextCell } from '../../src/native-preview/alpha/sheet-literals';
import type { ReadPort } from '../../src/native-preview/alpha/sheets/read-port';
import { DUMMY_MARKER, factsHeader, identityRows, makeRevisionBatch, nativeTabs, operationsHeader, tabNames } from '../../src/native-preview/alpha/sheets/schema';
import type { Batch, Binding, Guard, Row } from '../../src/native-preview/alpha/sheets/schema';

export const binding: Binding = { fileId: 'gt2-test-dummy-file', datasetId: 'gt2-dummy-dataset' };
const clock = () => new Date('2026-11-30T17:10:00.000Z');

export function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

export function setup() {
  const controller = new PreviewController(clock);
  controller.setSetupDate('2026-11-28');
  unwrap(controller.addAccount('Tabungan uji', 'savings'));
  const savings = controller.setup.accounts[1].id;
  controller.setOpening('rekening-awal', '-100000');
  controller.setOpening(savings, '20000');
  unwrap(controller.confirmSetup(0));
  return { controller, savings };
}

export function post(controller: PreviewController, fields: Partial<TransactionDraft> = {}) {
  const id = 'transaction-' + (controller.snapshot.version + 1);
  unwrap(controller.post({
    id, expectedVersion: controller.snapshot.version,
    draft: { kind: 'income', date: '2026-11-29', account: 'rekening-awal', destination: '',
      amount: '12345678901', fee: '', categoryId: 'income-salary', note: '=1+1 📒', ...fields },
  }));
  return id;
}

export const archiveOf = (controller: PreviewController): Archive => ({ ...controller.exportArchive(), datasetId: binding.datasetId });
export const proofOf = async (archive: Archive) => ({ fileId: binding.fileId, witness: await attest(archive) });

export function owner() {
  return { id: binding.fileId, mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true,
    trashed: false, appProperties: { gt2Native: DUMMY_MARKER, gt2Dataset: binding.datasetId },
    capabilities: { canEdit: true } };
}

type ReplyLoss = 'before' | 'after';
type Request = Batch['requests'][number];

export class DummySheets {
  operations: Row[] = [{ values: operationsHeader.map(sheetTextCell) }];
  facts: Row[] = [{ values: factsHeader.map(sheetTextCell) }];
  metadata = new Map<number, Guard>();

  readonly read: ReadPort = {
    drive: async () => owner(),
    topology: async () => this.topology(),
    workbook: async () => this.workbook(),
  };

  topology() {
    return { spreadsheetId: binding.fileId, sheets: tabNames.map(title => {
      const tab = nativeTabs[title];
      return { properties: { title, sheetId: tab.id, sheetType: 'GRID',
        gridProperties: { rowCount: tab.rows, columnCount: tab.columns } } };
    }) };
  }

  workbook() {
    const tabRows = { NativeIdentity: identityRows(binding).map(values => ({ values: values.map(sheetTextCell) })),
      NativeOperations: this.operations, NativeFacts: this.facts };
    return structuredClone({ ...this.topology(), sheets: this.topology().sheets.map(sheet => ({
      ...sheet, data: [{ rowData: tabRows[sheet.properties.title] }],
    })), developerMetadata: [...this.metadata.values()].reverse() });
  }

  // Models the documented atomics and spreadsheet-wide uniqueness, including guard-last failures.
  // This deliberately has no external write transport and no access to the independent witness.
  apply(requests: readonly Request[], loss?: ReplyLoss) {
    if (loss === 'before') throw new Error('Lost request before application');
    const metadata = new Map(this.metadata);
    const operations = [...this.operations];
    const facts = [...this.facts];
    for (const request of structuredClone(requests)) {
      if ('createDeveloperMetadata' in request) {
        const guard = request.createDeveloperMetadata.developerMetadata;
        if (metadata.has(guard.metadataId)) throw new Error('Duplicate metadata ID');
        metadata.set(guard.metadataId, guard);
      } else {
        const { sheetId, rows } = request.appendCells;
        if (sheetId === nativeTabs.NativeOperations.id) operations.push(...rows);
        else if (sheetId === nativeTabs.NativeFacts.id) facts.push(...rows);
        else throw new Error('Unknown sheet ID');
      }
    }
    this.metadata = metadata;
    this.operations = operations;
    this.facts = facts;
    if (loss === 'after') throw new Error('Lost response after application');
  }

  async seed(archive: Archive) {
    const proof = await proofOf(archive);
    for (const [index, row] of archive.revisions.entries()) {
      this.apply(makeRevisionBatch(binding, row, proof.witness.revisions[index].hash).requests);
    }
    return proof;
  }
}

export async function cloneFrom(raw: string, witness: Awaited<ReturnType<typeof proofOf>>['witness']) {
  const controller = new PreviewController(clock);
  await controller.restore({ raw, witness });
  return controller;
}

export const rawOf = (controller: PreviewController) => canonicalJson(archiveOf(controller));
