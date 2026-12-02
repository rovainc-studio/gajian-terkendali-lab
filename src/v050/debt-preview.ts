import { projectAdjustmentLedger } from '../../engineering/m3_1-native/adjustment-engine';
import type { RepaymentSplit } from '../../engineering/m3_1-native/adjustment-engine';
import { statusAt } from '../../engineering/m3_1-native/account-registry';
import { parseBusinessDate } from '../../engineering/m3_1-native/business-date';
import { debtPosition, enforcePrincipal } from '../../engineering/m3_1-native/debt-plan';
import { validateLedgerEvent } from '../../engineering/m3_1-native/ledger-events';
import type { LedgerEvent } from '../../engineering/m3_1-native/ledger-events';
import { requireIdr, cycleAt } from '../../engineering/m3_1-native/payday-plan';
import { canonicalJson, check } from '../native-preview/alpha/archive';
import { validId } from '../native-preview/alpha/incremental/model';
import { MAX_NOTE_LENGTH } from '../native-preview/controller';
import { applyDraft, effective, exampleWorkspace, mockVersionLimit, planningFacts } from './notebook';
import type { Workspace } from './notebook';
import { compareReports, reportRange } from './report';
import { remainingAllocations } from './daily-planning';

export const facilityId = 'fasilitas-contoh';

type Payment = Extract<LedgerEvent, { kind: 'observed_repayment' | 'repayment' }>;
type Draw = Extract<LedgerEvent, { kind: 'disbursement' }>;
type PaymentDraft = { account: string; date: string; debit: string; split: RepaymentSplit | null; due: string | null };
export type DebtPreviewOperation =
  | { kind: 'payment'; target: string; replacement: PaymentDraft | null }
  | { kind: 'draw'; debtId: string; account: string; date: string; gross: string; net: string; fee: string; reference: string };
type Request = DebtPreviewOperation & { id: string; expectedVersion: number; reason: string };
type Receipt = Readonly<{
  request: Request; original: Payment | null; replacement: Payment | Draw | null;
  previousDue: string | null; nextDue: string | null; cashDelta: string;
}>;
type Preview = Readonly<{
  mode: 'payments' | 'draws'; source: Workspace; workspace: Workspace; receipts: readonly Receipt[];
}>;

export function makeDebtPreview(mode: Preview['mode'], base = exampleWorkspace()): Preview {
  const fixture = structuredClone(base);
  const source = mode === 'draws' ? applyDraft(fixture, { kind: 'register', debt: {
    id: facilityId, name: 'Fasilitas renovasi contoh', openedOn: '2025-11-25', firstDue: '2026-01-25',
    installments: 6, monthly: null, principal: '2400000', hidden: false,
  } }, 'daftar-fasilitas-contoh') : fixture;
  // Freeze effective facts from the source replay. Preview receipts never enter the Native audit or Notebook.
  const workspace = { ...source, native: { ...source.native, events: effective(source.native), audit: [] } };
  const before = confirmed(source);
  const flattened = confirmed(workspace);
  check(canonicalJson(before.balances) === canonicalJson(flattened.balances), 'Salinan kas tidak cocok dengan sumber.');
  return { mode, source, workspace, receipts: [] };
}

function confirmed(state: Workspace) {
  const ledger = projectAdjustmentLedger(state.native);
  check(state.native.historyCoverage === 'complete' && ledger.ok && ledger.value.cashStatus === 'confirmed',
    'Histori atau rekonsiliasi kas belum terkonfirmasi.');
  return ledger.value;
}

export function isPreviewPayment(event: LedgerEvent): event is Payment {
  return event.kind === 'repayment' || event.kind === 'observed_repayment';
}

const active = (event: LedgerEvent) => event.status === 'posted' || event.status === 'imported';
const debitOf = (event: Payment) => event.kind === 'observed_repayment' ? BigInt(event.observedDebit) :
  BigInt(event.principal) + BigInt(event.interest) + BigInt(event.admin) + BigInt(event.penalty);

export function drawFacts(state: Workspace, debtId: string) {
  const debt = state.debts.find(row => row.id === debtId && !row.removed);
  check(debt, 'Fasilitas contoh tidak ditemukan.');
  const rows = state.native.events.filter((row): row is Draw => row.kind === 'disbursement' && row.debtId === debtId && active(row));
  const totals = rows.reduce((sum, row) => ({ gross: sum.gross + BigInt(row.gross),
    net: sum.net + BigInt(row.observedNet), fee: sum.fee + BigInt(row.withheldFee) }), { gross: 0n, net: 0n, fee: 0n });
  const registered = BigInt(debt.principal);
  return { rows, ...totals, registered, undrawn: registered - totals.gross };
}

export function applyDebtPreview(preview: Preview, request: Request): Preview {
  const operation = structuredClone({ ...request, reason: request.reason.trim() });
  const retry = preview.receipts.find(row => row.request.id === operation.id);
  if (retry) {
    check(canonicalJson(retry.request) === canonicalJson(operation), 'ID operasi sudah dipakai untuk isi berbeda.');
    return preview;
  }
  const state = preview.workspace;
  const { native } = state;
  check(operation.expectedVersion === native.version, 'Versi pratinjau berubah. Tinjau ulang tindakan.');
  check(native.version + 1 < mockVersionLimit, 'Batas ledger contoh tercapai.');
  check(validId(operation.id) && !native.events.some(row => row.id === operation.id) &&
    !state.prior.some(row => row.id === operation.id), 'ID operasi tidak sah atau sudah dipakai.');
  check(operation.reason.length > 0 && operation.reason.length <= MAX_NOTE_LENGTH, 'Pilih alasan tindakan.');
  check(preview.mode === (operation.kind === 'payment' ? 'payments' : 'draws'), 'Buka pratinjau yang sesuai.');

  let original: Payment | null = null;
  let replacement: Payment | Draw | null = null;
  let previousDue: string | null = null;
  let nextDue: string | null = null;
  let expectedDelta: bigint;
  if (operation.kind === 'payment') {
    const target = native.events.find(row => row.id === operation.target);
    check(target && isPreviewPayment(target) && active(target) && target.date >= native.baseline.date,
      'Pilih versi pembayaran aktif setelah atau pada saldo awal.');
    const debt = state.debts.find(row => row.id === target.debtId && !row.removed);
    check(debt, 'Utang pembayaran tidak ditemukan.');
    original = target;
    previousDue = state.links.find(row => row.paymentId === target.id)?.due ?? null;
    expectedDelta = debitOf(target);
    if (operation.replacement) {
      const draft = operation.replacement;
      nextDue = draft.due;
      const position = debtPosition(debt, native.events, state.prior, state.links, native.today);
      check(nextDue === null || position.scheduled.some(slot => slot.due === nextDue), 'Tanggal jadwal tidak cocok.');
      replacement = {
        kind: 'observed_repayment', id: operation.id, date: draft.date, status: 'posted',
        account: draft.account, debtId: target.debtId, observedDebit: draft.debit,
        ...(draft.split ? { allocation: { ...draft.split, paymentId: operation.id, debtId: target.debtId } } : {}),
      };
      if (draft.split) enforcePrincipal(debt, native.events.filter(row => row.id !== target.id), state.prior, native.today, draft.split);
      expectedDelta -= requireIdr(draft.debit, 'positive');
    }
  } else {
    check(validId(operation.reference) && !preview.receipts.some(row => row.request.kind === 'draw' &&
      row.request.reference === operation.reference), 'Referensi pencairan sudah dipakai atau tidak sah.');
    const { undrawn } = drawFacts(state, operation.debtId);
    check(requireIdr(operation.gross, 'positive') <= undrawn, 'Bruto melebihi plafon yang belum ditarik.');
    replacement = { kind: 'disbursement', id: operation.id, status: 'posted', account: operation.account, date: operation.date,
      debtId: operation.debtId, gross: operation.gross, observedNet: operation.net, withheldFee: operation.fee };
    expectedDelta = requireIdr(operation.net);
  }

  if (replacement) {
    const debt = state.debts.find(row => row.id === replacement!.debtId)!;
    check(parseBusinessDate(replacement.date).ok && replacement.date >= native.baseline.date &&
      replacement.date >= debt.openedOn && replacement.date <= native.today, 'Tanggal di luar cakupan utang dan ledger.');
    const accounts = new Map(native.accounts.map(account => [account.id, account]));
    const account = accounts.get(replacement.account);
    check(account && statusAt(account, replacement.date) === 'active', 'Rekening belum aktif pada tanggal tersebut.');
    check(!validateLedgerEvent(replacement, accounts, native.today), 'Nominal dan rincian kas tidak cocok.');
  }

  const events = native.events.map(row => row.id === original?.id ? { ...row, status: 'cancelled' as const } : row);
  if (replacement) events.push(replacement);
  const links = state.links.filter(row => row.paymentId !== original?.id);
  if (nextDue && replacement) links.push({ paymentId: replacement.id, due: nextDue });
  const workspace = { ...state, native: { ...native, version: native.version + 1, events }, links };
  const before = confirmed(state).balances;
  const after = confirmed(workspace).balances;
  const cashDelta = BigInt(after.tracked) - BigInt(before.tracked);
  check(cashDelta === expectedDelta, 'Perubahan kas gagal direkonsiliasi.');
  for (const account of before.accounts) {
    const next = after.accounts.find(row => row.accountId === account.accountId);
    const restored = original?.account === account.accountId ? debitOf(original) : 0n;
    const posted = replacement?.account !== account.accountId ? 0n :
      replacement.kind === 'disbursement' ? BigInt(replacement.observedNet) : -debitOf(replacement);
    check(next && BigInt(next.balance) - BigInt(account.balance) === restored + posted,
      'Perubahan rekening gagal direkonsiliasi.');
  }
  const receipt = { request: operation, original, replacement, previousDue, nextDue, cashDelta: cashDelta.toString() };
  check(previewPeriods(state, workspace, receipt).every(row => row.before && row.after &&
    (row.kind !== 'cycle' || row.budgetBefore && row.budgetAfter)), 'Dampak periode belum dapat direkonsiliasi.');
  return { ...preview, workspace, receipts: [...preview.receipts, receipt] };
}

export function previewPeriods(before: Workspace, after: Workspace, receipt: Receipt) {
  const dates = [receipt.original?.date, receipt.replacement?.date].filter((date): date is string => !!date);
  const ranges = dates.flatMap(date => {
    const cycle = cycleAt(date, after.payday);
    return [
      { kind: 'cycle' as const, range: reportRange(after, 'cycle', date, { start: date, end: date })!, anchor: cycle.start },
      { kind: 'month' as const, range: reportRange(after, 'month', date.slice(0, 7), { start: date, end: date })!, anchor: date },
    ];
  });
  const unique = new Map(ranges.map(item => [item.kind + ':' + item.range.start, item]));
  return [...unique.values()].sort((left, right) => left.kind.localeCompare(right.kind) || left.range.start.localeCompare(right.range.start))
    .map(({ kind, range, anchor }) => {
      const first = compareReports(before, range).current;
      const last = compareReports(after, range).current;
      const firstPlan = kind === 'cycle' ? planningFacts(before, anchor) : null;
      const lastPlan = kind === 'cycle' ? planningFacts(after, anchor) : null;
      return { kind, range, before: 'totals' in first ? first.totals : null, after: 'totals' in last ? last.totals : null,
        budgetBefore: firstPlan?.actual ?? null, budgetAfter: lastPlan?.actual ?? null,
        allocationBefore: firstPlan ? remainingAllocations(firstPlan)?.[0].remaining : undefined,
        allocationAfter: lastPlan ? remainingAllocations(lastPlan)?.[0].remaining : undefined };
    });
}
