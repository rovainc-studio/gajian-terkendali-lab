import { resolveBusinessDate } from '../../engineering/m3_1-native/business-date';
import { check } from '../native-preview/alpha/archive';
import { matchesLocal, MemoryCheckpointStore } from '../native-preview/alpha/incremental/checkpoint';
import type { LocalState } from '../native-preview/alpha/incremental/checkpoint';
import type { Binding } from '../native-preview/alpha/sheets/schema';
import type { PreviewSnapshot } from '../native-preview/controller';
import type { ReviewChange, ReviewRoot } from './incremental-format';
import { newReviewWorkbook, ReviewIncremental, verifyReviewBackup } from './incremental-mock';
import { actorId } from './notebook';
import type { Action, Workspace } from './notebook';

class SessionProof extends MemoryCheckpointStore {
  private candidate?: ReviewChange;

  override compareAndSet(expected: LocalState | undefined, next: LocalState, change?: ReviewChange) {
    if (!super.compareAndSet(expected, next)) return false;
    this.candidate = next.pending ? structuredClone(change) : undefined;
    return true;
  }

  readCandidate(expected: LocalState) {
    return matchesLocal(this.read(), expected) ? structuredClone(this.candidate) : undefined;
  }
}

export function currentWorkspace(workspace: Workspace, recordedAt: string) {
  const day = resolveBusinessDate(recordedAt);
  check(day.ok, 'Tanggal bisnis perangkat tidak sah.');
  const today = day.value < workspace.native.today ? workspace.native.today : day.value;
  return today === workspace.native.today ? workspace : { ...workspace, native: { ...workspace.native, today } };
}

export class DailySession {
  private constructor(private readonly binding: Binding, private readonly proof: SessionProof,
    private readonly store: ReviewIncremental, readonly clock: () => Date, readonly initial: Workspace, readonly openedAt: string) {}

  static async begin(native: PreviewSnapshot, day: number, clock: () => Date) {
    const baseline = native.baseline;
    check(baseline.status === 'confirmed', 'Konfirmasi saldo awal sebelum memulai.');
    const { recordedAt, operationId, balances } = baseline.confirmation;
    const root: readonly [ReviewRoot, ReviewRoot] = [
      { id: 'genesis', kind: 'genesis', actorId, recordedAt, payload: { categories: native.categories } },
      { id: operationId, kind: 'baseline', actorId, recordedAt, payload: {
        date: baseline.date, balances, accounts: native.accounts.map(({ id, label, type }) => ({ id, label, type })),
      } },
    ];
    const binding = { fileId: 'gt2-harian-lokal', datasetId: 'harian-' + crypto.randomUUID() };
    const { target, witness } = await newReviewWorkbook(binding, root);
    const proof = new SessionProof();
    const store = new ReviewIncremental(target, proof);
    await store.pair(witness);
    const configured = await store.commit({
      id: 'siklus-awal', actorId, recordedAt, reason: 'Mulai siklus gajian',
      action: { kind: 'cycle', day, estimate: null },
    }, witness);
    return new DailySession(binding, proof, store, clock, configured.workspace, recordedAt);
  }

  get pending() { return Boolean(this.proof.read()?.pending); }

  async commit(version: number, action: Action, submittedAt: string) {
    const current = this.proof.read();
    check(current && current.accepted.version === version && !current.pending,
      'Periksa simpan tertunda atau buka ulang status di Pengaturan.');
    const audit = action.kind === 'native' && action.command.kind === 'operation' ? action.command.payload.command : undefined;
    const recordedAt = audit?.recordedAt ?? submittedAt;
    check(typeof recordedAt === 'string', 'Waktu konfirmasi tidak sah.');
    const reviewedDay = resolveBusinessDate(recordedAt);
    const submittedDay = resolveBusinessDate(submittedAt);
    check(reviewedDay.ok && submittedDay.ok && reviewedDay.value === submittedDay.value && recordedAt <= submittedAt,
      'Waktu konfirmasi berubah. Buka ulang formulir untuk meninjau tanggal bisnis.');
    const id = action.kind === 'native' ? action.command.id : 'harian-' + crypto.randomUUID();
    const change = { id, actorId, recordedAt, reason: audit?.reason ?? 'Pencatatan harian sintetis', action };
    return (await this.store.commit(change, current.accepted)).workspace;
  }

  async reopen() {
    const result = await (this.pending ? this.store.retry() : this.store.open());
    check(result.status === 'verified', 'Simpan belum terverifikasi. Pertahankan tab dan periksa kembali.');
    return result.workspace;
  }

  exportBackup() { return this.store.exportBackup(); }

  async verifyBackup(raw: string) {
    const current = this.proof.read();
    check(current && !current.pending, 'Periksa simpan tertunda sebelum membuka cadangan.');
    const verified = await verifyReviewBackup(this.binding, raw, current.accepted);
    check(matchesLocal(current, this.proof.read()), 'Checkpoint berubah saat membuka cadangan. Coba lagi.');
    return verified.workspace;
  }
}
