import type { BudgetShares, PlanningTransaction } from '../engineering/m3_1-native/payday-plan';
import type { RecordEntry, State } from '../engineering/layout4/finance';
import type { PaymentReference } from '../engineering/layout4/pilot-finance';
import type { LedgerEvent } from '../engineering/m3_1-native/ledger-events';
import { ADMIN_CATEGORY } from '../src/native-preview/categories';
import type { Category } from '../src/native-preview/categories';

type Group = Category['budgetGroup'];
const defaults = new Map<string, Group>([
  ...['food', 'transport', 'household', 'child', 'internet', 'power', 'health', 'education', 'admin']
    .map((category): [string, Group] => ['expense-' + category, 'needs']),
  ['expense-entertainment', 'wants'],
  ['expense-installment', 'debt'],
]);

export function budgetCategoryChoices(records: readonly RecordEntry[]) {
  const choices = new Map(defaults);
  for (const { intent } of records) {
    if (intent.kind === 'category' && (intent.payload.action === 'edit' || intent.payload.action === 'create')) {
      choices.set(intent.payload.categoryId, intent.payload.style.budgetGroup);
    }
  }
  return choices;
}

export function reportEvents(records: readonly RecordEntry[]) {
  const events = new Map<string, LedgerEvent>();
  const metadata = new Map<string, PlanningTransaction>();
  const categoryNames = new Map<string, { id: string; label: string; feeLabel?: string }>();
  const payments = new Map<string, PaymentReference>();
  const configured = new Set<string>();
  const budgetGroup = ({ id, budgetGroup }: Pick<Category, 'id' | 'budgetGroup'>): Group =>
    budgetGroup || (configured.has(id) ? '' : defaults.get(id) ?? '');
  for (const { intent, version, transaction, movement, reclassified } of records) {
    let priorGroup: Group | undefined;
    if (intent.kind === 'category' && (intent.payload.action === 'edit' || intent.payload.action === 'create')) {
      configured.add(intent.payload.categoryId);
    }
    if (intent.kind === 'correct' || intent.kind === 'cancel' || intent.kind === 'reclassify') {
      const target = intent.payload.target.event.id;
      if (intent.kind === 'correct' && categoryNames.get(target)?.id === transaction?.details.category.id) {
        priorGroup = metadata.get(target)?.expenseGroup;
      }
      events.delete(target);
      metadata.delete(target);
      categoryNames.delete(target);
    }
    if (intent.kind === 'debt-correct' || intent.kind === 'debt-cancel') {
      events.delete(intent.payload.target.fact.id);
      payments.delete(intent.payload.target.fact.id);
    }
    if (transaction) {
      const { event, details } = transaction;
      const explicitGroup = intent.kind === 'reclassify' || intent.kind === 'post' ? intent.payload.budgetGroup
        : intent.kind === 'correct' ? intent.payload.replacement.budgetGroup : undefined;
      events.set(event.id, event);
      categoryNames.set(event.id, { id: details.category.id, label: details.category.name, feeLabel: details.feeCategory?.name });
      metadata.set(event.id, event.kind === 'income' ? { incomeCategory: details.category.id } : {
        expenseGroup: explicitGroup ?? priorGroup ?? budgetGroup(details.category),
        feeGroup: budgetGroup(details.feeCategory ?? { id: ADMIN_CATEGORY, budgetGroup: '' }),
      });
    }
    if (movement) {
      events.set(movement.id, movement);
      if (movement.kind === 'observed_repayment') payments.set(movement.id, { fact: movement, version });
    }
    if (reclassified) {
      events.set(reclassified.id, reclassified);
      const target = payments.get(reclassified.id);
      if (target) payments.set(reclassified.id, { ...target, fact: reclassified, allocation: { id: intent.id, version } });
    }
  }
  return { events: [...events.values()], metadata, payments, categoryNames };
}

export function budgetAllocation(shares: BudgetShares, debts: NonNullable<State['pilot']>['debts'], salary: string | null) {
  const active = debts.filter(debt => BigInt(debt.obligation) > BigInt(debt.principalPaid) + BigInt(debt.priorPrincipal ?? '0'));
  const monthly = active.reduce((sum, debt) => sum + BigInt(debt.monthlyPayment ?? '0'), 0n);
  const first = BigInt(shares[0]);
  const income = BigInt(salary ?? '0');
  const cap = income > 0n ? income * 30n / 100n : null;
  const planned = [monthly, cap ?? monthly, first].reduce((least, value) => value < least ? value : least);
  return {
    amounts: [first - planned, planned, BigInt(shares[1]), BigInt(shares[2])] as const,
    monthly, cap,
    excess: cap !== null && monthly > cap ? monthly - cap : 0n,
    gap: monthly - planned,
    deficit: monthly > first ? monthly - first : 0n,
    ratio: income > 0n ? monthly * 10000n / income : null,
    incomplete: active.some(debt => debt.monthlyPayment === undefined),
  };
}

export function reallocateBudget(shares: BudgetShares, value: bigint, destination: 'wants' | 'savings'): BudgetShares {
  const [needs, wants, savings] = shares.map(share => BigInt(share));
  if (value < 0n || value > needs) throw new Error('Jumlah realokasi melebihi porsi kebutuhan.');
  return [String(needs - value), String(wants + (destination === 'wants' ? value : 0n)),
    String(savings + (destination === 'savings' ? value : 0n))];
}
