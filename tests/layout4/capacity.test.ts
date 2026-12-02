import assert from 'node:assert/strict';
import { it } from 'vitest';
import { Layout4, restoreLayout4 } from '../../engineering/layout4/client';
import type { Draft, Intent } from '../../engineering/layout4/finance';
import { ProjectQuota, RequestMeter } from '../../engineering/layout4/mock';
import { DenseSheetsGrid } from '../../engineering/layout4/sheets-grid';
import { LIMIT, bytes } from '../../engineering/layout4/wire';
import { at, binding, expense, income, opening, post, transfer } from './fixtures';

const DAY = 86_400_000;
const sampleAt = [1000, 5000, 10_000];
type Meter = RequestMeter['totals'];
type Sample = ReturnType<typeof sample>;
const mib = (size: number) => Number((size / 1024 ** 2).toFixed(1));
const memory = () => {
  const { heapUsed, rss } = process.memoryUsage();
  return { heapMiB: mib(heapUsed), rssMiB: mib(rss) };
};

function sample(previous: Meter, next: Meter, started: number) {
  const local = performance.now() - started;
  const delta = (key: keyof Meter) => next[key] - previous[key];
  return { local, network: local + delta('virtualMs'), reads: delta('reads'), writes: delta('writes'),
    readBytes: delta('readBytes'), writeBytes: delta('writeBytes'), requestBytes: delta('requestedBytes') - delta('writeBytes'),
    cells: delta('addressedCells') };
}

function summary(scenario: string, measures: readonly Sample[]) {
  assert(measures.length >= 30, scenario);
  const stats = (key: 'local' | 'network') => {
    const values = measures.map(row => row[key]).sort((a, b) => a - b);
    return [0.5, 0.95].map(p => Number(values[Math.ceil(p * values.length) - 1].toFixed(2)));
  };
  const max = (key: keyof Sample) => Math.max(...measures.map(row => row[key]));
  const [localP50, localP95] = stats('local');
  const [simP50, simP95] = stats('network');
  return { scenario, n: measures.length, localP50, localP95, simP50, simP95,
    reads: max('reads'), writes: max('writes'), readBytes: max('readBytes'), writeBytes: max('writeBytes'),
    requestBytes: max('requestBytes'), addressed: max('cells') };
}

/** Independent cash oracle. It shares fixture inputs, not the journal, projection or posting helpers. */
class Oracle {
  readonly accounts = new Map([['ops', 900000n], ['save', 80000n]]);
  readonly effective = new Map<string, Draft>();
  income = 0n;
  expense = 0n;
  fee = 0n;

  apply(id: string, draft: Draft, sign: bigint) {
    const amount = BigInt(draft.amount) * sign;
    const fee = BigInt(draft.fee ?? '0') * sign;
    const source = this.accounts.get(draft.account)!;
    switch (draft.kind) {
      case 'income':
        this.income += amount;
        this.accounts.set(draft.account, source + amount);
        break;
      case 'expense':
        this.expense += amount;
        this.accounts.set(draft.account, source - amount - fee);
        break;
      case 'transfer':
        this.accounts.set(draft.account, source - amount - fee);
        this.accounts.set(draft.destination!, this.accounts.get(draft.destination!)! + amount);
        break;
    }
    this.fee += fee;
    if (sign > 0) this.effective.set(id, draft);
    else this.effective.delete(id);
  }

  check(projection: Awaited<ReturnType<Layout4['open']>>) {
    assert.equal(projection.difference, '0');
    assert.equal(projection.count, this.effective.size);
    assert.equal(projection.tracked, String([...this.accounts.values()].reduce((sum, amount) => sum + amount, 0n)));
    assert.equal(projection.income, String(this.income));
    assert.equal(projection.expenses, String(this.expense));
    assert.equal(projection.fees, String(this.fee));
    for (const { id, amount } of projection.accounts) assert.equal(amount, String(this.accounts.get(id)));
  }
}

it.runIf(process.env.GT_LAYOUT4_BENCH === '1')('measures 10k sequential Layout 4 commits and full independent recovery', async () => {
  let time = Date.parse(at);
  const clock = () => new Date(time);
  let quotaOffset = 0;
  const meter = new RequestMeter({ clock: () => time + quotaOffset, perUser: 60, project: new ProjectQuota() });
  const dense = process.env.GT_LAYOUT4_DENSE === '1';
  const client = await Layout4.create(binding, opening, meter, clock, dense ? new DenseSheetsGrid() : undefined);
  const oracle = new Oracle();
  const commits = new Map(sampleAt.map(n => [n, [] as Sample[]]));
  const opens = new Map(sampleAt.map(n => [n, [] as Sample[]]));
  const rotations: Sample[] = [];
  const corrections: Sample[] = [];
  const cancellations: Sample[] = [];
  const reviews: Sample[] = [];
  const storage: object[] = [];
  const workload = [0, 0, 0];
  let nextReview = 1;
  let segment = 0;
  let day = 0;
  let position = 0;
  let peak = memory();
  const startedAll = performance.now();

  for (let i = 1; i <= 10_000; i++) {
    const group = i <= 3330 ? 0 : i <= 6670 ? 1 : 2;
    const rate = [5, 10, 20][group];
    position++;
    if (position > rate) { day++; position = 1; }
    time = Date.parse(at) + day * DAY + position * 60_000;
    workload[group]++;
    const id = 'op-' + i;
    const stamp = client.stamp(id);
    const date = new Date(time - (i % 25) * DAY).toISOString().slice(0, 10);
    let intent: Intent;
    let old: [string, Draft] | undefined;
    let draft: Draft | undefined;
    if (i === 1 || i % 701 === 0) {
      intent = { ...stamp, kind: 'cycle', payload: { day: i % 2 ? 31 : 28, estimate: '5987457' } };
    } else if (i === 2 || i === 2100) {
      const style = { name: i === 2 ? 'Transportasi uji' : 'Transportasi sintetik lain', color: 'clay', icon: 'list', budgetGroup: 'needs' } as const;
      intent = { ...stamp, kind: 'category', payload: i === 2 ? { expectedVersion: stamp.expectedVersion,
        action: 'create', kind: 'expense', categoryId: 'travel', style } :
        { expectedVersion: stamp.expectedVersion, action: 'edit', id: 'travel', categoryId: 'travel', style } };
    } else if (i === 3 || i === 7000) {
      intent = { ...stamp, kind: 'account', payload: i === 3
        ? { expectedVersion: stamp.expectedVersion, kind: 'open', accountId: 'project', label: 'Kas simulasi', type: 'operational' }
        : { expectedVersion: stamp.expectedVersion, kind: 'rename', accountId: 'project', id: 'project', label: 'Kas proyek baru' } };
      if (i === 3) oracle.accounts.set('project', 0n);
    } else if (i > 600 && i % 83 === 0) {
      do {
        const selected = 'op-' + nextReview++;
        const original = oracle.effective.get(selected);
        if (original) old = [selected, original];
      } while (!old);
      const beforeReview = meter.totals;
      const reviewStart = performance.now();
      const target = await client.review(old[0]);
      reviews.push(sample(beforeReview, meter.totals, reviewStart));
      assert(target.version < i - 250);
      if (i % 2) {
        draft = { ...old[1], amount: String(BigInt(old[1].amount) + 7n), note: 'Bukti koreksi sintetis' };
        intent = { ...stamp, kind: 'correct', payload: { target, replacement: draft, reason: 'Koreksi struk lama' } };
      } else intent = { ...stamp, kind: 'cancel', payload: { target, reason: 'Pembatalan struk lama' } };
    } else {
      const amount = String(31_000 + (i * 127 % 700_000));
      if (i % 4 === 0) draft = { ...transfer(amount, date), fee: String(i % 234) };
      else if (i % 4 === 1) draft = income(amount, date);
      else draft = { ...expense(amount, date), categoryId: 'travel', fee: String(i % 31),
        ...(i % 17 === 0 && i > 250 ? { account: 'project' } : {}) };
      intent = post(client, id, draft);
    }

    const before = meter.totals;
    const started = performance.now();
    const result = await client.commit(intent);
    const measure = sample(before, meter.totals, started);
    assert.equal(result.proof.head.version, i);
    assert.equal(measure.reads, 2);
    assert.equal(measure.writes, 1);
    assert(measure.readBytes <= LIMIT.routineBytes && measure.writeBytes <= LIMIT.batchBytes);

    if (old) oracle.apply(...old, -1n);
    if (draft) oracle.apply(intent.kind === 'correct' ? 'transaction.' + id : id, draft, 1n);
    oracle.check(result.projection);

    if (result.proof.head.active.segment !== segment) {
      rotations.push(measure);
      segment = result.proof.head.active.segment;
    }
    if (intent.kind === 'correct') corrections.push(measure);
    if (intent.kind === 'cancel') cancellations.push(measure);
    for (const end of sampleAt) if (i <= end && i > end - 40) commits.get(end)!.push(measure);
    if (i % 250 === 0) {
      const current = memory();
      peak = { heapMiB: Math.max(peak.heapMiB, current.heapMiB), rssMiB: Math.max(peak.rssMiB, current.rssMiB) };
    }
    if (sampleAt.includes(i)) {
      // Open samples use a separate virtual quota minute and do not affect daily write scenarios.
      quotaOffset += 30 * 60_000;
      for (let j = 0; j < 30; j++) {
        const readBefore = meter.totals;
        const openStart = performance.now();
        oracle.check(await client.open());
        opens.get(i)!.push(sample(readBefore, meter.totals, openStart));
      }
      globalThis.gc?.();
      storage.push({ history: i, ...client.workbook.storage(), ...memory() });
    }
  }

  const commitElapsed = performance.now() - startedAll;
  const beforeAudit = meter.totals;
  const auditStart = performance.now();
  const archive = await client.exportArchive();
  const fullAudit = sample(beforeAudit, meter.totals, auditStart);
  const recoveryStart = performance.now();
  const restored = restoreLayout4(binding, archive, client.witness(), clock, dense ? new DenseSheetsGrid() : undefined);
  const recoveryMs = performance.now() - recoveryStart;
  oracle.check(await restored.open());
  assert.equal(restored.witness().head.version, 10_000);
  assert.equal(meter.totals.denied, 0);
  console.table([
    ...sampleAt.flatMap(n => [summary('open-' + n, opens.get(n)!), summary('commit-' + n, commits.get(n)!)]),
    summary('rotation', rotations), summary('review-old', reviews), summary('correct-old', corrections), summary('cancel-old', cancellations),
  ]);
  console.table(storage);
  console.log(JSON.stringify({ accepted: 10_000, dense, workload, rotations: rotations.length, commitElapsed, peak, archiveBytes: bytes(archive),
    fullAudit, recoveryMs, total: meter.totals, projection: await client.open() }));
}, 480_000);
