import { SCHEMA, canonicalJson, revision, verifyArchive } from './alpha/archive';
import type { Archive, Mutation, Revision } from './alpha/archive';
import type { StoredAlpha } from './alpha/memory-adapter';
import { normalizeRupiahInput } from './rupiah-input';
import { openAccount, readAccountRegistry, renameAccount, setAccountVisibility } from '../../engineering/m3_1-native/account-registry';
import type { Account, AccountType } from '../../engineering/m3_1-native/account-registry';
import {
  applyFinanceOperation, previewBalanceAdjustment, projectAdjustmentLedger,
  readAuditedTransactions, reviewTransactionRecord, transactionEventId,
} from '../../engineering/m3_1-native/adjustment-engine';
import type {
  AdjustmentSnapshot, BalanceConfirmation, BalanceRequest, FinanceOperation, OperationAuditEntry, TransactionReference,
} from '../../engineering/m3_1-native/adjustment-engine';
import {
  confirmBaseline, createBaselineDraft, markCommittedHistory, openAccountAfterBaseline, updateBaselineDraft,
} from '../../engineering/m3_1-native/baseline';
import { addCalendarDays, classifyDateCoverage, resolveBusinessDate } from '../../engineering/m3_1-native/business-date';
import { isOpaqueId } from '../../engineering/m3_1-native/finance-validation';
import type { LedgerIssue, LedgerProjection } from '../../engineering/m3_1-native/ledger-projection';
import type { OrdinaryTransaction, PostedTransaction } from '../../engineering/m3_1-native/ledger-events';
import { parseIdr } from '../../engineering/m3_1-native/money';

import { ADMIN_CATEGORY, applyCategoryCommand, defaultCategory, initialCategories } from './categories';
import type { Category, CategoryCommand } from './categories';

const actorId = 'aktor-sintetis';
const zone = 'Asia/Jakarta';
const success = <T>(value: T) => ({ ok: true, value } as const);
type CategoryIssue = 'invalid_category' | 'archived_category' | 'invalid_category_style' | 'invalid_note';
export type PreviewIssue = LedgerIssue | Readonly<{ code: CategoryIssue; field: string }>;
const failure = <Code extends PreviewIssue['code']>(code: Code, field: string) => ({ ok: false, error: { code, field } } as const);

export type TransactionKind = 'income' | 'expense' | 'transfer';
export type TransactionDraft = Readonly<{
  kind: TransactionKind;
  date: string;
  account: string;
  destination: string;
  amount: string;
  fee: string;
  categoryId: string;
  note: string;
}>;
export const MAX_NOTE_LENGTH = 120;
export type TransactionDetails = Readonly<{ category: Category; feeCategory?: Category; note: string }>;
export type TransactionRecord = Readonly<{
  event: OrdinaryTransaction;
  details: TransactionDetails;
  changedBy?: OperationAuditEntry;
  replacementOf?: OperationAuditEntry;
}>;
export type ReviewedTransaction = Readonly<{
  operationId: string;
  recordedAt: string;
  expectedVersion: number;
  target: TransactionReference;
  draft: TransactionDraft;
  details: TransactionDetails;
}>;
export type PreviewSnapshot = AdjustmentSnapshot & Readonly<{
  categories: readonly Category[];
  transactionDetails: ReadonlyMap<string, TransactionDetails>;
}>;
export type { CategoryCommand } from './categories';
export type TransactionCommand = Readonly<{ id: string; expectedVersion: number; draft: TransactionDraft }>;
export type AccountCommand = Readonly<{ expectedVersion: number }> & (
  | Readonly<{ kind: 'open'; label: string; type: AccountType }>
  | Readonly<{ kind: 'rename'; id: string; label: string }>
  | Readonly<{ kind: 'visibility'; id: string; hidden: boolean }>
);
export type ReviewedAdjustment = Omit<FinanceOperation, 'payload'> & { payload: BalanceConfirmation };

function readTransactionDraft(id: string, draft: TransactionDraft) {
  const amount = parseIdr(draft.amount, 'positive');
  if (!amount.ok) return failure(amount.error.code, 'amount');
  const fee = parseIdr(draft.kind === 'income' || draft.fee === '' ? '0' : draft.fee, 'nonnegative');
  if (!fee.ok) return failure(fee.error.code, 'fee');
  const header = { id, account: draft.account, date: draft.date, status: 'posted' } as const;
  let event: PostedTransaction;
  switch (draft.kind) {
    case 'income': event = { ...header, kind: 'income', amount: amount.value }; break;
    case 'expense': event = { ...header, kind: 'expense', amount: amount.value, fee: fee.value }; break;
    case 'transfer': event = {
      ...header, kind: 'transfer', sent: amount.value, received: amount.value, fee: fee.value,
      destination: draft.destination,
    }; break;
  }
  const note = draft.note.trim();
  if (note.length > MAX_NOTE_LENGTH) return failure('invalid_note', 'note');
  return success({ event, categoryId: draft.categoryId, note });
}

function readTransactionDetails(
  source: PreviewSnapshot, draft: { event: PostedTransaction; categoryId: string; note: string },
  previous?: TransactionDetails,
) {
  const { event, categoryId, note } = draft;
  const preserved = previous?.category.id === categoryId ? previous.category : undefined;
  const category = preserved ?? source.categories.find(row => row.id === categoryId && row.kind === event.kind);
  if (!category || category.kind !== event.kind) return failure('invalid_category', 'categoryId');
  if (category.archived && !preserved) return failure('archived_category', 'categoryId');
  const hasFee = event.kind !== 'income' && !!event.fee && event.fee !== '0';
  const feeCategory = hasFee ? previous?.feeCategory ?? source.categories.find(row => row.id === ADMIN_CATEGORY) : undefined;
  if (hasFee && !feeCategory) return failure('invalid_category', 'fee');
  return success({ category, feeCategory, note });
}

export let hydrateConnectedPreview: (
  source: PreviewSnapshot, datasetId: string, clock: () => Date, setup?: PreviewController['setup'],
) => PreviewController;

export class PreviewController {
  static {
    if (import.meta.env.MODE === 'connected-alpha' || import.meta.env.MODE === 'test') {
      hydrateConnectedPreview = (source, datasetId, clock, setup) => {
        const controller = new PreviewController(clock);
        controller.datasetId = datasetId;
        controller.source = structuredClone(source);
        controller.revisions = [];
        controller.ids = new Set([...source.events.map(event => event.id), ...source.transactionDetails.keys(),
          ...source.audit.map(entry => entry.operationId)]);
        if (source.baseline.status === 'confirmed') controller.ids.add(source.baseline.confirmation.operationId);
        controller.setupAccounts = structuredClone(setup?.accounts ?? source.accounts);
        controller.setupDate = setup?.date ?? source.baseline.date;
        controller.openings = { ...setup?.openings };
        return controller;
      };
    }
  }

  private datasetId: string = crypto.randomUUID();
  private revisions: Revision[];
  private ids = new Set<string>();
  private source: PreviewSnapshot;
  private setupAccounts: readonly Account[];
  private setupDate: string;
  private openings: Readonly<Record<string, string>> = {};
  private entryDraft?: TransactionDraft;

  constructor(private readonly clock: () => Date) {
    this.source = this.initialSnapshot(0);
    this.revisions = [revision(this.source, null, null)];
    this.setupAccounts = this.source.accounts;
    this.setupDate = this.source.today;
  }

  private initialSnapshot(version: number): PreviewSnapshot {
    const { today } = this.currentTime();
    const opened = openAccount([], { id: 'rekening-awal', label: 'Operasional', type: 'operational', openedOn: today }, today);
    const baseline = createBaselineDraft(today);
    if (!opened.ok || !baseline.ok) throw new Error('Fixture setup tidak valid.');
    return { version, today, accounts: opened.value, baseline: baseline.value, events: [], audit: [], historyCoverage: 'complete', categories: initialCategories, transactionDetails: new Map() };
  }

  private currentTime() {
    const recordedAt = this.clock().toISOString();
    const day = resolveBusinessDate(recordedAt, zone);
    if (!day.ok) throw new Error('Tanggal bisnis tidak tersedia.');
    return { today: day.value, recordedAt };
  }

  newId() {
    return 'preview-' + crypto.randomUUID();
  }

  get snapshot(): PreviewSnapshot {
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

  exportArchive(): Archive {
    return { schema: SCHEMA, datasetId: this.datasetId, revisions: structuredClone(this.revisions) };
  }

  async restore(stored: StoredAlpha) {
    const current = this.source;
    const { archive, snapshot } = await verifyArchive(stored.raw, stored.witness);
    if (this.source !== current) throw new Error('Pratinjau berubah saat membuka data contoh.');
    this.datasetId = archive.datasetId;
    this.revisions = [...archive.revisions];
    this.source = snapshot;
    this.setupAccounts = snapshot.accounts;
    this.setupDate = snapshot.baseline.date;
    this.openings = {};
    this.entryDraft = undefined;
    this.ids = new Set([...this.revisions.map(row => row.id), ...snapshot.events.map(event => event.id),
      ...snapshot.transactionDetails.keys()]);
  }

  reset() {
    this.source = this.initialSnapshot(this.source.version + 1);
    this.datasetId = crypto.randomUUID();
    this.revisions = [revision(this.source, null, null)];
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
      date, balances: this.setupAccounts.map(({ id }) => ({ accountId: id, amount: normalizeRupiahInput(openings[id] ?? '') })),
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
    const result = this.publish({ ...source, today, accounts, baseline: baseline.value, version: source.version + 1 },
      { kind: 'baseline', id: operationId, payload: { date, accounts, balances: baseline.value.confirmation.balances, expectedVersion } });
    if (result.ok) this.ids.add(operationId);
    return result;
  }

  get transactions(): readonly TransactionRecord[] {
    const audited = readAuditedTransactions(this.snapshot);
    if (!audited.ok) return [];
    const events = new Map(audited.value.map(event => [event.id, event]));
    const outgoing = new Map<string, OperationAuditEntry>();
    const incoming = new Map<string, OperationAuditEntry>();
    for (const receipt of this.source.audit) {
      if (receipt.payload.kind !== 'cancel_transaction' && receipt.payload.kind !== 'correct_transaction') continue;
      outgoing.set(receipt.payload.target.event.id, receipt);
      if (receipt.payload.kind === 'correct_transaction') incoming.set(receipt.payload.replacement.id, receipt);
    }
    // Metadata is inserted in commit order. Stable date sort keeps newest commit first among equal dates.
    return [...this.source.transactionDetails].reverse().flatMap(([id, details]) => {
      const event = events.get(id);
      return event ? [{ event, details, changedBy: outgoing.get(id), replacementOf: incoming.get(id) }] : [];
    }).sort((a, b) => b.event.date.localeCompare(a.event.date));
  }

  startTransactionChange(recordId: string) {
    const review = reviewTransactionRecord(this.snapshot, recordId);
    if (!review.ok) return review;
    const details = this.source.transactionDetails.get(recordId);
    if (!details) return failure('invalid_reference', 'target');
    const { target } = review.value;
    const { event } = target;
    const draft: TransactionDraft = {
      kind: event.kind, account: event.account, date: event.date,
      destination: event.kind === 'transfer' ? event.destination : '',
      amount: event.kind === 'transfer' ? event.sent : event.amount,
      fee: event.kind === 'income' ? '' : event.fee ?? '',
      categoryId: details.category.id, note: details.note,
    };
    return success({ ...review.value, operationId: this.newId(), recordedAt: this.currentTime().recordedAt, details, draft });
  }

  changeTransaction(review: ReviewedTransaction, reason: string, draft?: TransactionDraft) {
    if (!reason.trim() || reason.trim().length > MAX_NOTE_LENGTH) return failure('invalid_audit', 'reason');
    const source = this.snapshot;
    const { operationId, expectedVersion, target, recordedAt } = review;
    const replacement = draft ? readTransactionDraft(transactionEventId(operationId), draft) : undefined;
    if (replacement && !replacement.ok) return replacement;
    const input = replacement?.value;
    const existing = source.audit.find(row => row.operationId === operationId);
    if (!existing && expectedVersion !== source.version) return failure('stale_version', 'expectedVersion');
    const originalDetails = source.transactionDetails.get(target.event.id);
    if (!originalDetails) return failure('invalid_reference', 'target');
    let details: TransactionDetails | undefined;
    if (input) {
      if (existing) {
        const previous = source.transactionDetails.get(input.event.id);
        if (previous?.category.id !== input.categoryId || previous.note !== input.note) {
          return failure('operation_conflict', 'operationId');
        }
      } else {
        const resolved = readTransactionDetails(source, input, originalDetails);
        if (!resolved.ok) return resolved;
        details = resolved.value;
      }
    }
    const operation: FinanceOperation = { operationId, expectedVersion, actorId, recordedAt, reason, payload: input
      ? { kind: 'correct_transaction', target, replacement: input.event }
      : { kind: 'cancel_transaction', target } };
    const result = applyFinanceOperation(source, operation);
    if (!result.ok || result.value.status !== 'applied') return result;
    const transactionDetails = new Map(source.transactionDetails);
    if (input && details) transactionDetails.set(input.event.id, details);
    const published = this.publish({ ...source, ...result.value.snapshot, transactionDetails },
      { kind: 'operation', id: operationId, payload: { command: operation, details } });
    if (!published.ok) return published;
    this.ids.add(operationId);
    if (input) this.ids.add(input.event.id);
    return success({ ...result.value, snapshot: this.snapshot });
  }

  manageCategory(command: CategoryCommand) {
    const source = this.snapshot;
    if (source.version !== command.expectedVersion) return failure('stale_version', 'expectedVersion');
    const version = source.version + 1;
    if (!Number.isSafeInteger(version)) return failure('version_overflow', 'version');
    const categoryId = command.action === 'create' ? this.newId() : command.id;
    const result = applyCategoryCommand(source.categories, command, categoryId);
    if (!result.ok) return result;
    return this.publish({ ...source, categories: result.value, version },
      { kind: 'category', id: this.newId(), payload: { ...command, categoryId } });
  }

  get accountOpening() {
    const { today, baseline } = this.snapshot;
    return { today, earliest: addCalendarDays(baseline.date, 1) };
  }

  manageAccount(command: AccountCommand) {
    const source = this.snapshot;
    if (command.expectedVersion !== source.version) return failure('stale_version', 'expectedVersion');
    const { baseline, today, accounts } = source;
    if (baseline.status !== 'confirmed') return failure('missing', 'baseline');
    const version = source.version + 1;
    if (!Number.isSafeInteger(version)) return failure('version_overflow', 'version');

    if (command.kind === 'open') {
      const id = this.newId();
      const result = openAccountAfterBaseline(accounts, baseline, {
        id, label: command.label, type: command.type,
        openedOn: today, today, expectedVersion: baseline.version,
      });
      return result.ok ? this.publish({ ...source, ...result.value, version },
        { kind: 'account', id: this.newId(), payload: { ...command, accountId: id } }) : result;
    }

    const result = command.kind === 'rename'
      ? renameAccount(accounts, command.id, command.label, today)
      : setAccountVisibility(accounts, { accountId: command.id, hidden: command.hidden, effectiveOn: today, today });
    return result.ok ? this.publish({ ...source, accounts: result.value, version },
      { kind: 'account', id: this.newId(), payload: { ...command, accountId: command.id } }) : result;
  }

  transactionAccounts(date: string) {
    const { accounts, baseline, today } = this.snapshot;
    const window = classifyDateCoverage(date, baseline.date, today);
    if (!window.ok || window.value !== 'covered') return [];
    const registry = readAccountRegistry(accounts, date);
    return registry.ok ? registry.value.accounts.filter(row => row.status === 'active' || row.status === 'hidden') : [];
  }

  startTransaction(): TransactionCommand | undefined {
    const { baseline, today, version } = this.snapshot;
    if (baseline.status !== 'confirmed') return;
    const eligible = this.transactionAccounts(today);
    const first = eligible.find(row => row.status === 'active') ?? eligible[0];
    this.entryDraft ??= { kind: 'expense', date: today, account: first?.account.id ?? '', destination: '', amount: '', fee: '', categoryId: defaultCategory('expense'), note: '' };
    return { id: this.newId(), expectedVersion: version, draft: this.entryDraft };
  }

  updateTransactionDraft(draft: TransactionDraft) {
    this.entryDraft = draft;
  }

  post({ id, expectedVersion, draft }: TransactionCommand) {
    const source = this.snapshot;
    const parsed = readTransactionDraft(id, draft);
    if (!parsed.ok) return parsed;
    const { event, note } = parsed.value;
    const existing = source.events.find(row => row.id === id);
    if (existing) {
      const details = source.transactionDetails.get(id);
      return canonicalJson(existing) === canonicalJson(event) && details?.category.id === draft.categoryId && details.note === note
        ? success('replayed' as const) : failure('operation_conflict', 'id');
    }
    if (!isOpaqueId(id)) return failure('invalid_id', 'id');
    if (this.ids.has(id)) return failure('operation_conflict', 'id');
    if (source.version !== expectedVersion) return failure('stale_version', 'expectedVersion');
    if (source.baseline.status !== 'confirmed') return failure('missing', 'baseline');
    const window = classifyDateCoverage(draft.date, source.baseline.date, source.today);
    if (!window.ok) return window;
    if (window.value !== 'covered') return failure(window.value, 'date');

    const details = readTransactionDetails(source, parsed.value);
    if (!details.ok) return details;
    const baseline = markCommittedHistory(source.baseline, { id, status: 'posted' });
    if (!baseline.ok) return baseline;
    const transactionDetails = new Map(source.transactionDetails).set(id, details.value);
    const result = this.publish({ ...source, baseline: baseline.value, events: [...source.events, event],
      transactionDetails, version: source.version + 1 },
    { kind: 'post', id, payload: { expectedVersion, event, details: details.value } });
    if (!result.ok) return result;
    this.ids.add(id);
    this.entryDraft = undefined;
    return success('applied' as const);
  }

  previewAdjustment(request: BalanceRequest) {
    return previewBalanceAdjustment(this.snapshot, {
      ...request, observed: typeof request.observed === 'string' ? normalizeRupiahInput(request.observed) : request.observed,
    });
  }

  adjust(review: ReviewedAdjustment) {
    if (this.source.events.some(event => event.id === review.operationId)) {
      return failure('operation_conflict', 'operationId');
    }
    const result = applyFinanceOperation(this.snapshot, review);
    if (!result.ok) return result;
    if (result.value.status === 'applied') {
      const published = this.publish({ ...this.source, ...result.value.snapshot },
        { kind: 'operation', id: review.operationId, payload: { command: review } });
      if (!published.ok) return published;
      this.ids.add(review.operationId);
    }
    return result;
  }

  adjustmentCommand(expectedVersion: number, payload: BalanceConfirmation, reason: string): ReviewedAdjustment {
    return { operationId: this.newId(), actorId, recordedAt: this.currentTime().recordedAt,
      expectedVersion, payload, reason };
  }

  private publish(candidate: PreviewSnapshot, mutation: Mutation) {
    if (!Number.isSafeInteger(candidate.version)) return failure('version_overflow', 'version');
    const result = projectAdjustmentLedger(candidate);
    if (!result.ok) return result;
    const projection: LedgerProjection = result.value;
    if (projection.cashStatus !== 'confirmed') {
      return projection.issues[0] ? { ok: false, error: projection.issues[0] } as const
        : failure(projection.cashStatus === 'partial' ? 'partial_cash'
          : projection.cashStatus === 'invalid' ? 'invalid_events' : projection.cashStatus, 'cashStatus');
    }
    const entry = revision(candidate, this.source.version, mutation);
    this.revisions.push(entry);
    this.source = candidate;
    return success(projection);
  }
}
