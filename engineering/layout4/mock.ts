import { identityAddresses, identityAt } from './identity';
import { bootstrap, sourceRecord, verifyTrusted } from './journal';
import type { Batch, ReadPlan, View } from './journal';
import type { RecordEntry, Setup } from './finance';
import { Cells, LIMIT, bytes, check, decode, describeSegment, digest, encode, encodeEqual, guardFor, hash, hashEntry } from './wire';
import type { Binding, Proof } from './wire';

export type Fault = 'before' | 'after';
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
  private access: string;
  private proof: string;
  private checkpoint: string;
  private readonly records: (string | null)[] = [];
  private readonly guards: (string | null)[];
  private readonly manifests: (string | null)[] = [];
  private readonly cells = new Map<string, string>();

  constructor(binding: Binding, setup: Setup, meter = new RequestMeter()) {
    const initial = bootstrap(binding, setup);
    this.binding = structuredClone(binding);
    this.setup = structuredClone(setup);
    this.meter = meter;
    this.access = initial.access;
    this.proof = encode(initial.proof);
    this.checkpoint = initial.checkpoint;
    this.guards = [encode(initial.guard)];
    for (const [address, raw] of initial.cells) if (raw !== null) this.cells.set(address, raw);
  }

  read(plan: ReadPlan, metered = true) {
    check(plan.active.count >= 0 && plan.active.count <= LIMIT.operations && plan.cells.length <= 1024, 'Rentang rutin melampaui batas.');
    const { first, count } = plan.active;
    if (metered) this.meter.request('read', bytes(JSON.stringify(plan)), plan.cells.length + count + 5 + Number(plan.row !== undefined));
    const view: View = {
      access: this.access, proof: this.proof, checkpoint: this.checkpoint, guard: this.guards[plan.guard] ?? null,
      manifest: this.manifests[plan.manifest] ?? null, row: plan.row === undefined ? null : this.records[plan.row - 1] ?? null,
      active: Array.from({ length: count }, (_, offset) => this.records[first - 1 + offset] ?? null),
      cells: plan.cells.map(key => [key, this.cells.get(key) ?? null]),
    };
    const raw = JSON.stringify(view);
    if (metered) this.meter.response(raw);
    return raw;
  }

  atomic(raw: string, fault?: Fault, metered = true) {
    check(bytes(raw) <= LIMIT.batchBytes, 'Batch mock melebihi batas.');
    const next = decode<Batch>(raw);
    check(bytes(next.record) <= LIMIT.recordBytes, 'Baris jurnal mock melebihi batas.');
    const record = decode<RecordEntry>(next.record);
    const { intent } = record;
    const target = intent.kind === 'correct' || intent.kind === 'cancel' ? intent.payload.target : null;
    const targetCells = target ? identityAddresses([target.event.id]) : [];
    if (metered) this.meter.request('write', bytes(raw), next.cells.length + 4 + Number(!!next.closed) + targetCells.length + Number(!!target));
    if (fault === 'before') throw new Error('Timeout mock sebelum batch.');
    const old = decode<Proof>(this.proof);
    const version = next.proof.head.version;
    check(next.previous === old.digest && version === old.head.version + 1 && this.guards[version] === undefined &&
      this.records[version - 1] === undefined, 'Konflik head atau guard versi sudah pernah digunakan.');
    verifyTrusted(this.binding, next.proof);
    check(this.access === encode({ binding: this.binding, permissions: ['owner'] }) &&
      this.guards[old.head.version] === encode(guardFor(old)), 'Akses atau guard awal tidak cocok.');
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
      const cells = new Cells(targetCells.map(key => [key, this.cells.get(key) ?? null]));
      const identity = identityAt(cells, old.head.index, id);
      check(identity?.kind === 'transaction' && !identity.inactiveBy && identity.version === target.version &&
        identity.entry === target.entry && identity.originalId === target.originalId,
      'Identitas transaksi asal berubah sebelum batch.');
      const source = sourceRecord(this.binding, this.records[identity.version - 1] ?? null, identity.version, identity.entry, id);
      check(encodeEqual(source.event, target.event), 'Fakta transaksi asal berbeda sebelum batch.');
    }
    const unrotatedBytes = bytes(next.closed ? encode({ ...record, segment }) : next.record);
    check(!!next.closed === (count === LIMIT.operations || old.head.active.size + unrotatedBytes + 1 > LIMIT.segmentBytes),
      'Ambang rotasi segmen mock tidak cocok.');
    const previousActive = this.records.slice(first - 1, first - 1 + count);
    check(previousActive.every(row => row !== null) && encodeEqual(describeSegment(segment, first, previousActive as string[]), old.head.active),
      'Segmen aktif berubah sebelum batch.');
    const expectedActive = next.closed ? describeSegment(segment + 1, version, [next.record]) :
      describeSegment(segment, first, [...previousActive as string[], next.record]);
    check(encodeEqual(expectedActive, next.proof.head.active) && (next.closed
      ? this.manifests[segment] === undefined && encodeEqual(next.closed, { previous: old.head.manifest, closed: old.head.active }) &&
        digest(next.closed) === next.proof.head.manifest
      : next.proof.head.manifest === old.head.manifest), 'Rotasi segmen mock tidak atomik.');
    // Every potentially failing check runs before the only synchronous publication of the batch.
    const proof = encode(next.proof);
    const guard = encode(next.guard);
    const manifest = next.closed && encode(next.closed);
    for (const [key, value] of next.cells) this.cells.set(key, value!);
    this.records[version - 1] = next.record;
    this.guards[version] = guard;
    if (manifest) this.manifests[segment] = manifest;
    this.checkpoint = next.checkpoint;
    this.proof = proof;
    if (fault === 'after') throw new Error('Timeout mock setelah batch.');
  }

  exportRaw() {
    check(this.access === encode({ binding: this.binding, permissions: ['owner'] }), 'Akses arsip workbook berubah.');
    this.meter.request('read', 0, this.records.length + this.guards.length + this.manifests.length + 3);
    const raw = encode({ layout: 4, binding: this.binding, setup: this.setup, proof: this.proof, checkpoint: this.checkpoint,
      records: this.records, guards: this.guards, manifests: this.manifests });
    this.meter.response(raw);
    return raw;
  }

  storage() {
    let cellBytes = 0;
    for (const [key, value] of this.cells) cellBytes += bytes(encode([key, value]));
    const sum = (rows: readonly (string | null)[]) => rows.reduce((total, raw) => total + bytes(raw ?? 'null'), 0);
    return { cells: this.cells.size, cellBytes, recordBytes: sum(this.records), guardBytes: sum(this.guards),
      manifestBytes: sum(this.manifests), checkpointBytes: bytes(this.checkpoint), segments: this.manifests.length + 1 };
  }

  // Deliberately mutable surface for fault-injection tests. Normal application entry points never use it.
  tamper(section: 'record' | 'guard' | 'manifest' | 'cell' | 'proof' | 'checkpoint' | 'access',
    address: string | number, value: string | null) {
    switch (section) {
      case 'record': this.records[Number(address) - 1] = value; break;
      case 'guard': this.guards[Number(address)] = value; break;
      case 'manifest': this.manifests[Number(address)] = value; break;
      case 'cell': if (value === null) this.cells.delete(String(address)); else this.cells.set(String(address), value); break;
      case 'proof': this.proof = value ?? ''; break;
      case 'checkpoint': this.checkpoint = value ?? ''; break;
      case 'access': this.access = value ?? ''; break;
    }
  }
}
