import { normalizeRupiahInput } from './rupiah-input';
import { openAccount, readAccountRegistry, renameAccount, setAccountVisibility } from '../../engineering/m3_1-native/account-registry';
import type { Account, AccountType } from '../../engineering/m3_1-native/account-registry';
import {
  applyFinanceOperation, previewBalanceAdjustment, projectAdjustmentLedger,
} from '../../engineering/m3_1-native/adjustment-engine';
import type {
  AdjustmentSnapshot, BalanceConfirmation, BalanceRequest, FinanceOperation,
} from '../../engineering/m3_1-native/adjustment-engine';
import {
  confirmBaseline, createBaselineDraft, markCommittedHistory, openAccountAfterBaseline, updateBaselineDraft,
} from '../../engineering/m3_1-native/baseline';
import { addCalendarDays, classifyDateCoverage, resolveBusinessDate } from '../../engineering/m3_1-native/business-date';
import { isOpaqueId } from '../../engineering/m3_1-native/finance-validation';
import type { LedgerEvent, LedgerIssue, LedgerProjection } from '../../engineering/m3_1-native/ledger-projection';
import { parseIdr } from '../../engineering/m3_1-native/money';

import { ADMIN_CATEGORY, canArchive, defaultCategory, initialCategories, normalizeCategoryName, validCategoryStyle } from './categories';
import type { Category, CategoryKind, CategoryStyle } from './categories';

const actorId = 'aktor-sintetis';
const zone = 'Asia/Jakarta';
const success = <T>(value: T) => ({ ok: true, value } as const);
type CategoryIssue = 'invalid_category' | 'archived_category' | 'invalid_category_style' | 'invalid_note';
export type PreviewIssue = LedgerIssue | Readonly<{ code: CategoryIssue; field: string }>;
const failure = <Code extends PreviewIssue['code']>(code: Code, field: string) => ({ ok: false, error: { code, field } } as const);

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
  categoryId: string;
  note: string;
}>;
export const MAX_NOTE_LENGTH = 120;
export type TransactionDetails = Readonly<{ category: Category; feeCategory?: Category; note: string }>;
export type TransactionRecord = Readonly<{ event: TransactionEvent; details: TransactionDetails }>;
type PreviewSnapshot = AdjustmentSnapshot & Readonly<{
  categories: readonly Category[];
  transactionDetails: ReadonlyMap<string, TransactionDetails>;
}>;
export type CategoryCommand = Readonly<{ expectedVersion: number }> & (
  | Readonly<{ action: 'create'; kind: CategoryKind; style: CategoryStyle }>
  | Readonly<{ action: 'edit'; id: string; style: CategoryStyle }>
  | Readonly<{ action: 'archive' | 'restore'; id: string }>
);
export type TransactionCommand = Readonly<{ id: string; expectedVersion: number; draft: TransactionDraft }>;
export type AccountCommand = Readonly<{ expectedVersion: number }> & (
  | Readonly<{ kind: 'open'; label: string; type: AccountType }>
  | Readonly<{ kind: 'rename'; id: string; label: string }>
  | Readonly<{ kind: 'visibility'; id: string; hidden: boolean }>
);
export type ReviewedAdjustment = Omit<FinanceOperation, 'payload'> & { payload: BalanceConfirmation };

export class PreviewController {
  private sequence = 0;
  private ids = new Set<string>();
  private source: PreviewSnapshot;
  private setupAccounts: readonly Account[];
  private setupDate: string;
  private openings: Readonly<Record<string, string>> = {};
  private entryDraft?: TransactionDraft;

  constructor(private readonly clock: () => Date) {
    this.source = this.initialSnapshot(0);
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
    return 'preview-' + ++this.sequence;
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
    const result = this.publish({ ...source, today, accounts, baseline: baseline.value, version: source.version + 1 });
    if (result.ok) this.ids.add(operationId);
    return result;
  }

  get transactions(): readonly TransactionRecord[] {
    // Reverse commit order first so stable date sort preserves newest commit among equal dates.
    return this.source.events.slice().reverse().flatMap(event => {
      const details = this.source.transactionDetails.get(event.id);
      if (!details || event.kind !== 'income' && event.kind !== 'expense' && event.kind !== 'transfer') return [];
      return [{ event: event as TransactionEvent, details }];
    }).sort((a, b) => b.event.date.localeCompare(a.event.date));
  }

  manageCategory(command: CategoryCommand) {
    const source = this.snapshot;
    if (source.version !== command.expectedVersion) return failure('stale_version', 'expectedVersion');
    const version = source.version + 1;
    if (!Number.isSafeInteger(version)) return failure('version_overflow', 'version');
    const existing = command.action === 'create' ? undefined : source.categories.find(row => row.id === command.id);
    if (command.action !== 'create' && !existing) return failure('invalid_category', 'categoryId');

    if (command.action === 'create' || command.action === 'edit') {
      const kind = command.action === 'create' ? command.kind : existing!.kind;
      const { style } = command;
      const name = style.name.trim();
      if (!name || name.length > 60) return failure('invalid_label', 'categoryName');
      if (kind !== 'expense' && kind !== 'income' || !validCategoryStyle(style) || (kind === 'income' && style.budgetGroup)) {
        return failure('invalid_category_style', 'categoryStyle');
      }
      if (source.categories.some(row => row.id !== existing?.id && row.kind === kind &&
        normalizeCategoryName(row.name) === normalizeCategoryName(name))) return failure('duplicate_label', 'categoryName');

      if (existing?.origin === 'built-in' && (name !== existing.name || style.icon !== existing.icon || style.color !== existing.color)) {
        return failure('invalid_category_style', 'categoryStyle');
      }
      const category: Category = { ...style, name, kind, id: existing?.id ?? this.newId(),
        origin: existing?.origin ?? 'custom', archived: existing?.archived ?? false };
      const categories = existing ? source.categories.map(row => row.id === existing.id ? category : row)
        : [...source.categories, category];
      return this.publish({ ...source, categories, version });
    }

    if (!existing || !canArchive(existing)) return failure('invalid_category', 'categoryId');
    const categories = source.categories.map(row => row.id === existing.id
      ? { ...row, archived: command.action === 'archive' } : row);
    return this.publish({ ...source, categories, version });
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
      const result = openAccountAfterBaseline(accounts, baseline, {
        id: this.newId(), label: command.label, type: command.type,
        openedOn: today, today, expectedVersion: baseline.version,
      });
      return result.ok ? this.publish({ ...source, ...result.value, version }) : result;
    }

    const result = command.kind === 'rename'
      ? renameAccount(accounts, command.id, command.label, today)
      : setAccountVisibility(accounts, { accountId: command.id, hidden: command.hidden, effectiveOn: today, today });
    return result.ok ? this.publish({ ...source, accounts: result.value, version }) : result;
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
    const note = draft.note.trim();
    if (note.length > MAX_NOTE_LENGTH) return failure('invalid_note', 'note');
    const existing = source.events.find(row => row.id === id);
    if (existing) {
      const details = source.transactionDetails.get(id);
      return JSON.stringify(existing) === JSON.stringify(event) && details?.category.id === draft.categoryId && details.note === note
        ? success('replayed' as const) : failure('operation_conflict', 'id');
    }
    if (!isOpaqueId(id)) return failure('invalid_id', 'id');
    if (this.ids.has(id)) return failure('operation_conflict', 'id');
    if (source.version !== expectedVersion) return failure('stale_version', 'expectedVersion');
    if (source.baseline.status !== 'confirmed') return failure('missing', 'baseline');
    const window = classifyDateCoverage(draft.date, source.baseline.date, source.today);
    if (!window.ok) return window;
    if (window.value !== 'covered') return failure(window.value, 'date');

    const category = source.categories.find(row => row.id === draft.categoryId && row.kind === draft.kind);
    if (!category) return failure('invalid_category', 'categoryId');
    if (category.archived) return failure('archived_category', 'categoryId');

    const baseline = markCommittedHistory(source.baseline, { id, status: 'posted' });
    if (!baseline.ok) return baseline;
    const feeCategory = fee.value !== '0' ? source.categories.find(row => row.id === ADMIN_CATEGORY) : undefined;
    if (fee.value !== '0' && !feeCategory) return failure('invalid_category', 'fee');
    const transactionDetails = new Map(source.transactionDetails).set(id, { category, feeCategory, note });
    const result = this.publish({ ...source, baseline: baseline.value, events: [...source.events, event],
      transactionDetails, version: source.version + 1 });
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
      const published = this.publish({ ...this.source, ...result.value.snapshot });
      if (!published.ok) return published;
      this.ids.add(review.operationId);
    }
    return result;
  }

  adjustmentCommand(expectedVersion: number, payload: BalanceConfirmation, reason: string): ReviewedAdjustment {
    return { operationId: this.newId(), actorId, recordedAt: this.currentTime().recordedAt,
      expectedVersion, payload, reason };
  }

  private publish(candidate: PreviewSnapshot) {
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
