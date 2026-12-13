import type { WorkbookTransport } from '../client';
import type { Setup } from '../finance';
import { accessFor, bootstrap, verifyTrusted } from '../journal';
import type { Batch, ReadPlan, View } from '../journal';
import type { Archive, Fault } from '../mock';
import { SimulatedAcknowledgmentLoss } from '../mock';
import { DENSE_COLUMNS, DENSE_ROWS, readDenseCell, stageDenseWrites } from '../sheets-grid';
import type { StoredCell } from '../sheets-grid';
import { LIMIT, bytes, check, decode, encode, encodeEqual, guardFor } from '../wire';
import type { Active, Binding, Proof } from '../wire';
import { HostedWorkbookError, SheetsWorkbookError, TITLE, batchCall, decodeGrid, diagnoseHostedTopology, fileCreate, googleOwner,
  hostedDiagnosticsFields, hostedTopologyFields, maxVersion, metadataGuard, ownerBinding, readRequest,
  seedSheet, topology, updateCells, verifiedOwner, verifyGuards, workbookGrid } from './protocol';
import type { Call, Send, WorkbookProfile } from './protocol';
import { ProofHttpError, ProofHttpResponseTooLarge } from './http';

export { SimulatedAcknowledgmentLoss } from '../mock';
type Identity = Readonly<{ fileId: string; run: string; sheetId: number }>;
export type Invitation = Identity & Readonly<{ witness: Proof }>;
type Cells = Map<number, string | null>;

const records = (first: number, count: number) => Array.from({ length: count }, (_, n) => 'record/' + (first + n));
const series = (key: string, first: number, count: number) => Array.from({ length: count }, (_, n) => key + '/' + (first + n));
const core = ['access', 'proof', 'checkpoint'] as const;

function at(cells: Cells, offset: number) {
  const value = cells.get(offset);
  check(value !== undefined, 'Sel fisik belum diminta dari Sheets.');
  return value;
}

function batchWrites(batch: Batch): StoredCell[] {
  const version = batch.proof.head.version;
  return [...batch.cells, ['proof', encode(batch.proof)], ['checkpoint', batch.checkpoint], ['guard/' + version, encode(batch.guard)],
    ['record/' + version, batch.record], ...(batch.closed ? [[`manifest/${batch.closed.closed.segment}`, encode(batch.closed)] as const] : [])];
}

async function sendBatch(send: Send, call: Call, id: string, count: number) {
  const result = await send(call) as { spreadsheetId?: string; replies?: unknown[] };
  check(result?.spreadsheetId === id && Array.isArray(result.replies) && result.replies.length === count,
    'Respons batch belum pasti. Periksa kandidat pending.');
}

/** An isolated workbook with no default network port and no persisted credential or pending across profiles. */
export class RestProofWorkbook implements WorkbookTransport {
  private last?: { plan: string; cells: Cells; view: View };
  private staged?: { raw: string; call: Call; count: number; checked: Cells };

  private constructor(readonly binding: Binding, private readonly identity: Identity, private readonly send: Send, private readonly approvedOwner: string,
    private readonly beforeWrite: (() => Promise<void>) | undefined, private readonly profile: WorkbookProfile,
    private readonly authenticated?: Awaited<ReturnType<typeof googleOwner>>) {}

  static async create(run: string, setup: Setup, send: Send, approvedOwner: string, beforeWrite?: () => Promise<void>,
    bindCreated?: (fileId: string) => Promise<void>, profile: WorkbookProfile = 'proof') {
    await verifiedOwner(send, approvedOwner);
    const created = await send(fileCreate(run, profile)) as { id?: unknown };
    const fileId = created?.id;
    check(typeof fileId === 'string', 'Pembuatan dummy belum pasti. Jangan membuat ulang.');
    if (bindCreated) await bindCreated(fileId);
    const binding = await ownerBinding(send, fileId, run, approvedOwner, profile);
    const sheetId = seedSheet(fileId, await send(topology(fileId)));
    const initial = bootstrap(binding, setup);
    const cells = stageDenseWrites([...initial.cells, ['access', initial.access], ['proof', encode(initial.proof)],
      ['guard/0', encode(initial.guard)], ['checkpoint', initial.checkpoint], ['setup', encode(setup)]], () => null);
    const requests = [{ updateSheetProperties: { properties: { sheetId, title: TITLE, gridProperties: { rowCount: DENSE_ROWS, columnCount: DENSE_COLUMNS } },
      fields: 'title,gridProperties.rowCount,gridProperties.columnCount' } }, ...updateCells(sheetId, cells), metadataGuard(0, profile)];
    if (profile === 'pilot-actual' || profile === 'hosted-alpha' || profile === 'capacity-fixture') {
      check(encodeEqual(await ownerBinding(send, fileId, run, approvedOwner, profile), binding),
        'Kepemilikan privat berubah sebelum provisioning pilot.');
    }
    await sendBatch(send, batchCall(fileId, requests), fileId, requests.length);
    const identity = { fileId, run, sheetId };
    return { workbook: new RestProofWorkbook(binding, identity, send, approvedOwner, beforeWrite, profile),
      invitation: { ...identity, witness: initial.proof } satisfies Invitation };
  }

  static async openHosted(fileId: string, run: string, send: Send, account: string,
    authenticated?: Awaited<ReturnType<typeof googleOwner>>) {
    const profile = 'hosted-alpha';
    const binding = await ownerBinding(send, fileId, run, account, profile, authenticated);
    const response = await send(topology(fileId, hostedTopologyFields));
    try {
      const { sheetId } = workbookGrid(fileId, response);
      return new RestProofWorkbook(binding, { fileId, run, sheetId }, send, account, undefined, profile, authenticated);
    } catch (error) {
      if (!(error instanceof SheetsWorkbookError) || error.code === 'GT2-BOOK') throw error;
      let diagnostic = diagnoseHostedTopology(fileId, response);
      if (error.code === 'GT2-TAB' || error.code === 'GT2-SIZE') {
        // A secondary read never replaces the original compatibility rejection.
        const detail = await send(topology(fileId, hostedDiagnosticsFields)).catch(() => undefined);
        diagnostic = diagnoseHostedTopology(fileId, detail, true) ?? diagnostic;
      }
      throw new HostedWorkbookError(error, fileId, diagnostic);
    }
  }

  static async join(invitation: Invitation, send: Send, approvedOwner: string, beforeWrite?: () => Promise<void>,
    profile: WorkbookProfile = 'proof') {
    const { fileId, run, sheetId, witness } = structuredClone(invitation);
    check(Number.isSafeInteger(sheetId) && sheetId >= 0, 'ID sheet dummy tidak sah.');
    const binding = await ownerBinding(send, fileId, run, approvedOwner, profile);
    verifyTrusted(binding, witness);
    check(witness.head.version <= maxVersion(profile), 'Head berada di luar batas proof.');
    return new RestProofWorkbook(binding, { fileId, run, sheetId }, send, approvedOwner, beforeWrite, profile);
  }

  async recheckOwner() {
    await this.verifyFile();
  }

  hostedTerminalAnchor() {
    check(this.profile === 'hosted-alpha', 'Anchor rollover hanya untuk workbook Hosted.');
    return { fileId: this.identity.fileId, sheetId: this.identity.sheetId };
  }

  private async verifyFile(authenticated?: Awaited<ReturnType<typeof googleOwner>>) {
    const { fileId, run } = this.identity;
    check(encodeEqual(await ownerBinding(this.send, fileId, run, this.approvedOwner, this.profile, authenticated), this.binding),
      'Pemilik workbook berbeda.');
  }

  private async cells(addresses: readonly string[], includeMetadata = true) {
    const { fileId, sheetId } = this.identity;
    const request = readRequest(fileId, sheetId, addresses, includeMetadata);
    return decodeGrid(fileId, sheetId, request.ranges, await this.send(request.call), includeMetadata);
  }

  private head(cells: Cells, metadata: unknown[]) {
    const proof = decode<Proof>(readDenseCell('proof', offset => at(cells, offset)) ?? '');
    verifyTrusted(this.binding, proof);
    verifyGuards(metadata, proof.head.version, this.profile);
    return proof;
  }

  async read(plan: ReadPlan) {
    const { active, guard, manifest, row } = plan;
    const cap = maxVersion(this.profile);
    check([active.first, active.count, guard, manifest].every(Number.isSafeInteger) && active.first >= 1 && active.count >= 0 &&
      active.first + active.count <= cap + 1 && guard >= 0 && guard <= cap &&
      manifest >= -1 && manifest < cap && (row === undefined || Number.isSafeInteger(row) && row >= 1 && row <= cap) &&
      plan.cells.length <= 1024 && plan.cells.every(key => /^(ib|ih|t)\//.test(key) ||
        this.profile === 'pilot-fixture' && /^record\/[1-9][0-9]*$/.test(key) && Number(key.slice(7)) <= guard),
    'Rencana baca keluar dari batas proof.');
    const history = records(active.first, active.count);
    const keys = [...core, 'guard/' + guard, ...history, ...plan.cells, ...(manifest < 0 ? [] : ['manifest/' + manifest]),
      ...(row === undefined ? [] : ['record/' + row])];
    const { cells, metadata } = await this.cells(keys);
    this.head(cells, metadata);
    const get = (name: string) => readDenseCell(name, offset => at(cells, offset));
    const access = get('access'), proof = get('proof'), checkpoint = get('checkpoint');
    check(access !== null && proof !== null && checkpoint !== null, 'Identitas atau checkpoint workbook dummy hilang.');
    const view: View = { access, proof, checkpoint, guard: get('guard/' + guard), manifest: manifest < 0 ? null : get('manifest/' + manifest),
      active: history.map(get), row: row === undefined ? null : get('record/' + row), cells: plan.cells.map(key => [key, get(key)]) };
    this.last = { plan: encode(plan), cells, view };
    return JSON.stringify(view);
  }

  preflight(plan: ReadPlan, raw: string) {
    const last = this.last;
    check(last?.plan === encode(plan), 'Tidak ada respons fisik untuk batch dummy ini.');
    const batch = decode<Batch>(raw);
    verifyTrusted(this.binding, batch.proof);
    const previous = decode<Proof>(last.view.proof);
    check(batch.previous === previous.digest && batch.proof.head.version === previous.head.version + 1, 'Head batch dummy berubah.');
    const guard = metadataGuard(batch.proof.head.version, this.profile);
    const writes = batchWrites(batch);
    const physical = stageDenseWrites(writes, offset => at(last.cells, offset));
    const requests = [...updateCells(this.identity.sheetId, physical), guard];
    const call = batchCall(this.identity.fileId, requests);
    check(bytes(call.body!) <= LIMIT.batchBytes, 'Batch fisik dummy melampaui batas byte.');
    this.staged = { raw, call, count: requests.length, checked: last.cells };
  }

  restorePending(plan: ReadPlan, raw: string) {
    // A new transport after reload has no physical staging. Layout4 has already
    // checked the trusted prior head and recomputed the exact logical batch.
    if (this.staged?.raw !== raw) this.preflight(plan, raw);
  }

  async atomic(raw: string, fault?: Fault) {
    const staged = this.staged, last = this.last;
    check(staged?.raw === raw && last && staged.checked.size === last.cells.size &&
      [...staged.checked].every(([offset, value]) => last.cells.get(offset) === value),
    'Kandidat fisik berubah atau tidak lagi tersedia. Hentikan tanpa kirim ulang.');
    if (this.beforeWrite) await this.beforeWrite();
    if (fault === 'before') throw new Error('Simulasi putus sebelum pengiriman.');
    await sendBatch(this.send, staged.call, this.identity.fileId, staged.count);
    if (fault === 'after') throw new SimulatedAcknowledgmentLoss();
  }

  async proveAtomicRejection() {
    const initial = await this.cells(['proof', 'access', 'probe']);
    const head = this.head(initial.cells, initial.metadata);
    check(head.head.version < maxVersion(this.profile) &&
      readDenseCell('probe', offset => at(initial.cells, offset)) === null, 'Sel probe harus kosong dan run masih dalam batas.');
    // Write a reserved sentinel first, then attempt the already occupied version-zero guard.
    const alternate = stageDenseWrites([['probe', 'dummy-incomplete-atomic-batch']], () => null);
    const requests = [...updateCells(this.identity.sheetId, alternate), metadataGuard(0)];
    let rejection: unknown;
    try { await sendBatch(this.send, batchCall(this.identity.fileId, requests), this.identity.fileId, requests.length); }
    catch (error) { rejection = error; }
    const after = await this.cells(['proof', 'access', 'probe']);
    const access = (snapshot: Cells) => readDenseCell('access', offset => at(snapshot, offset));
    check(encodeEqual(this.head(after.cells, after.metadata), head) && access(initial.cells) === access(after.cells) &&
      readDenseCell('probe', offset => at(after.cells, offset)) === null, 'Batch cacat mengubah jurnal atau sel fixture. Hentikan proof.');
    check(rejection instanceof ProofHttpError && [400, 409].includes(rejection.status),
      'Penolakan atomik belum terbukti dari respons provider.');
    return rejection.status;
  }

  async readHistorySegment(trusted: Proof, range: Active) {
    verifyTrusted(this.binding, trusted);
    const { first, count, segment } = range;
    check([first, count, segment].every(Number.isSafeInteger) && first >= 1 && count >= 1 &&
      count <= LIMIT.operations && first + count - 1 <= trusted.head.version &&
      segment >= 0 && segment <= trusted.head.active.segment, 'Rentang histori di luar head yang diverifikasi.');
    await this.recheckOwner();
    const recordKeys = records(first, count);
    const guard = 'guard/' + trusted.head.version;
    const manifest = 'manifest/' + (segment - 1);
    const header = ['proof', 'access', guard, ...(segment > 0 ? [manifest] : [])];
    const readPage = async (page: string[]) => {
      const { cells, metadata } = await this.cells([...header, ...page]);
      const read = (key: string) => readDenseCell(key, offset => at(cells, offset));
      check(encodeEqual(this.head(cells, metadata), trusted) && read('access') === accessFor(this.binding) &&
        read(guard) === encode(guardFor(trusted)), 'Head, guard atau akses berubah saat membuka histori.');
      const rows = page.map(read);
      check(rows.every((row): row is string => row !== null), 'Entri histori tidak lengkap.');
      return { records: rows, manifest: segment > 0 ? read(manifest) : null };
    };

    try {
      return await readPage(recordKeys);
    } catch (error) {
      if (!(error instanceof ProofHttpResponseTooLarge) || this.profile !== 'hosted-alpha' || recordKeys.length <= 8) throw error;
    }
    // Match the bounded archive fallback. The caller verifies the full segment before exposing any rows.
    const result = await readPage(recordKeys.slice(0, 8));
    for (let start = 8; start < recordKeys.length; start += 8) {
      const page = await readPage(recordKeys.slice(start, start + 8));
      check(page.manifest === result.manifest, 'Manifest berubah saat membuka histori.');
      result.records.push(...page.records);
    }
    return result;
  }

  async exportRaw(ownership?: 'verify-again-after-read'): Promise<string> {
    // The adoption caller performs a fresh account and ownership check after the archive and head reads.
    await this.verifyFile(ownership === 'verify-again-after-read' ? this.authenticated : undefined);
    const initial = await this.cells([...core, 'setup']);
    const trusted = this.head(initial.cells, initial.metadata);
    const { version, active } = trusted.head;
    check(active.segment <= version, 'Jumlah segmen arsip tidak sah.');
    const read = (key: string) => readDenseCell(key, offset => at(initial.cells, offset));
    const setup = decode<Setup>(read('setup') ?? '');
    const checkpoint = read('checkpoint');
    check(typeof checkpoint === 'string', 'Checkpoint arsip hilang.');
    const rows: string[] = [], guards: string[] = [], manifests: string[] = [];
    let pageSize = this.profile === 'hosted-alpha' || this.profile === 'capacity-fixture' ? 16 : 8;
    for (let first = 0; first <= version;) {
      const count = Math.min(pageSize, version + 1 - first);
      const r = first === 0 ? records(1, count - 1) : records(first, count);
      const g = series('guard', first, count);
      const m = series('manifest', first, Math.max(0, Math.min(count, active.segment - first)));
      // The fixture validates the full metadata set at both boundaries. The
      // anchored head and the archive replay verify the intervening rows.
      const includeMetadata = this.profile !== 'pilot-fixture';
      const response = await this.cells(['proof', ...r, ...g, ...m], includeMetadata).catch((error: unknown) => {
        if (!(error instanceof ProofHttpResponseTooLarge) || count <= 8) throw error;
        // Retry the same read once at the original page size. Keep that size for the rest of this archive.
        pageSize = 8;
        return undefined;
      });
      if (!response) continue;
      const { cells: pageCells, metadata } = response;
      const sameHead = includeMetadata ? encodeEqual(this.head(pageCells, metadata), trusted)
        : readDenseCell('proof', offset => at(pageCells, offset)) === encode(trusted);
      check(sameHead, 'Head bergerak selama ekspor arsip.');
      function append(target: string[], names: string[]) {
        for (const key of names) {
          const literal = readDenseCell(key, offset => at(pageCells, offset));
          check(typeof literal === 'string', 'Bagian arsip terpotong.');
          target.push(literal);
        }
      }
      append(rows, r);
      append(guards, g);
      append(manifests, m);
      first += count;
    }
    const final = await this.cells(core);
    check(encodeEqual(this.head(final.cells, final.metadata), trusted) &&
      readDenseCell('checkpoint', offset => at(final.cells, offset)) === checkpoint &&
      readDenseCell('access', offset => at(final.cells, offset)) === read('access'), 'Head, checkpoint atau binding berubah selama ekspor.');
    return encode({ layout: 4, binding: this.binding, setup, proof: encode(trusted), checkpoint, records: rows, guards, manifests } satisfies Archive);
  }
}
