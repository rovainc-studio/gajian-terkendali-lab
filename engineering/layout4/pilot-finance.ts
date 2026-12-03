import { classifyDateCoverage, parseBusinessDate } from '../m3_1-native/business-date';
import { classifyFlows, validateLedgerEvent } from '../m3_1-native/ledger-events';
import type { LedgerEvent } from '../m3_1-native/ledger-events';
import { allocate, budgetPresets, budgetTotals, cycleAt, requireIdr } from '../m3_1-native/payday-plan';
import type { BudgetPlan } from '../m3_1-native/payday-plan';
import type { Stamp, State } from './finance';
import { check, encodeEqual, keys, validId } from './wire';

type Split = Readonly<{ principal: string; interest: string; admin: string; penalty: string }>;
type Debt = Readonly<{ id: string; label: string; openedOn: string; dueOn: string; obligation: string;
  principalPaid: string; disbursed: boolean }>;
export type Payment = Extract<LedgerEvent, { kind: 'observed_repayment' }>;
type Movement = Extract<LedgerEvent, { kind: 'adjustment' | 'disbursement' | 'observed_repayment' }>;

export type PilotIntent = Stamp & (
  | { kind: 'adjustment'; payload: { account: string; date: string; delta: string; reason: string } }
  | { kind: 'debt-open'; payload: { label: string; obligation: string; dueOn: string } }
  | { kind: 'debt-disburse'; payload: { debtId: string; account: string; date: string; net: string; fee: string } }
  | { kind: 'debt-pay'; payload: { debtId: string; account: string; date: string; observedDebit: string; split?: Split } }
  | { kind: 'debt-allocate'; payload: { paymentId: string; split: Split; reason: string } }
  | { kind: 'budget'; payload: Omit<BudgetPlan, 'version'> }
);

export const pilotKinds = ['adjustment', 'debt-open', 'debt-disburse', 'debt-pay', 'debt-allocate', 'budget'] as const;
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
  const header = { id: intent.id, status: 'posted' } as const;

  switch (intent.kind) {
    case 'adjustment': {
      const { account, date, delta, reason } = intent.payload;
      check(keys(intent.payload, ['account', 'date', 'delta', 'reason']) && text(reason, 120), 'Alasan penyesuaian diperlukan.');
      movement = { ...header, kind: 'adjustment', account, date, delta };
      break;
    }
    case 'debt-open': {
      const { label, obligation, dueOn } = intent.payload;
      check(keys(intent.payload, ['label', 'obligation', 'dueOn']) && text(label, 60) &&
        parseBusinessDate(dueOn).ok && dueOn >= today, 'Nama atau tanggal cicilan tidak sah.');
      requireIdr(obligation, 'positive');
      check(debts.length < 32, 'Batas utang pilot tercapai.');
      debts = [...debts, { id: intent.id, label, obligation, openedOn: today, dueOn, principalPaid: '0', disbursed: false }];
      break;
    }
    case 'debt-disburse': {
      const { debtId, account, date, net, fee } = intent.payload;
      const debt = debts.find(row => row.id === debtId);
      check(keys(intent.payload, ['debtId', 'account', 'date', 'net', 'fee']) && debt && !debt.disbursed &&
        debt.principalPaid === '0' && !unallocated.some(row => row.debtId === debtId) && date >= debt.openedOn, 'Pencairan sudah dicatat atau tidak tersedia.');
      movement = { ...header, kind: 'disbursement', account, date, debtId, gross: debt.obligation, observedNet: net, withheldFee: fee };
      debts = debts.map(row => row.id === debtId ? { ...row, disbursed: true } : row);
      break;
    }
    case 'debt-pay': {
      const { debtId, account, date, observedDebit, split } = intent.payload;
      check(keys(intent.payload, split === undefined ? ['debtId', 'account', 'date', 'observedDebit']
        : ['debtId', 'account', 'date', 'observedDebit', 'split']) &&
        debts.some(row => row.id === debtId && date >= row.openedOn), 'Cicilan tidak cocok dengan utang.');
      const payment: Payment = { ...header, kind: 'observed_repayment', debtId, account, date, observedDebit };
      if (split !== undefined) movement = { ...payment, allocation: allocation(payment, split) };
      else {
        check(unallocated.length < 64, 'Konfirmasi cicilan tertunda sebelum mencatat cicilan baru.');
        movement = payment;
        unallocated = [...unallocated, payment];
      }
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
  if (payment?.allocation) {
    const paid = requireIdr(payment.allocation.principal);
    debts = debts.map(row => {
      if (row.id !== payment.debtId) return row;
      const next = BigInt(row.principalPaid) + paid;
      check(next <= BigInt(row.obligation), 'Pokok cicilan melampaui sisa pokok utang.');
      return { ...row, principalPaid: String(next) };
    });
  }
  const flow = source ? classifyFlows(source) : {};
  const totals = { adjustments: BigInt(prior.adjustments) + (flow.signedAdjustments ?? 0n),
    financed: BigInt(prior.financed) + (flow.loanDisbursement ?? 0n),
    financingCosts: BigInt(prior.financingCosts) + (flow.financingFees ?? 0n),
    principal: BigInt(prior.principal) + (flow.principalRepayment ?? 0n),
    unknown: BigInt(prior.unknown) + (flow.unclassifiedOutflow ?? 0n) - BigInt(reclassified?.observedDebit ?? '0') };
  for (const [key, total] of Object.entries(totals)) requireIdr(String(total), key === 'adjustments' ? 'signed' : 'nonnegative');
  return { movement, reclassified, state: { debts, unallocated, budgets, adjustments: String(totals.adjustments),
    financed: String(totals.financed), financingCosts: String(totals.financingCosts), principal: String(totals.principal),
    unknown: String(totals.unknown) } satisfies PilotState };
}
