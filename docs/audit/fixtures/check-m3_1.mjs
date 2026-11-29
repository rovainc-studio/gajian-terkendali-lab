import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('./m3_1.json', import.meta.url), 'utf8'));
assert.equal(fixture.version, 1);
assert.equal(fixture.currency, 'IDR');
assert.equal(fixture.source, 'synthetic');
const maximum = BigInt(Number.MAX_SAFE_INTEGER);
assert.equal(fixture.maxIdr, String(maximum));
const inRange = value => value >= -maximum && value <= maximum;
const sum = values => values.reduce((total, value) => total + value, 0n);

function parse(field, input) {
  if (field === 'opening' && input === '') return 'missing';
  if (typeof input !== 'string' || !/^(?:0|-?[1-9][0-9]*)$/.test(input)) return 'invalid';
  const value = BigInt(input);
  if (field === 'principal' && value <= 0n || field === 'fee' && value < 0n) return 'invalid';
  return inRange(value) ? input : 'overflow';
}

function moneyResult(test) {
  switch (test.operation) {
    case 'parse':
      return parse(test.field, test.input);
    case 'sum': {
      const terms = test.terms.map(term => {
        assert.equal(parse('opening', term), term, test.id);
        return BigInt(term);
      });
      const value = sum(terms);
      return inRange(value) ? String(value) : 'overflow';
    }
    case 'round': {
      const numerator = BigInt(test.numerator);
      const denominator = BigInt(test.denominator);
      if (!denominator) return 'invalid';
      const magnitude = numerator < 0n ? -numerator : numerator;
      const divisor = denominator < 0n ? -denominator : denominator;
      const rounded = (2n * magnitude + divisor) / (2n * divisor);
      const value = (numerator < 0n) === (denominator < 0n) ? rounded : -rounded;
      return inRange(value) ? String(value) : 'overflow';
    }
    default:
      assert.fail('Unknown money operation ' + test.operation);
  }
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const [year, month, day] = value.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function dateResult(test) {
  if (test.operation === 'validate') return validDate(test.input) ? 'valid' : 'invalid';
  assert.equal(test.operation, 'resolve');
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: test.zone, calendar: 'gregory', numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(test.instant));
    const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return [fields.year, fields.month, fields.day].join('-');
  } catch (error) {
    if (error instanceof RangeError) return 'invalid';
    throw error;
  }
}

function amount(event, key, field = 'fee') {
  const value = event[key];
  assert.equal(typeof value, 'string', event.id + ' ' + key);
  assert.equal(parse(field, value), value, event.id + ' ' + key);
  return BigInt(value);
}

// Cross-check the hand-written checkpoint values using account postings and a separate cash bridge.
// This checker consumes only synthetic audit inputs and never loads the lab engine or an adapter.
function project(ledger, checkpoint) {
  const { asOf } = checkpoint;
  assert(validDate(asOf) && asOf <= ledger.today, checkpoint.id);
  if (asOf < ledger.baseline) return { coverage: 'outside_baseline' };
  if (checkpoint.openingOnly) assert.equal(asOf, ledger.baseline);
  const balances = new Map(ledger.accounts.map(account => [account.id, amount(account, 'opening', 'opening')]));
  const openingTotal = sum([...balances.values()]);
  const flows = { income: 0n, disbursementGross: 0n, expenses: 0n, fees: 0n, repaidPrincipal: 0n, adjustments: 0n };
  let count = 0;
  let adjustmentCount = 0;

  const post = (id, delta) => {
    assert(balances.has(id), 'Unknown account ' + id);
    assert(inRange(delta), 'Overflow in posting ' + id);
    balances.set(id, balances.get(id) + delta);
  };
  const fee = value => {
    flows.fees += value;
    flows.expenses += value;
  };

  const eligible = ledger.events.filter(event => !checkpoint.openingOnly
    && event.status === 'posted' && event.date >= ledger.baseline && event.date <= asOf);
  // Fixture adjustments already contain the frozen before-image. Sort replay for deterministic auditing.
  eligible.sort((left, right) => left.date.localeCompare(right.date)
    || (left.recordedAt ?? '').localeCompare(right.recordedAt ?? ''));
  for (const event of eligible) {
    switch (event.kind) {
      case 'income': {
        const value = amount(event, 'amount', 'principal');
        post(event.account, value);
        flows.income += value;
        break;
      }
      case 'expense': {
        const value = amount(event, 'amount', 'principal');
        const cost = amount(event, 'fee');
        post(event.account, -value - cost);
        flows.expenses += value;
        fee(cost);
        break;
      }
      case 'transfer': {
        const sent = amount(event, 'sent', 'principal');
        const received = 'received' in event ? amount(event, 'received') : sent;
        const cost = amount(event, 'fee');
        assert(received <= sent && event.account !== event.destination, event.id);
        post(event.account, -sent - cost);
        post(event.destination, received);
        fee(sent - received + cost);
        break;
      }
      case 'combined_transfer': {
        const principal = amount(event, 'storedPrincipal', 'principal');
        const combinedFee = amount(event, 'storedCombinedFee');
        assert(event.account !== event.destination, event.id);
        post(event.account, -principal - combinedFee);
        post(event.destination, principal);
        fee(combinedFee);
        break;
      }
      case 'disbursement': {
        const observed = amount(event, 'observedNet');
        const gross = amount(event, 'gross', 'principal');
        const cost = amount(event, 'withheldFee');
        assert.equal(observed + cost, gross, event.id);
        post(event.account, observed);
        flows.disbursementGross += gross;
        fee(cost);
        break;
      }
      case 'repayment': {
        const debit = amount(event, 'observedDebit', 'principal');
        const principal = amount(event, 'principal');
        const cost = sum(['interest', 'admin', 'penalty'].map(key => amount(event, key)));
        assert.equal(principal + cost, debit, event.id);
        post(event.account, -debit);
        flows.repaidPrincipal += principal;
        fee(cost);
        break;
      }
      case 'adjustment': {
        const previous = amount(event, 'predicted', 'opening');
        assert.equal(previous, balances.get(event.account), event.id);
        assert(event.reason.trim() && Number.isFinite(Date.parse(event.recordedAt)), event.id);
        const delta = amount(event, 'observed', 'opening') - previous;
        assert.notEqual(delta, 0n, event.id);
        post(event.account, delta);
        flows.adjustments += delta;
        adjustmentCount++;
        continue;
      }
      case 'debt_registration':
      case 'allocation':
        continue;
      default:
        assert.fail('Unknown event kind ' + event.kind);
    }
    count++;
  }

  const cash = sum([...balances.values()]);
  const operational = sum(ledger.accounts.filter(account => account.type === 'operational')
    .map(account => balances.get(account.id)));
  const savings = sum(ledger.accounts.filter(account => account.type === 'savings')
    .map(account => balances.get(account.id)));
  assert.equal(cash, operational + savings, checkpoint.id);
  assert.equal(cash, openingTotal + flows.income + flows.disbursementGross
    - flows.expenses - flows.repaidPrincipal + flows.adjustments, checkpoint.id);
  const stringify = values => Object.fromEntries([...values].map(([key, value]) => {
    assert(inRange(value), checkpoint.id + ' overflow ' + key);
    return [key, String(value)];
  }));
  return {
    accounts: stringify(balances),
    ...stringify(Object.entries({ operational, savings, cash, ...flows })),
    count,
    adjustmentCount,
  };
}

function uniqueIds(items) {
  assert(items.every(item => typeof item.id === 'string' && item.id.length));
  assert.equal(new Set(items.map(item => item.id)).size, items.length);
}

uniqueIds([...fixture.ledgers, ...fixture.money, ...fixture.dates]);
let checkpoints = 0;
for (const ledger of fixture.ledgers) {
  assert(validDate(ledger.baseline) && validDate(ledger.today) && ledger.baseline <= ledger.today, ledger.id);
  uniqueIds(ledger.accounts);
  uniqueIds(ledger.events);
  uniqueIds(ledger.checkpoints);
  const accountIds = new Set(ledger.accounts.map(account => account.id));
  for (const account of ledger.accounts) assert(['operational', 'savings'].includes(account.type), account.id);
  for (const event of ledger.events) {
    assert(validDate(event.date), event.id);
    assert(['posted', 'cancelled', 'quarantined'].includes(event.status), event.id);
    if (event.date > ledger.today) assert.equal(event.status, 'quarantined', event.id);
    if ('account' in event) assert(accountIds.has(event.account), event.id);
    if ('destination' in event) assert(accountIds.has(event.destination), event.id);
  }
  for (const checkpoint of ledger.checkpoints) {
    const label = ledger.id + '/' + checkpoint.id;
    assert.deepEqual(project(ledger, checkpoint), checkpoint.expected, label);
    assert.deepEqual(project({ ...ledger, events: [...ledger.events].reverse() }, checkpoint), checkpoint.expected, label + ' reversed');
    checkpoints++;
  }
}
for (const test of fixture.money) assert.equal(moneyResult(test), test.expected, test.id);
for (const test of fixture.dates) assert.equal(dateResult(test), test.expected, test.id);
console.log(`M3.1 fixtures: ${fixture.ledgers.length} ledgers, ${checkpoints} checkpoints x 2 orders, ${fixture.money.length} money cases, ${fixture.dates.length} date cases passed.`);
