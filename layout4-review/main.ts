import { Layout4, restoreLayout4 } from '../engineering/layout4/client';
import type { Draft } from '../engineering/layout4/finance';
import { LIMIT, MARKER } from '../engineering/layout4/wire';
import './style.css';

const binding = { marker: MARKER, fileId: 'dummy-review-file', datasetId: 'dummy-review-ledger', ownerId: 'dummy-review-owner' } as const;
const clock = () => new Date('2026-12-01T10:00:00.000Z');
const amount = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const element = (id: string) => document.getElementById(id)!;
const button = (id: string) => element(id) as HTMLButtonElement;
const normal = ['post', 'timeout', 'rotate', 'restore'];
let client: Layout4;
let pending = false;

function controls() {
  for (const id of normal) button(id).disabled = pending;
  button('retry').disabled = !pending;
}
function show(snapshot: Awaited<ReturnType<Layout4['open']>>) {
  for (const field of ['operational', 'savings', 'tracked', 'difference'] as const) {
    element(field).textContent = amount.format(BigInt(snapshot[field]));
  }
  const { head } = client.witness();
  element('version').textContent = String(head.version);
  element('segment').textContent = String(head.active.segment + 1);
}

function expense(value: string): Draft {
  return { kind: 'expense', amount: value, fee: '0', account: 'ops', categoryId: 'expense-food',
    date: '2026-11-15', note: 'Belanja uji' };
}

function command(id: string, working: string, action: () => Promise<string>) {
  button(id).addEventListener('click', async () => {
    for (const control of [...normal, 'retry']) button(control).disabled = true;
    element('status').textContent = working;
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    try {
      element('status').textContent = await action();
    } catch {
      element('status').textContent = 'Verifikasi gagal. Saldo terakhir yang terverifikasi masih ditampilkan.';
    } finally {
      pending = Boolean(client.device.read().state?.pending);
      controls();
    }
  });
}

function intent(value: string) {
  return { ...client.stamp('review-' + (client.witness().head.version + 1)), kind: 'post', payload: expense(value) } as const;
}

async function start() {
  client = await Layout4.create(binding, {
    id: 'saldo-awal-review', actorId: 'aktor-sintetis', recordedAt: clock().toISOString(),
    opening: {
      date: '2026-11-01',
      accounts: [
        { id: 'ops', label: 'Operasional', type: 'operational' },
        { id: 'savings', label: 'Tabungan', type: 'savings' },
      ],
      balances: [{ accountId: 'ops', amount: '900000' }, { accountId: 'savings', amount: '80000' }],
    },
  }, undefined, clock);
  show(await client.open());
  element('status').textContent = 'Jurnal sintetis siap.';
  controls();
}

command('post', 'Menyimpan dan membaca balik transaksi…', async () => {
  show((await client.commit(intent('12500'))).projection);
  return 'Belanja terverifikasi setelah baca balik.';
});
command('timeout', 'Menjalankan timeout setelah batch…', async () => {
  try {
    await client.commit(intent('12500'), 'after');
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Timeout mock setelah batch.') throw error;
    return 'Simpan tertunda. Periksa ulang sebelum saldo dikonfirmasi.';
  }
  throw new Error('Simulasi timeout tidak dijalankan.');
});
command('retry', 'Memeriksa batch yang tertunda…', async () => {
  show((await client.retry()).projection);
  return 'Batch yang sama telah diverifikasi tanpa transaksi ganda.';
});
command('rotate', 'Mengisi segmen dan memverifikasi rotasi…', async () => {
  const initial = client.witness().head.active.segment;
  for (let index = 0; index <= LIMIT.operations; index++) {
    const next = await client.commit(intent('1'));
    show(next.projection);
    if (next.proof.head.active.segment > initial) {
      return 'Rotasi terverifikasi. Segmen baru dan saldo telah dikonfirmasi.';
    }
    if (index % 16 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  throw new Error('Rotasi tidak terjadi.');
});
command('restore', 'Mengaudit jurnal dan memulihkan arsip…', async () => {
  const witness = client.witness();
  const restored = restoreLayout4(binding, await client.exportArchive(), witness, clock);
  const snapshot = await restored.open();
  client = restored;
  show(snapshot);
  return 'Arsip terpulihkan. Bukti jurnal dan saldo cocok.';
});

void start().catch(() => {
  element('status').textContent = 'Jurnal sintetis gagal diverifikasi.';
});
