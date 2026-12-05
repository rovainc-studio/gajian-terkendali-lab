import { classifyDateCoverage, parseBusinessDate } from '../m3_1-native/business-date';
import { classifyFlows, validateLedgerEvent } from '../m3_1-native/ledger-events';
import type { LedgerEvent } from '../m3_1-native/ledger-events';
import { allocate, budgetPresets, budgetTotals, cycleAt, requireIdr } from '../m3_1-native/payday-plan';
import type { BudgetPlan } from '../m3_1-native/payday-plan';
import type { Intent, RecordEntry, Stamp, State } from './finance';
import { check, encodeEqual, keys, validId } from './wire';

type Split = Readonly<{ principal: string; interest: string; admin: string; penalty: string }>;
export type Debt = Readonly<{ id: string; label: string; openedOn: string; dueOn: string; obligation: string;
  principalPaid: string; disbursed: boolean; priorPrincipal?: string; currentPaymentStarted?: true;
  monthlyPayment?: string; dashboard?: boolean; note?: string }>;
export type Payment = Extract<LedgerEvent, { kind: 'observed_repayment' }>;
type PaymentDraft = { account: string; date: string; observedDebit: string; split?: Split };
export type PaymentReference = Readonly<{ fact: Payment; version: number; allocation?: { id: string; version: number } }>;
type Movement = Extract<LedgerEvent, { kind: 'adjustment' | 'disbursement' | 'observed_repayment' }>;

export type PilotIntent = Stamp & (
  | { kind: 'adjustment'; payload: { account: string; date: string; delta: string; reason: string } }
  | { kind: 'debt-open'; payload: { label: string; obligation: string; dueOn: string; priorOpenedOn?: string;
      openedOn?: string; monthlyPayment?: string; dashboard?: boolean; note?: string } }
  | { kind: 'debt-details'; payload: { debtId: string; monthlyPayment: string | null; dashboard: boolean } }
  | { kind: 'debt-remove'; payload: { debtId: string } }
  | { kind: 'debt-disburse'; payload: { debtId: string; account: string; date: string; net: string; fee: string } }
  | { kind: 'debt-pay'; payload: PaymentDraft & { debtId: string } }
  | { kind: 'debt-allocate'; payload: { paymentId: string; split: Split; reason: string } }
  | { kind: 'debt-correct'; payload: { target: PaymentReference; replacement: PaymentDraft; reason: string } }
  | { kind: 'debt-cancel'; payload: { target: PaymentReference; reason: string } }
  | { kind: 'debt-prior'; payload: { debtId: string; account: string; date: string; observedDebit: string; split: Split; source: string } }
  | { kind: 'budget'; payload: Omit<BudgetPlan, 'version'> }
);

export const pilotKinds = ['adjustment', 'debt-open', 'debt-disburse', 'debt-pay', 'debt-allocate',
  'debt-correct', 'debt-cancel', 'debt-prior', 'budget', 'debt-details', 'debt-remove'] as const;
export type PilotState = Readonly<{
  debts: readonly Debt[]; unallocated: readonly Payment[]; budgets: readonly BudgetPlan[];
  adjustments: string; financed: string; financingCosts: string; principal: string; unknown: string;
}>;
export const emptyPilot: PilotState = { debts: [], unallocated: [], budgets: [], adjustments: '0',
  financed: '0', financingCosts: '0', principal: '0', unknown: '0' };

const text = (value: unknown, length: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= length && value === value.trim();

export function isPilotIntent(intent: { kind: string }): intent is PilotIntent {
  return (pilotKinds as readonly string[]).includes(intent.kind);
}

export function paymentTarget(intent: Intent) {
  return intent.kind === 'debt-correct' || intent.kind === 'debt-cancel'
    ? intent.payload.target : undefined;
}

function allocation(payment: Payment, split: Split) {
  check(keys(split, ['principal', 'interest', 'admin', 'penalty']), 'Pembagian pokok dan biaya tidak sah.');
  for (const part of Object.values(split)) requireIdr(part);
  return { ...split, paymentId: payment.id, debtId: payment.debtId };
}

function validatePlan(payload: Omit<BudgetPlan, 'version'>, state: State, today: string) {
  const { basis, shares, preset, start, includeExtra, overageAcknowledged } = payload;
  check(keys(payload, ['basis', 'shares', 'preset', 'start', 'includeExtra', 'overageAcknowledged']) &&
    typeof includeExtra === 'boolean' && typeof overageAcknowledged === 'boolean' &&
    start === cycleAt(today, state.payday).start &&
    keys(basis, ['origin', 'salary', 'extra', 'total']) && (basis.origin === 'salary' || basis.origin === 'estimate') &&
    Array.isArray(shares) && shares.length === 3 &&
    (preset === 'manual' || Object.hasOwn(budgetPresets, preset)), 'Rencana anggaran tidak sah.');
  const salary = requireIdr(basis.salary, 'positive');
  const extra = requireIdr(basis.extra);
  check((includeExtra || extra === 0n) && salary + extra === requireIdr(basis.total, 'positive') &&
    (basis.origin !== 'estimate' || basis.salary === state.estimate), 'Dasar anggaran berubah.');
  if (preset !== 'manual') check(encodeEqual(shares, allocate(basis.total!, preset)), 'Nominal tidak cocok dengan preset.');
  check(!budgetTotals(basis.total!, shares).deficit || overageAcknowledged, 'Konfirmasi bila alokasi melebihi dasar anggaran.');
}

export function planPilot(state: State, intent: PilotIntent, today: string) {
  const prior = state.pilot ?? emptyPilot;
  let { debts, unallocated, budgets } = prior;
  let movement: Movement | undefined;
  let reclassified: Payment | undefined;
  let reverse: Payment | undefined;
  let priorPayment: Payment | undefined;
  const header = { id: intent.id, status: 'posted' } as const;

  function paymentFor(draft: PaymentDraft, debtId: string) {
    const { account, date, observedDebit, split } = draft;
    check(debts.some(row => row.id === debtId && date >= row.openedOn), 'Cicilan tidak cocok dengan utang.');
    const payment: Payment = { ...header, kind: 'observed_repayment', debtId, account, date, observedDebit };
    if (split !== undefined) return { ...payment, allocation: allocation(payment, split) };
    check(unallocated.length < 64, 'Konfirmasi cicilan tertunda sebelum mencatat cicilan baru.');
    unallocated = [...unallocated, payment];
    return payment;
  }

  switch (intent.kind) {
    case 'adjustment': {
      const { account, date, delta, reason } = intent.payload;
      check(keys(intent.payload, ['account', 'date', 'delta', 'reason']) && text(reason, 120), 'Alasan penyesuaian diperlukan.');
      movement = { ...header, kind: 'adjustment', account, date, delta };
      break;
    }
    case 'debt-open': {
      const { label, obligation, dueOn, priorOpenedOn, openedOn, monthlyPayment, dashboard, note } = intent.payload;
      const optional = { priorOpenedOn, openedOn, monthlyPayment, dashboard, note };
      const start = priorOpenedOn ?? openedOn ?? today;
      check(keys(intent.payload, ['label', 'obligation', 'dueOn',
        ...Object.keys(optional).filter(key => optional[key as keyof typeof optional] !== undefined)]) &&
        text(label, 60) && parseBusinessDate(dueOn).ok && parseBusinessDate(start).ok && dueOn >= start &&
        (priorOpenedOn === undefined ? start >= state.baseline.date && start <= today
          : openedOn === undefined && start < state.baseline.date) &&
        (dashboard === undefined || typeof dashboard === 'boolean') && (note === undefined || text(note, 120)),
      'Nama, tanggal atau pengaturan cicilan tidak sah.');
      requireIdr(obligation, 'positive');
      if (monthlyPayment !== undefined) requireIdr(monthlyPayment, 'positive');
      check(debts.length < 32, 'Batas utang tercapai.');
      debts = [...debts, { id: intent.id, label, obligation, openedOn: start, dueOn, principalPaid: '0',
        disbursed: false, ...(priorOpenedOn === undefined ? {} : { priorPrincipal: '0' }),
        ...(monthlyPayment === undefined ? {} : { monthlyPayment }),
        ...(dashboard === undefined ? {} : { dashboard }), ...(note === undefined ? {} : { note }) }];
      break;
    }
    case 'debt-details': {
      const { debtId, monthlyPayment, dashboard } = intent.payload;
      check(keys(intent.payload, ['debtId', 'monthlyPayment', 'dashboard']) &&
        debts.some(row => row.id === debtId) && typeof dashboard === 'boolean', 'Pengaturan utang tidak sah.');
      if (monthlyPayment !== null) requireIdr(monthlyPayment, 'positive');
      debts = debts.map(row => {
        if (row.id !== debtId) return row;
        const { monthlyPayment: previous, ...rest } = row;
        return { ...rest, dashboard, ...(monthlyPayment === null ? {} : { monthlyPayment }) };
      });
      break;
    }
    case 'debt-remove': {
      const { debtId } = intent.payload;
      check(keys(intent.payload, ['debtId']) && debts.some(row => row.id === debtId), 'Utang tidak ditemukan.');
      debts = debts.filter(row => row.id !== debtId);
      break;
    }
    case 'debt-disburse': {
      const { debtId, account, date, net, fee } = intent.payload;
      const debt = debts.find(row => row.id === debtId);
      check(keys(intent.payload, ['debtId', 'account', 'date', 'net', 'fee']) && debt && !debt.disbursed && debt.priorPrincipal === undefined &&
        debt.principalPaid === '0' && !unallocated.some(row => row.debtId === debtId) && date >= debt.openedOn, 'Pencairan sudah dicatat atau tidak tersedia.');
      movement = { ...header, kind: 'disbursement', account, date, debtId, gross: debt.obligation, observedNet: net, withheldFee: fee };
      debts = debts.map(row => row.id === debtId ? { ...row, disbursed: true } : row);
      break;
    }
    case 'debt-pay': {
      const { debtId, split } = intent.payload;
      check(keys(intent.payload, split === undefined ? ['debtId', 'account', 'date', 'observedDebit']
        : ['debtId', 'account', 'date', 'observedDebit', 'split']), 'Cicilan tidak cocok dengan utang.');
      movement = paymentFor(intent.payload, debtId);
      debts = debts.map(row => row.id === debtId && row.priorPrincipal !== undefined ? { ...row, currentPaymentStarted: true } : row);
      break;
    }
    case 'debt-correct':
    case 'debt-cancel': {
      const { target, reason } = intent.payload;
      const replacement = intent.kind === 'debt-correct' ? intent.payload.replacement : undefined;
      const fields = replacement?.split === undefined ? ['account', 'date', 'observedDebit'] : ['account', 'date', 'observedDebit', 'split'];
      check(keys(intent.payload, intent.kind === 'debt-correct' ? ['target', 'reason', 'replacement'] : ['target', 'reason']) &&
        (intent.kind !== 'debt-correct' || keys(replacement, fields)) &&
        keys(target, ['fact', 'version', ...(target?.allocation === undefined ? [] : ['allocation'])]) &&
        target.fact?.kind === 'observed_repayment' && validId(target.fact.id) && text(reason, 120) &&
        (!target.allocation || keys(target.allocation, ['id', 'version']) && validId(target.allocation.id)),
      'Tinjauan koreksi cicilan tidak sah.');
      reverse = target.fact;
      check(!!reverse.allocation !== unallocated.some(row => row.id === reverse!.id), 'Gunakan bukti pembagian pembayaran terbaru.');
      unallocated = unallocated.filter(row => row.id !== reverse!.id);
      if (replacement) movement = paymentFor(replacement, reverse.debtId);
      break;
    }
    case 'debt-prior': {
      const { debtId, date, account, split, observedDebit, source } = intent.payload;
      const debt = debts.find(row => row.id === debtId);
      check(keys(intent.payload, ['debtId', 'date', 'account', 'split', 'observedDebit', 'source']) && text(source, 120) &&
        debt?.priorPrincipal !== undefined && !debt.currentPaymentStarted && parseBusinessDate(date).ok &&
        date >= debt.openedOn && date < state.baseline.date, 'Catat bukti prabaseline sebelum pembayaran pada periode berjalan.');
      const payment: Payment = { ...header, kind: 'observed_repayment', debtId, date, account, observedDebit };
      priorPayment = { ...payment, allocation: allocation(payment, split) };
      const initialAccounts = new Map(state.accounts.filter(row => row.openedOn <= state.baseline.date).map(row => [row.id, row]));
      check(!validateLedgerEvent({ ...priorPayment, status: 'quarantined' }, initialAccounts, today), 'Bukti pokok, biaya, atau debit historis tidak cocok.');
      const principal = String(BigInt(debt.priorPrincipal) + BigInt(split.principal));
      requireIdr(principal);
      debts = debts.map(row => row.id === debtId ? { ...row, priorPrincipal: principal } : row);
      break;
    }
    case 'debt-allocate': {
      const { paymentId, split, reason } = intent.payload;
      const payment = unallocated.find(row => row.id === paymentId);
      check(keys(intent.payload, ['paymentId', 'split', 'reason']) && validId(paymentId) && payment && text(reason, 120),
        'Cicilan belum teralokasi atau alasan tidak tersedia.');
      reclassified = { ...payment, allocation: allocation(payment, split) };
      unallocated = unallocated.filter(row => row.id !== paymentId);
      break;
    }
    case 'budget': {
      validatePlan(intent.payload, state, today);
      check(budgets.length < 24 || budgets.some(plan => plan.start === intent.payload.start), 'Batas siklus pilot tercapai.');
      budgets = [...budgets.filter(row => row.start !== intent.payload.start), { ...intent.payload, version: intent.expectedVersion + 1 }];
      break;
    }
  }

  const source = movement ?? reclassified;
  if (source) {
    const coverage = classifyDateCoverage(source.date, state.baseline.date, today);
    const issue = validateLedgerEvent(source, new Map(state.accounts.map(row => [row.id, row])), today);
    check(coverage.ok && coverage.value === 'covered' && !issue, 'Fakta kas tidak dapat dicatat: ' + (issue?.code ?? 'di luar histori'));
  }
  const payment = source?.kind === 'observed_repayment' ? source : undefined;
  if (payment?.allocation || reverse?.allocation) {
    const paid = BigInt(payment?.allocation?.principal ?? '0') - BigInt(reverse?.allocation?.principal ?? '0');
    const debtId = payment?.debtId ?? reverse?.debtId;
    debts = debts.map(row => {
      if (row.id !== debtId) return row;
      const next = BigInt(row.principalPaid) + paid;
      const priorPrincipal = BigInt(row.priorPrincipal ?? '0');
      check(next >= 0n && (paid <= 0n || next + priorPrincipal <= BigInt(row.obligation)),
        'Pokok cicilan melampaui sisa pokok utang.');
      return { ...row, principalPaid: String(next) };
    });
  }
  const flow = source ? classifyFlows(source) : {};
  const oldFlow = reverse ? classifyFlows(reverse) : {};
  const totals = { adjustments: BigInt(prior.adjustments) + (flow.signedAdjustments ?? 0n),
    financed: BigInt(prior.financed) + (flow.loanDisbursement ?? 0n),
    financingCosts: BigInt(prior.financingCosts) + (flow.financingFees ?? 0n) - (oldFlow.financingFees ?? 0n),
    principal: BigInt(prior.principal) + (flow.principalRepayment ?? 0n) - (oldFlow.principalRepayment ?? 0n),
    unknown: BigInt(prior.unknown) + (flow.unclassifiedOutflow ?? 0n) -
      BigInt(reclassified?.observedDebit ?? '0') - (oldFlow.unclassifiedOutflow ?? 0n) };
  for (const [key, total] of Object.entries(totals)) requireIdr(String(total), key === 'adjustments' ? 'signed' : 'nonnegative');
  return { movement, reclassified, reverse, priorPayment, state: { debts, unallocated, budgets, adjustments: String(totals.adjustments),
    financed: String(totals.financed), financingCosts: String(totals.financingCosts), principal: String(totals.principal),
    unknown: String(totals.unknown) } satisfies PilotState };
}


export function debtHasHistory(debtId: string, records: readonly RecordEntry[]) {
  return records.some(({ movement, priorPayment, reclassified, intent }) =>
    (movement?.kind === 'disbursement' || movement?.kind === 'observed_repayment') && movement.debtId === debtId ||
    priorPayment?.debtId === debtId || reclassified?.debtId === debtId || paymentTarget(intent)?.fact.debtId === debtId);
}

export function checkDebtRemoval(debtId: string, records: readonly RecordEntry[]) {
  check(records.some(({ intent }) => intent.kind === 'debt-open' && intent.id === debtId) &&
    !debtHasHistory(debtId, records), 'Utang memiliki riwayat terkait atau pendaftarannya belum terverifikasi.');
}
