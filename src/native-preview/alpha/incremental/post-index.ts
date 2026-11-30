import { readAccountRegistry } from '../../../../engineering/m3_1-native/account-registry';
import { readOpeningFacts } from '../../../../engineering/m3_1-native/baseline';
import { accountPostings, classifyFlows } from '../../../../engineering/m3_1-native/ledger-events';
import { parseIdr } from '../../../../engineering/m3_1-native/money';
import { replayOperationAudit } from '../../../../engineering/m3_1-native/operation-audit';
import type { LedgerEvent } from '../../../../engineering/m3_1-native/ledger-events';
import type { PreviewSnapshot } from '../../controller';
import { check } from '../archive';

// Date-indexed sums and prefix extrema. Updating a backdated posting rechecks every affected
// closing balance without reprojecting the entire history. Empty dates contribute zero.
type Node = { sum: bigint; min: bigint; max: bigint; left?: Node; right?: Node };

function add(root: Node | undefined, date: number, delta: bigint, lo = -100_000, hi = 4_000_000): Node {
  const node = root ?? { sum: 0n, min: 0n, max: 0n };
  if (lo === hi) {
    node.sum += delta;
    node.min = node.sum < 0n ? node.sum : 0n;
    node.max = node.sum > 0n ? node.sum : 0n;
    return node;
  }
  const middle = Math.floor((lo + hi) / 2);
  if (date <= middle) node.left = add(node.left, date, delta, lo, middle);
  else node.right = add(node.right, date, delta, middle + 1, hi);
  const left = node.left;
  const right = node.right;
  const prefix = left?.sum ?? 0n;
  const rightMin = prefix + (right?.min ?? 0n);
  const rightMax = prefix + (right?.max ?? 0n);
  node.sum = prefix + (right?.sum ?? 0n);
  node.min = (left?.min ?? 0n) < rightMin ? left!.min : rightMin;
  node.max = (left?.max ?? 0n) > rightMax ? left!.max : rightMax;
  return node;
}

export class PostIndex {
  private readonly accounts = new Map<string, Node>();
  private readonly totals = new Map<string, Node>();
  private types = new Map<string, 'operational' | 'savings'>();
  private income = 0n;
  private expenses = 0n;
  private fees = 0n;

  constructor(snapshot: PreviewSnapshot) {
    this.setAccounts(snapshot);
    const registry = readAccountRegistry(snapshot.accounts, snapshot.today);
    check(registry.ok, 'Registry rekening gagal replay.');
    const openings = readOpeningFacts(registry.value.accounts, snapshot.baseline, snapshot.today);
    const audited = replayOperationAudit(snapshot);
    check(openings.ok && audited.ok, 'Bukti pembukaan atau audit gagal replay.');
    for (const opening of openings.value.positions) {
      this.post(opening.effectiveOn, [{ accountId: opening.accountId, delta: BigInt(opening.amount) }], false);
    }
    for (const event of audited.value.replay.events.values()) {
      if (event.status === 'posted' && event.date >= snapshot.baseline.date) this.record(event, false);
    }
  }

  setAccounts(snapshot: PreviewSnapshot) {
    this.types = new Map(snapshot.accounts.map(account => [account.id, account.type]));
  }

  record(event: LedgerEvent, validate = true) {
    this.post(event.date, accountPostings(event), validate);
    const flows = classifyFlows(event);
    this.income += flows.externalIncome ?? 0n;
    this.expenses += flows.ordinaryExpenses ?? 0n;
    this.fees += flows.transactionFees ?? 0n;
    if (validate) {
      for (const amount of [this.income, this.expenses, this.fees, this.expenses + this.fees]) {
        check(parseIdr(amount.toString()).ok, 'Arus kas melampaui batas saat replay posting.');
      }
    }
  }

  private post(on: string, postings: ReturnType<typeof accountPostings>, validate: boolean) {
    const day = Date.parse(on + 'T00:00:00.000Z') / 86_400_000;
    const changed: Node[] = [];
    for (const { accountId, delta } of postings) {
      const type = this.types.get(accountId);
      check(type, 'Rekening posting tidak tersedia.');
      const account = add(this.accounts.get(accountId), day, delta);
      const subtotal = add(this.totals.get(type), day, delta);
      const overall = add(this.totals.get('tracked'), day, delta);
      this.accounts.set(accountId, account);
      this.totals.set(type, subtotal);
      this.totals.set('tracked', overall);
      changed.push(account, subtotal, overall);
    }
    if (validate) {
      // Apply both transfer sides before checking a closing balance.
      for (const { min, max } of changed) {
        check(parseIdr(min.toString()).ok && parseIdr(max.toString()).ok, 'Saldo harian melampaui batas saat replay posting.');
      }
    }
  }
}
