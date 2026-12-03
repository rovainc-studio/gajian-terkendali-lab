import { parseBusinessDate } from '../m3_1-native/business-date';
import { parseIdr } from '../m3_1-native/money';
import { Cells, check, decode, encode, hash } from './wire';

export type Delta = Readonly<{ series: string; on: string; amount: bigint; activity?: true }>;
export type Sum = readonly [digest: string, sum: string, minimum: string, maximum: string];
type Node = readonly [left: Sum | null, right: Sum | null, leaf: string | null];
export type Timeline = Readonly<Partial<Record<string, Sum>>>;
const WIDTH = 2 ** 22;
const DAY = 86_400_000;

function leaf(date: string) {
  check(parseBusinessDate(date).ok, 'Tanggal arus kas tidak sah.');
  return WIDTH + (Date.parse(date + 'T00:00:00.000Z') / DAY + 25_567);
}
const address = (series: string, position: number) => 't/' + series + '/' + position;

export function timelineAddresses(changes: readonly Delta[]) {
  return changes.flatMap(({ series, on }) => {
    const keys = [];
    for (let cursor = leaf(on); cursor >= 1; cursor >>= 1) keys.push(address(series, cursor));
    return keys;
  });
}

const min = (a: bigint, b: bigint) => a < b ? a : b;
const max = (a: bigint, b: bigint) => a > b ? a : b;
function total(raw: string, [left, right, value]: Node): Sum {
  if (value !== null) {
    const amount = BigInt(value);
    return [hash(raw), value, String(min(0n, amount)), String(max(0n, amount))];
  }
  const prefix = BigInt(left?.[1] ?? '0');
  return [hash(raw), String(prefix + BigInt(right?.[1] ?? '0')),
    String(min(BigInt(left?.[2] ?? '0'), prefix + BigInt(right?.[2] ?? '0'))),
    String(max(BigInt(left?.[3] ?? '0'), prefix + BigInt(right?.[3] ?? '0')))];
}

function add(cells: Cells, current: Sum | null, series: string, position: number, target: number, level: number, amount: bigint): Sum {
  const key = address(series, position);
  const raw = cells.read(key);
  let node: Node = [null, null, null];
  if (current) {
    check(raw !== null && hash(raw) === current[0], 'Bukti saldo historis berbeda dari checkpoint.');
    node = decode<Node>(raw);
  } else check(raw === null, 'Sel saldo yang seharusnya kosong berubah.');
  let [left, right, value] = node;
  if (level === 0) value = String(BigInt(value ?? '0') + amount);
  else if ((target >> (level - 1)) & 1) right = add(cells, right, series, position * 2 + 1, target, level - 1, amount);
  else left = add(cells, left, series, position * 2, target, level - 1, amount);

  const next: Node = [left, right, value];
  const encoded = encode(next);
  cells.write(key, encoded);
  return total(encoded, next);
}

export function updateTimeline(cells: Cells, before: Timeline, changes: readonly Delta[]): Timeline {
  const roots = { ...before };
  const touched = new Set<string>();
  for (const { series, on, amount, activity } of changes) {
    if (amount === 0n && !activity) continue;
    roots[series] = add(cells, roots[series] ?? null, series, 1, leaf(on), 22, amount);
    touched.add(series);
  }
  // Evaluate the final mutation, including both sides of a transfer and removal + replacement.
  for (const series of touched) {
    const root = roots[series]!;
    check(parseIdr(root[2]).ok && parseIdr(root[3]).ok, 'Saldo akhir historis melampaui batas IDR.');
  }
  return roots;
}

export const balance = (roots: Timeline, series: string) => BigInt(roots[series]?.[1] ?? '0');

/** Prior close and activity on this day, authenticated by the checkpoint root. */
export function verifiedAccountDay(cells: Cells, roots: Timeline, series: string, date: string) {
  const target = leaf(date);
  let node = roots[series] ?? null;
  let position = 1;
  let result = 0n;
  for (let level = 22; node && level > 0; level--) {
    const raw = cells.read(address(series, position));
    check(raw !== null && hash(raw) === node[0], 'Bukti saldo historis berbeda dari checkpoint.');
    const [left, right] = decode<Node>(raw);
    const turnRight = Boolean(target >> (level - 1) & 1);
    if (turnRight) result += BigInt(left?.[1] ?? '0');
    node = turnRight ? right : left;
    position = position * 2 + Number(turnRight);
  }
  return { priorBalance: result, hasActivity: node !== null };
}
