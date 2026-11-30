import { openAccount, readAccountRegistry } from '../../engineering/m3_1-native/account-registry';
import type { Account, AccountType } from '../../engineering/m3_1-native/account-registry';
import {
  applyFinanceOperation, previewBalanceAdjustment, projectAdjustmentLedger,
} from '../../engineering/m3_1-native/adjustment-engine';
import type {
  AdjustmentSnapshot, BalanceConfirmation, BalanceRequest, FinanceOperation,
} from '../../engineering/m3_1-native/adjustment-engine';
import {
  confirmBaseline, createBaselineDraft, markCommittedHistory, updateBaselineDraft,
} from '../../engineering/m3_1-native/baseline';
import { classifyDateCoverage, resolveBusinessDate } from '../../engineering/m3_1-native/business-date';
import { isOpaqueId } from '../../engineering/m3_1-native/finance-validation';
import type { LedgerEvent, LedgerIssue, LedgerProjection } from '../../engineering/m3_1-native/ledger-projection';
import { parseIdr } from '../../engineering/m3_1-native/money';

const actorId = 'aktor-sintetis';
const zone = 'Asia/Jakarta';
const success = <T>(value: T) => ({ ok: true, value } as const);
const failure = (code: LedgerIssue['code'], field: string) => ({ ok: false, error: { code, field } } as const);

export type TransactionKind = 'income' | 'expense' | 'transfer';
export type TransactionEvent = Extract<LedgerEvent, { kind: 'expense' | 'transfer' }> |
  (Extract<LedgerEvent, { amount: string; kind: 'income' | 'fee' }> & { kind: 'income' });
export type TransactionDraft = Readonly<{
  kind: TransactionKind;
  date: string;
  account: string;
  destination: string;
  amount: string;
  fee: string;
}>;
export type TransactionCommand = Readonly<{ id: string; expectedVersion: number; draft: TransactionDraft }>;
export type ReviewedAdjustment = Omit<FinanceOperation, 'payload'> & { payload: BalanceConfirmation };

// A grouped Indonesian whole-rupiah value can be pasted without losing precision.
function canonicalOpeningInput(input: string) {
  const text = input.replace(/^−/, '-');
  return /^-?\d{1,3}(?:\.\d{3})+$/.test(text) ? text.replaceAll('.', '') : text;
}

export class PreviewController {
  private sequence = 0;
  private ids = new Set<string>();
  private source: AdjustmentSnapshot;
  private setupAccounts: readonly Account[];
  private setupDate: string;
  private openings: Readonly<Record<string, string>> = {};
  private entryDraft?: TransactionDraft;

  constructor(private readonly clock: () => Date) {
    this.source = this.initialSnapshot(0);
    this.setupAccounts = this.source.accounts;
    this.setupDate = this.source.today;
  }

  private initialSnapshot(version: number): AdjustmentSnapshot {
    const { today } = this.currentTime();
    const opened = openAccount([], { id: 'rekening-awal', label: 'Operasional', type: 'operational', openedOn: today }, today);
    const baseline = createBaselineDraft(today);
    if (!opened.ok || !baseline.ok) throw new Error('Fixture setup tidak valid.');
    return { version, today, accounts: opened.value, baseline: baseline.value, events: [], audit: [], historyCoverage: 'complete' };
  }

  private currentTime() {
    const recordedAt = this.clock().toISOString();
    const day = resolveBusinessDate(recordedAt, zone);
    if (!day.ok) throw new Error('Tanggal bisnis tidak tersedia.');
    return { today: day.value, recordedAt };
  }

  newId() {
    return 'preview-' + ++this.sequence;
  }

  get snapshot(): AdjustmentSnapshot {
    return { ...this.source, today: this.currentTime().today };
  }

  get setup() {
    return { date: this.setupDate, accounts: this.setupAccounts, openings: this.openings };
  }

  get registry() {
    const { accounts, today } = this.snapshot;
    return readAccountRegistry(accounts, today);
  }

  get projection() {
    return projectAdjustmentLedger(this.snapshot);
  }

  reset() {
    this.source = this.initialSnapshot(this.source.version + 1);
    this.setupAccounts = this.source.accounts;
    this.setupDate = this.source.today;
    this.openings = {};
    this.entryDraft = undefined;
    this.ids.clear();
  }

  setSetupDate(date: string) {
    if (this.source.baseline.status === 'draft') this.setupDate = date;
  }

  setOpening(id: string, value: string) {
    if (this.source.baseline.status === 'draft' && this.setupAccounts.some(account => account.id === id)) {
      this.openings = { ...this.openings, [id]: value };
    }
  }

  addAccount(label: string, type: AccountType) {
    if (this.source.baseline.status !== 'draft') return failure('baseline_locked', 'accounts');
    const { today } = this.currentTime();
    const result = openAccount(this.setupAccounts, { id: this.newId(), label, type, openedOn: today }, today);
    if (result.ok) this.setupAccounts = result.value;
    return result;
  }

  removeAccount(id: string) {
    if (this.source.baseline.status !== 'draft') return;
    this.setupAccounts = this.setupAccounts.filter(account => account.id !== id);
    const openings = { ...this.openings };
    delete openings[id];
    this.openings = openings;
  }

  confirmSetup(expectedVersion: number) {
    const source = this.source;
    if (source.version !== expectedVersion) return failure('stale_version', 'expectedVersion');
    if (source.baseline.status !== 'draft') return failure('baseline_locked', 'date');
    const { today, recordedAt } = this.currentTime();
    const { date, openings } = this.setup;
    const draft = updateBaselineDraft(source.baseline, {
      expectedVersion: source.baseline.version,
      date, balances: this.setupAccounts.map(({ id }) => ({ accountId: id, amount: canonicalOpeningInput(openings[id] ?? '') })),
    });
    if (!draft.ok) return draft;
    // All setup accounts open at the confirmed baseline, including when the date was edited.
    let accounts: readonly Account[] = [];
    for (const account of this.setupAccounts) {
      const opened = openAccount(accounts, { ...account, openedOn: draft.value.date }, today);
      if (!opened.ok) return opened;
      accounts = opened.value;
    }
    const operationId = this.newId();
    const baseline = confirmBaseline(accounts, draft.value, {
      operationId, actorId, recordedAt, today, expectedVersion: draft.value.version, payload: draft.value,
    });
    if (!baseline.ok) return baseline;
    const result = this.publish({ ...source, today, accounts, baseline: baseline.value, version: source.version + 1 });
    if (result.ok) this.ids.add(operationId);
    return result;
  }

  startTransaction(): TransactionCommand | undefined {
    const { baseline, accounts, today, version } = this.snapshot;
    if (baseline.status !== 'confirmed') return;
    this.entryDraft ??= { kind: 'expense', date: today, account: accounts[0].id, destination: '', amount: '', fee: '' };
    return { id: this.newId(), expectedVersion: version, draft: this.entryDraft };
  }

  updateTransactionDraft(draft: TransactionDraft) {
    this.entryDraft = draft;
  }

  post({ id, expectedVersion, draft }: TransactionCommand) {
    const source = this.snapshot;
    const amount = parseIdr(draft.amount, 'positive');
    if (!amount.ok) return failure(amount.error.code, 'amount');
    const fee = parseIdr(draft.kind === 'income' || draft.fee === '' ? '0' : draft.fee, 'nonnegative');
    if (!fee.ok) return failure(fee.error.code, 'fee');
    const header = { id, account: draft.account, date: draft.date, status: 'posted' } as const;
    let event: TransactionEvent;
    switch (draft.kind) {
      case 'income': event = { ...header, kind: 'income', amount: amount.value }; break;
      case 'expense': event = { ...header, kind: 'expense', amount: amount.value, fee: fee.value }; break;
      case 'transfer': event = {
        ...header, kind: 'transfer', sent: amount.value, received: amount.value, fee: fee.value,
        destination: draft.destination,
      }; break;
    }
    const existing = source.events.find(row => row.id === id);
    if (existing) return JSON.stringify(existing) === JSON.stringify(event)
      ? success('replayed' as const) : failure('operation_conflict', 'id');
    if (!isOpaqueId(id)) return failure('invalid_id', 'id');
    if (this.ids.has(id)) return failure('operation_conflict', 'id');
    if (source.version !== expectedVersion) return failure('stale_version', 'expectedVersion');
    if (source.baseline.status !== 'confirmed') return failure('missing', 'baseline');
    const window = classifyDateCoverage(draft.date, source.baseline.date, source.today);
    if (!window.ok) return window;
    if (window.value !== 'covered') return failure(window.value, 'date');

    const baseline = markCommittedHistory(source.baseline, { id, status: 'posted' });
    if (!baseline.ok) return baseline;
    const result = this.publish({ ...source, baseline: baseline.value, events: [...source.events, event],
      version: source.version + 1 });
    if (!result.ok) return result;
    this.ids.add(id);
    this.entryDraft = undefined;
    return success('applied' as const);
  }

  previewAdjustment(request: BalanceRequest) {
    return previewBalanceAdjustment(this.snapshot, {
      ...request, observed: typeof request.observed === 'string' ? canonicalOpeningInput(request.observed) : request.observed,
    });
  }

  adjust(review: ReviewedAdjustment) {
    if (this.source.events.some(event => event.id === review.operationId)) {
      return failure('operation_conflict', 'operationId');
    }
    const result = applyFinanceOperation(this.snapshot, review);
    if (!result.ok) return result;
    if (result.value.status === 'applied') {
      const published = this.publish(result.value.snapshot);
      if (!published.ok) return published;
      this.ids.add(review.operationId);
    }
    return result;
  }

  adjustmentCommand(expectedVersion: number, payload: BalanceConfirmation, reason: string): ReviewedAdjustment {
    return { operationId: this.newId(), actorId, recordedAt: this.currentTime().recordedAt,
      expectedVersion, payload, reason };
  }

  private publish(candidate: AdjustmentSnapshot) {
    const result = projectAdjustmentLedger(candidate);
    if (!result.ok) return result;
    const projection: LedgerProjection = result.value;
    if (projection.cashStatus !== 'confirmed') {
      return projection.issues[0] ? { ok: false, error: projection.issues[0] } as const
        : failure(projection.cashStatus === 'partial' ? 'partial_cash'
          : projection.cashStatus === 'invalid' ? 'invalid_events' : projection.cashStatus, 'cashStatus');
    }
    this.source = candidate;
    return success(projection);
  }
}
