import { Cells, LIMIT, check, decode, digest, encode, hash, validDigest, validId } from './wire';

export type Identity = Readonly<{
  id: string; kind: 'operation' | 'transaction'; version: number; entry: string;
  originalId?: string; inactiveBy?: string;
}>;
const WIDTH = 4096;
const leaf = (id: string) => WIDTH + Number.parseInt(hash(id).slice(0, 3), 16);
const bucket = (slot: number) => 'ib/' + slot;
const node = (slot: number) => 'ih/' + slot;
const branch = (left: string, right: string) => digest(['ids', left, right]);
const empty = [digest([])];
for (let width = WIDTH; width > 1; width >>= 1) empty.push(branch(empty.at(-1)!, empty.at(-1)!));
export const EMPTY_INDEX = empty.at(-1)!;

export function identityAddresses(ids: readonly string[]) {
  return ids.flatMap(id => {
    const slot = leaf(id);
    const addresses = [bucket(slot)];
    for (let cursor = slot; cursor > 1; cursor >>= 1) addresses.push(node(cursor ^ 1));
    return addresses;
  });
}

export function bucketAt(cells: Cells, root: string, id: string) {
  const slot = leaf(id);
  const raw = cells.read(bucket(slot));
  const rows = raw === null ? [] : decode<Identity[]>(raw);
  check(Array.isArray(rows) && rows.length <= LIMIT.bucketEntries && rows.every((row, i) => row &&
    validId(row.id) && leaf(row.id) === slot && (i === 0 || rows[i - 1].id < row.id)), 'Bucket identitas tidak sah.');
  let value = digest(rows);
  const siblings: string[] = [];
  for (let cursor = slot, level = 0; cursor > 1; cursor >>= 1, level++) {
    const neighbor = cells.read(node(cursor ^ 1)) ?? empty[level];
    check(validDigest(neighbor), 'Hash tetangga indeks tidak sah.');
    siblings.push(neighbor);
    value = cursor & 1 ? branch(neighbor, value) : branch(value, neighbor);
  }
  check(value === root, 'Bukti keanggotaan atau ketiadaan ID berbeda dari checkpoint.');
  return { rows, siblings };
}

export function identityAt(cells: Cells, root: string, id: string) {
  return bucketAt(cells, root, id).rows.find(row => row.id === id);
}

export function putIdentity(cells: Cells, root: string, row: Identity) {
  let slot = leaf(row.id);
  const { rows, siblings } = bucketAt(cells, root, row.id);
  const next = [...rows.filter(item => item.id !== row.id), row].sort((a, b) => a.id < b.id ? -1 : 1);
  check(next.length <= LIMIT.bucketEntries, 'Bucket identitas penuh. Simpan dihentikan.');
  cells.write(bucket(slot), encode(next));
  let value = digest(next);
  cells.write(node(slot), value);
  for (const neighbor of siblings) {
    value = slot & 1 ? branch(neighbor, value) : branch(value, neighbor);
    slot >>= 1;
    if (slot > 1) cells.write(node(slot), value);
  }
  return value;
}
