import { identityAddresses, identityAt } from './identity';
import { bootstrap, readbackPlan, sourceRecord, verifyTrusted } from './journal';
import type { Batch, ReadPlan, View } from './journal';
import type { RecordEntry, Setup } from './finance';
import { LogicalGrid } from './sheets-grid';
import type { StoredCell, WorkbookGrid } from './sheets-grid';
import { Cells, LIMIT, bytes, check, decode, describeSegment, digest, encode, encodeEqual, guardFor, hash, hashEntry } from './wire';
import type { Binding, Proof } from './wire';

export type Fault = 'before' | 'after';
export class SimulatedAcknowledgmentLoss extends Error {
  constructor() { super('Simulasi respons hilang sesudah provider mengakui batch.'); }
}
const MINUTE = 60_000;

export class MockQuotaError extends Error {
  readonly status = 429;
  constructor(readonly retryAfterMs: number) { super('Batas permintaan mock 429. Periksa pending setelah jeda.'); }
}

export class ProjectQuota {
  private window = -1;
  private used = { read: 0, write: 0 };

  constructor(private readonly max = 300) {}
  permits(at: number, kind: 'read' | 'write') {
    const minute = Math.floor(at / MINUTE);
    if (minute !== this.window) { this.window = minute; this.used = { read: 0, write: 0 }; }
    return this.used[kind] < this.max;
  }
  record(kind: 'read' | 'write') { this.used[kind]++; }
}

export class RequestMeter {
  private window = -1;
  private used = { read: 0, write: 0 };
  private count = { reads: 0, writes: 0, denied: 0, requestedBytes: 0, readBytes: 0, writeBytes: 0, addressedCells: 0, virtualMs: 0 };

  constructor(private readonly quota?: { clock: () => number; perUser: number; project: ProjectQuota }) {}
  get totals() { return { ...this.count }; }

  request(kind: 'read' | 'write', size: number, cells: number) {
    const offset = (this.count.reads + this.count.writes) % 7;
    this.count.virtualMs += (kind === 'read' ? 80 : 110) + 20 * offset;
    this.count[kind === 'read' ? 'reads' : 'writes']++;
    this.count.requestedBytes += size;
    this.count.addressedCells += cells;
    if (kind === 'write') this.count.writeBytes += size;
    if (!this.quota) return;
    const { clock, perUser, project } = this.quota;
    const now = clock();
    const minute = Math.floor(now / MINUTE);
    if (minute !== this.window) { this.window = minute; this.used = { read: 0, write: 0 }; }
    if (this.used[kind] >= perUser || !project.permits(now, kind)) {
      this.count.denied++;
      throw new MockQuotaError(MINUTE - now % MINUTE + offset * 20);
    }
    this.used[kind]++;
    project.record(kind);
  }

  response(raw: string) { this.count.readBytes += bytes(raw); }
}

export type Archive = Readonly<{
  layout: 4; binding: Binding; setup: Setup; proof: string; checkpoint: string;
  records: readonly string[]; guards: readonly string[]; manifests: readonly string[];
}>;

export class MockWorkbook {
  readonly binding: Binding;
  readonly meter: RequestMeter;
  private readonly setup: Setup;
  constructor(binding: Binding, setup: Setup, meter = new RequestMeter(), private readonly grid: WorkbookGrid = new LogicalGrid()) {
    check(['access', 'proof', 'checkpoint', 'guard/0'].every(key => this.grid.get(key) === null),
      'Grid sintetis sudah diinisialisasi.');
    const initial = bootstrap(binding, setup);
    this.binding = structuredClone(binding);
    this.setup = structuredClone(setup);
    this.meter = meter;
    this.grid.prepare([['access', initial.access], ['proof', encode(initial.proof)], ['checkpoint', initial.checkpoint],
      ['guard/0', encode(initial.guard)], ...initial.cells]).publish();
  }

  private recordKeys(first: number, count: number) {
    return Array.from({ length: count }, (_, index) => 'record/' + (first + index));
  }

  private readGrid(keys: readonly string[], metered: boolean) {
    const physical = this.grid.meterRead?.(keys);
    if (physical && metered) this.meter.request('read', physical.requestBytes, physical.addressed);
    return physical;
  }

  private readKeys(plan: ReadPlan) {
    return ['access', 'proof', 'checkpoint', 'guard/' + plan.guard,
      ...(plan.manifest < 0 ? [] : ['manifest/' + plan.manifest]),
      ...(plan.row === undefined ? [] : ['record/' + plan.row]),
      ...this.recordKeys(plan.active.first, plan.active.count), ...plan.cells];
  }

  read(plan: ReadPlan, metered = true) {
    check(plan.active.count >= 0 && plan.active.count <= LIMIT.operations && plan.cells.length <= 1024, 'Rentang rutin melampaui batas.');
    const active = this.recordKeys(plan.active.first, plan.active.count);
    const guard = 'guard/' + plan.guard;
    const manifest = plan.manifest < 0 ? null : 'manifest/' + plan.manifest;
    const row = plan.row === undefined ? null : 'record/' + plan.row;
    const keys = this.readKeys(plan);
    const physical = this.readGrid(keys, metered);
    const get = (key: string) => physical ? physical.get(key) : this.grid.get(key);
    const view: View = {
      access: get('access')!, proof: get('proof')!, checkpoint: get('checkpoint')!, guard: get(guard),
      manifest: manifest ? get(manifest) : null, row: row ? get(row) : null,
      active: active.map(get), cells: plan.cells.map(key => [key, get(key)]),
    };
    const raw = JSON.stringify(view);
    if (metered) {
      if (!physical) this.meter.request('read', bytes(JSON.stringify(plan)), keys.length);
      if (physical) check(bytes(physical.response) <= LIMIT.routineBytes, 'Respons fisik melampaui batas.');
      this.meter.response(physical?.response ?? raw);
    }
    return raw;
  }

  preflight(plan: ReadPlan, raw: string) {
    if (this.grid.meterRead && this.grid.meterWrite) this.applyBatch(raw, undefined, false, plan);
  }

  atomic(raw: string, fault?: Fault, metered = true) {
    this.applyBatch(raw, fault, metered);
  }

  private applyBatch(raw: string, fault: Fault | undefined, metered: boolean, preflight?: ReadPlan) {
    check(bytes(raw) <= LIMIT.batchBytes, 'Batch mock melebihi batas.');
    const next = decode<Batch>(raw);
    check(bytes(next.record) <= LIMIT.recordBytes, 'Baris jurnal mock melebihi batas.');
    const record = decode<RecordEntry>(next.record);
    const { intent } = record;
    const target = intent.kind === 'correct' || intent.kind === 'cancel' ? intent.payload.target : null;
    const targetCells = target ? identityAddresses([target.event.id]) : [];
    if (metered && !this.grid.meterWrite) this.meter.request('write', bytes(raw), next.cells.length + 4 + Number(!!next.closed) + targetCells.length + Number(!!target));
    if (fault === 'before' && !this.grid.meterWrite) throw new Error('Timeout mock sebelum batch.');
    const old = decode<Proof>(this.grid.get('proof')!);
    const version = next.proof.head.version;
    check(next.previous === old.digest && version === old.head.version + 1 && this.grid.get('guard/' + version) === null &&
      this.grid.get('record/' + version) === null, 'Konflik head atau guard versi sudah pernah digunakan.');
    verifyTrusted(this.binding, next.proof);
    check(this.grid.get('access') === encode({ binding: this.binding, permissions: ['owner'] }) &&
      this.grid.get('guard/' + old.head.version) === encode(guardFor(old)), 'Akses atau guard awal tidak cocok.');
    check(encodeEqual(next.guard, guardFor(next.proof)) && hashEntry(this.binding, next.record) === next.guard.entry &&
      hash(next.checkpoint) === next.proof.head.state &&
      new Set(next.cells.map(([address]) => address)).size === next.cells.length &&
      next.cells.every(([address, value]) => /^(ib|ih|t)\//.test(address) && typeof value === 'string'),
    'Batch mock tidak lengkap.');
    const { segment, first, count } = old.head.active;
    check(record.version === version && record.previous === old.digest &&
      record.segment === segment + Number(!!next.closed), 'Baris jurnal tidak terhubung ke head dan segmen yang tepat.');
    if (target) {
      verifyTrusted(this.binding, old);
      const id = target.event.id;
      const cells = new Cells(targetCells.map(key => [key, this.grid.get(key)]));
      const identity = identityAt(cells, old.head.index, id);
      check(identity?.kind === 'transaction' && !identity.inactiveBy && identity.version === target.version &&
        identity.entry === target.entry && identity.originalId === target.originalId,
      'Identitas transaksi asal berubah sebelum batch.');
      const source = sourceRecord(this.binding, this.grid.get('record/' + identity.version), identity.version, identity.entry, id);
      check(encodeEqual(source.event, target.event), 'Fakta transaksi asal berbeda sebelum batch.');
    }
    const unrotatedBytes = bytes(next.closed ? encode({ ...record, segment }) : next.record);
    check(!!next.closed === (count === LIMIT.operations || old.head.active.size + unrotatedBytes + 1 > LIMIT.segmentBytes),
      'Ambang rotasi segmen mock tidak cocok.');
    const active = this.recordKeys(first, count);
    const previousActive = active.map(key => this.grid.get(key));
    check(previousActive.every(row => row !== null) && encodeEqual(describeSegment(segment, first, previousActive as string[]), old.head.active),
      'Segmen aktif berubah sebelum batch.');
    const expectedActive = next.closed ? describeSegment(segment + 1, version, [next.record]) :
      describeSegment(segment, first, [...previousActive as string[], next.record]);
    check(encodeEqual(expectedActive, next.proof.head.active) && (next.closed
      ? this.grid.get('manifest/' + segment) === null && encodeEqual(next.closed, { previous: old.head.manifest, closed: old.head.active }) &&
        digest(next.closed) === next.proof.head.manifest
      : next.proof.head.manifest === old.head.manifest), 'Rotasi segmen mock tidak atomik.');
    const writes: StoredCell[] = [...next.cells, ['record/' + version, next.record], ['guard/' + version, encode(next.guard)],
      ['checkpoint', next.checkpoint], ['proof', encode(next.proof)]];
    if (next.closed) writes.push(['manifest/' + segment, encode(next.closed)]);
    const staged = this.grid.prepare(writes);
    if ((metered || preflight) && staged.physical && this.grid.meterWrite) {
      const conditional = ['access', 'proof', 'guard/' + old.head.version, 'guard/' + version, 'record/' + version,
        ...(next.closed ? ['manifest/' + segment] : []), ...active, ...next.cells.map(([key]) => key), ...targetCells, ...(target ? ['record/' + target.version] : [])];
      const { payload, addressed } = this.grid.meterWrite(staged.physical, conditional);
      check(bytes(payload) <= LIMIT.batchBytes, 'Batch fisik melampaui batas.');
      if (preflight && this.grid.meterRead) {
        const before = this.grid.meterRead(this.readKeys(preflight));
        const after = this.grid.meterRead(this.readKeys(readbackPlan(next)), staged.physical);
        check(bytes(before.response) + bytes(after.response) <= LIMIT.routineBytes, 'Total respons fisik melampaui batas.');
      }
      if (metered) this.meter.request('write', bytes(payload), addressed);
    }
    if (fault === 'before') throw new Error('Timeout mock sebelum batch.');
    if (!preflight) staged.publish();
    if (fault === 'after') throw new Error('Timeout mock setelah batch.');
  }

  currentForEmulator() {
    const raw = this.grid.get('proof');
    const checkpoint = this.grid.get('checkpoint');
    check(raw && checkpoint, 'Bukti workbook hilang.');
    const proof = decode<Proof>(raw);
    verifyTrusted(this.binding, proof);
    check(hash(checkpoint) === proof.head.state, 'Snapshot workbook berbeda.');
    return { proof, checkpoint };
  }

  exportRaw() {
    check(this.grid.get('access') === encode({ binding: this.binding, permissions: ['owner'] }), 'Akses arsip workbook berubah.');
    const { records, guards, manifests, proof, checkpoint } = this.archiveCells();
    this.meter.request('read', 0, records.length + guards.length + manifests.length + 3);
    const raw = encode({ layout: 4, binding: this.binding, setup: this.setup, proof, checkpoint, records, guards, manifests });
    this.meter.response(raw);
    return raw;
  }

  private archiveCells() {
    const proof = this.grid.get('proof');
    check(proof, 'Bukti workbook hilang.');
    const trusted = decode<Proof>(proof);
    verifyTrusted(this.binding, trusted);
    const { head } = trusted;
    check(head.active.segment <= head.version, 'Segmen arsip melampaui head.');
    return { proof, checkpoint: this.grid.get('checkpoint')!,
      records: this.recordKeys(1, head.version).map(key => this.grid.get(key)),
      guards: Array.from({ length: head.version + 1 }, (_, index) => this.grid.get('guard/' + index)),
      manifests: Array.from({ length: head.active.segment }, (_, index) => this.grid.get('manifest/' + index)) };
  }

  storage() {
    const { records, guards, manifests, checkpoint } = this.archiveCells();
    const sum = (rows: readonly (string | null)[]) => rows.reduce((total, raw) => total + bytes(raw ?? 'null'), 0);
    return { ...this.grid.stats?.(), recordBytes: sum(records), guardBytes: sum(guards),
      manifestBytes: sum(manifests), checkpointBytes: bytes(checkpoint), segments: manifests.length + 1 };
  }

  // Deliberately mutable surface for fault-injection tests. Normal application entry points never use it.
  tamper(section: 'record' | 'guard' | 'manifest' | 'cell' | 'proof' | 'checkpoint' | 'access',
    address: string | number, value: string | null) {
    const key = section === 'cell' ? String(address) :
      section === 'record' || section === 'guard' || section === 'manifest' ? section + '/' + address : section;
    this.grid.prepare([[key, value]]).publish();
  }
}
