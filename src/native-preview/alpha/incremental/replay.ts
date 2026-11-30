import { ACTIVE_ACCOUNT_LIMIT, openAccount, renameAccount, setAccountVisibility } from '../../../../engineering/m3_1-native/account-registry';
import type { Account } from '../../../../engineering/m3_1-native/account-registry';
import { confirmBaseline, createBaselineDraft, markCommittedHistory, openAccountAfterBaseline, updateBaselineDraft } from '../../../../engineering/m3_1-native/baseline';
import { applyFinanceOperation, projectAdjustmentLedger, readAuditedTransactions } from '../../../../engineering/m3_1-native/adjustment-engine';
import { classifyDateCoverage } from '../../../../engineering/m3_1-native/business-date';
import { validateLedgerEvent } from '../../../../engineering/m3_1-native/ledger-events';
import type { LedgerEvent, PostedTransaction } from '../../../../engineering/m3_1-native/ledger-events';
import type { PreviewSnapshot, TransactionDetails } from '../../controller';
import { ADMIN_CATEGORY, applyCategoryCommand, defaultCategory, normalizeCategoryName, validCategoryStyle } from '../../categories';
import type { Category } from '../../categories';
import { check } from '../archive';
import { intentDay, keys, same, validId } from './model';
import type { Entry } from './model';
import { PostIndex } from './post-index';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }) {
  check(result.ok, 'Aturan finansial gagal replay: ' + (!result.ok ? result.error.code : ''));
  return result.value;
}

function genesis(day: string, payload: Extract<Entry['intent'], { kind: 'genesis' }>['payload']): PreviewSnapshot {
  const categories: readonly Category[] = payload?.categories;
  check(keys(payload, ['categories']) && Array.isArray(categories) && categories.length <= 128,
    'Kategori genesa tidak sah.');
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const category of categories) {
    check(keys(category, ['id', 'name', 'kind', 'icon', 'color', 'budgetGroup', 'origin', 'archived']) &&
      validId(category.id) && typeof category.name === 'string' && category.name === category.name.trim() &&
      category.name.length > 0 && category.name.length <= 60 && validCategoryStyle(category) &&
      ['income', 'expense', 'transfer'].includes(category.kind) && category.origin === 'built-in' &&
      category.archived === false && (category.kind === 'expense' || category.budgetGroup === ''),
    'Snapshot kategori genesa tidak sah.');
    const name = category.kind + ':' + normalizeCategoryName(category.name);
    check(!ids.has(category.id) && !names.has(name), 'Kategori genesa duplikat.');
    ids.add(category.id);
    names.add(name);
  }
  for (const kind of ['income', 'expense', 'transfer'] as const) {
    check(categories.some(category => category.id === defaultCategory(kind) && category.kind === kind),
      'Kategori sistem genesa hilang.');
  }
  check(categories.some(category => category.id === ADMIN_CATEGORY && category.kind === 'expense'),
    'Kategori biaya genesa hilang.');
  const accounts = value(openAccount([], { id: 'rekening-awal', label: 'Operasional', type: 'operational', openedOn: day }, day));
  return { version: 0, today: day, accounts, baseline: value(createBaselineDraft(day)),
    events: [], audit: [], categories: [...categories], historyCoverage: 'complete', transactionDetails: new Map() };
}

function confirm(before: PreviewSnapshot, row: Extract<Entry['intent'], { kind: 'baseline' }>) {
  const p = row.payload;
  check(before.baseline.status === 'draft' && keys(p, ['date', 'accounts', 'balances']) && Array.isArray(p.accounts) &&
    p.accounts.length <= ACTIVE_ACCOUNT_LIMIT && Array.isArray(p.balances) && p.balances.length === p.accounts.length,
  'Bukti baseline tidak sah.');
  let accounts: readonly Account[] = [];
  for (const account of p.accounts) {
    check(keys(account, ['id', 'label', 'type']), 'Struktur rekening pembukaan tidak sah.');
    accounts = value(openAccount(accounts, { ...account, openedOn: p.date }, before.today));
  }
  for (const item of p.balances) check(keys(item, ['accountId', 'amount']), 'Fakta saldo pembukaan tidak sah.');
  const draft = value(updateBaselineDraft(before.baseline, {
    expectedVersion: before.baseline.version, date: p.date, balances: p.balances,
  }));
  const baseline = value(confirmBaseline(accounts, draft, { operationId: row.id, actorId: row.actorId,
    recordedAt: row.recordedAt, today: before.today, expectedVersion: draft.version, payload: draft }));
  check(same(baseline.confirmation.balances, p.balances), 'Saldo pembukaan harus kanonis dan berurutan.');
  return { accounts, baseline };
}

function detailsFor(source: PreviewSnapshot, event: PostedTransaction, details: TransactionDetails, previous?: TransactionDetails) {
  const hasFee = event.kind !== 'income' && !!event.fee && event.fee !== '0';
  check(keys(details, hasFee ? ['category', 'note', 'feeCategory'] : ['category', 'note']) &&
    typeof details.note === 'string' && details.note === details.note.trim() && details.note.length <= 120,
  'Metadata transaksi tidak sah.');
  const category = previous?.category.id === details.category?.id ? previous?.category
    : source.categories.find(category => category.id === details.category?.id && !category.archived);
  check(category && event.kind === category.kind && same(category, details.category), 'Snapshot kategori historis tidak cocok.');
  if (hasFee) {
    const fee = previous?.feeCategory ?? source.categories.find(category => category.id === ADMIN_CATEGORY);
    check(fee && same(fee, details.feeCategory), 'Snapshot kategori biaya tidak cocok.');
  }
}

function nativeEvent(event: PostedTransaction) {
  const header = ['id', 'date', 'account', 'kind', 'status'];
  const fields = event?.kind === 'income' ? ['amount'] : event?.kind === 'expense' ? ['amount', 'fee']
    : ['sent', 'received', 'fee', 'destination'];
  return keys(event, [...header, ...fields]) && validId(event.id) && event.status === 'posted' &&
    (event.kind === 'income' || (typeof event.fee === 'string' && (event.kind === 'expense' ||
      (event.kind === 'transfer' && event.sent === event.received))));
}

/** Rebuild the finance state exclusively from immutable intents. The scratch state is never exposed mid-replay. */
export function replay(entries: readonly Entry[]) {
  const first = entries[0];
  check(first?.version === 0 && first.intent.kind === 'genesis' && first.intent.id === 'genesis', 'Genesa incremental tidak sah.');
  let snapshot = genesis(intentDay(first.intent), first.intent.payload);
  const operationIds = new Set([first.intent.id]);
  const factIds = new Set<string>();
  const events: LedgerEvent[] = [];
  const details = new Map<string, TransactionDetails>();
  let accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
  let index: PostIndex | undefined;
  // Genesis is stamped once, and all subsequent stamps are monotonic in UTC.
  let lastRecordedAt = first.intent.recordedAt;
  for (let cursor = 1; cursor < entries.length; cursor++) {
    const { intent, version } = entries[cursor];
    const today = intentDay(intent);
    check(version === cursor && !operationIds.has(intent.id) && !factIds.has(intent.id) &&
      intent.recordedAt >= lastRecordedAt, 'Versi, waktu, atau ID operasi tidak berurutan.');
    const before = { ...snapshot, today, events, transactionDetails: details };
    check(before.baseline.status === 'confirmed' || intent.kind === 'baseline', 'Baseline harus dikonfirmasi lebih dahulu.');
    switch (intent.kind) {
      case 'baseline': {
        snapshot = { ...before, ...confirm(before, intent), version };
        index = new PostIndex(snapshot);
        accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
        break;
      }
      case 'account': {
        check(before.baseline.status === 'confirmed', 'Baseline rekening belum dikonfirmasi.');
        const p = intent.payload;
        const common = ['kind', 'expectedVersion', 'accountId'];
        check(p?.expectedVersion === before.version && validId(p.accountId), 'Perintah rekening usang atau tidak sah.');
        if (p.kind === 'open') {
          check(keys(p, [...common, 'label', 'type']), 'Payload pembukaan tidak sah.');
          const opened = value(openAccountAfterBaseline(before.accounts, before.baseline, { id: p.accountId,
            label: p.label, type: p.type, today, openedOn: today, expectedVersion: before.baseline.version }));
          snapshot = { ...before, ...opened, version };
        } else {
          check((p.kind === 'rename' || p.kind === 'visibility') && p.id === p.accountId &&
            keys(p, [...common, 'id', p.kind === 'rename' ? 'label' : 'hidden']), 'Payload rekening tidak sah.');
          const next = p.kind === 'rename' ? renameAccount(before.accounts, p.id, p.label, today)
            : setAccountVisibility(before.accounts, { accountId: p.id, hidden: p.hidden, today, effectiveOn: today });
          snapshot = { ...before, accounts: value(next), version };
        }
        accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
        index!.setAccounts(snapshot);
        break;
      }
      case 'category': {
        const p = intent.payload;
        const common = ['action', 'expectedVersion', 'categoryId'];
        check(p?.expectedVersion === before.version && validId(p.categoryId) &&
          (p.action === 'create' ? keys(p, [...common, 'kind', 'style']) :
            p.id === p.categoryId && (p.action === 'edit' ? keys(p, [...common, 'id', 'style']) :
              (p.action === 'archive' || p.action === 'restore') && keys(p, [...common, 'id']))), 'Payload kategori tidak sah.');
        if (p.action === 'create' || p.action === 'edit') {
          check(keys(p.style, ['name', 'icon', 'color', 'budgetGroup']), 'Style kategori tidak sah.');
        }
        snapshot = { ...before, categories: value(applyCategoryCommand(before.categories, p, p.categoryId)), version };
        break;
      }
      case 'post': {
        const p = intent.payload;
        check(keys(p, ['event', 'details']) && nativeEvent(p.event) && p.event.id === intent.id &&
          !validateLedgerEvent(p.event, accounts, today) &&
          value(classifyDateCoverage(p.event.date, before.baseline.date, today)) === 'covered', 'Posting transaksi tidak sah.');
        detailsFor(before, p.event, p.details);
        check(before.baseline.status === 'confirmed', 'Baseline posting belum dikonfirmasi.');
        const baseline = before.baseline.firstCommittedHistory
          ? before.baseline : value(markCommittedHistory(before.baseline, { id: intent.id, status: 'posted' }));
        index!.record(p.event);
        details.set(p.event.id, p.details);
        factIds.add(p.event.id);
        events.push(p.event);
        snapshot = { ...before, baseline, version };
        break;
      }
      case 'operation': {
        const p = intent.payload;
        const command = p?.command;
        const kind = command?.payload?.kind;
        const correction = command?.payload?.kind === 'correct_transaction' ? command.payload : undefined;
        check(keys(p, correction ? ['command', 'receipt', 'details'] : ['command', 'receipt']) &&
          keys(command, ['operationId', 'actorId', 'recordedAt', 'reason', 'expectedVersion', 'payload']) &&
          command.operationId === intent.id && command.actorId === intent.actorId && command.recordedAt === intent.recordedAt &&
          command.expectedVersion === before.version && (correction || kind === 'cancel_transaction' ||
            kind === 'revise_opening' || kind === 'reconcile_balance' ||
            kind === 'correct_adjustment' || kind === 'cancel_adjustment'), 'Perintah audit tidak sah.');
        if (correction) {
          const replacement = correction.replacement;
          check(nativeEvent(replacement) && !factIds.has(replacement.id) && !operationIds.has(replacement.id) &&
            replacement.id !== intent.id, 'ID atau fakta pengganti tidak sah.');
          const original = details.get(correction.target.event.id);
          check(original && p.details, 'Metadata koreksi tidak lengkap.');
          detailsFor(before, replacement, p.details, original);
        }
        const result = value(applyFinanceOperation(before, command));
        check(result.status === 'applied' && result.snapshot.version === version && p.receipt &&
          same(result.receipt, p.receipt) && same(result.receipt.payload, command.payload), 'Receipt audit berbeda dari hasil engine.');
        if (correction) details.set(correction.replacement.id, p.details!);
        // K05 overlays effective records without rewriting the immutable source event array.
        const created = kind === 'revise_opening' ? null : result.receipt.references.resultingRecordId;
        if (created) {
          check(!factIds.has(created) && !operationIds.has(created) && created !== intent.id, 'ID fakta audit bertabrakan.');
          factIds.add(created);
        }
        check(result.snapshot.events === events, 'K05 mengubah sumber histori yang immutable.');
        snapshot = { ...before, ...result.snapshot, transactionDetails: details };
        index = new PostIndex(snapshot);
        break;
      }
      default: throw new Error('Jenis mutasi incremental tidak sah.');
    }
    operationIds.add(intent.id);
    lastRecordedAt = intent.recordedAt;
  }
  const projection = value(projectAdjustmentLedger(snapshot));
  const audited = value(readAuditedTransactions(snapshot));
  check(projection.cashStatus === (snapshot.baseline.status === 'draft' ? 'missing' : 'confirmed') &&
    audited.length === details.size && audited.every(event => details.has(event.id)), 'Rekonsiliasi atau histori incremental tidak lengkap.');
  return { snapshot, projection };
}
