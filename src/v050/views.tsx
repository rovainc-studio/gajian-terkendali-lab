import type { ReactNode } from 'react';
import { Button, Icon } from '../m2/ui';
import { addCalendarDays } from '../../engineering/m3_1-native/business-date';
import { debtPosition } from '../../engineering/m3_1-native/debt-plan';
import type { Cycle } from '../../engineering/m3_1-native/payday-plan';
import type { PreviewController } from '../native-preview/controller';
import { money } from '../native-preview/presentation';
import { effective, planningFacts } from './notebook';
import type { Workspace } from './notebook';

const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const long = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export function dateText(date: string, full = false) { return (full ? long : short).format(new Date(date + 'T00:00:00Z')); }
export function cycleText(cycle: Cycle) {
  const day = addCalendarDays(cycle.end, -1);
  return dateText(cycle.start) + ' – ' + dateText(day.ok ? day.value : cycle.end);
}
export const endOf = (cycle: Cycle) => {
  const day = addCalendarDays(cycle.end, -1);
  return day.ok ? day.value : cycle.end;
};

export function ScreenHead({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return <header className="v-head page-head">
    <div><h1 tabIndex={-1}>{title}</h1><p>{subtitle}</p></div>
    {actions && <div className="v-head-actions">{actions}</div>}
  </header>;
}
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'v-panel ' + className}>{children}</section>;
}
export function PanelHead({ title, action }: { title: string; action?: ReactNode }) {
  return <header className="v-panel-head"><h2>{title}</h2>{action}</header>;
}
export function Progress({ actual, target, title }: { actual: string; target: string; title: string }) {
  const limit = BigInt(target);
  const fraction = limit > 0n ? BigInt(actual) * 100n / limit : 0n;
  return <progress value={Number(fraction < 0n ? 0n : fraction > 100n ? 100n : fraction)} max={100} aria-label={title} />;
}

export function activity(state: Workspace, controller: PreviewController) {
  const account = (id: string) => state.native.accounts.find(item => item.id === id)?.label ?? 'Rekening';
  const ordinary = controller.transactions.map(({ event, details, changedBy, replacementOf }) => ({
    id: event.id, date: event.date, kind: event.kind, active: event.status === 'posted',
    title: details.note || details.category.name, category: details.category.name, categoryId: details.category.id,
    accounts: event.kind === 'transfer' ? [event.account, event.destination] : [event.account],
    account: account(event.account) + (event.kind === 'transfer' ? ' → ' + account(event.destination) : ''),
    amount: event.kind === 'transfer' ? event.sent : event.amount,
    status: changedBy?.references.resultingRecordId ? 'Diganti' : changedBy ? 'Dibatalkan' : replacementOf ? 'Pengganti' : '',
    reason: changedBy?.reason ?? replacementOf?.reason, reference: changedBy?.references.resultingRecordId ?? replacementOf?.references.originalRecordId,
    fee: event.kind === 'income' ? '' : event.fee ?? '',
  }));
  const financing = effective(state.native).filter(event => event.status === 'posted' || event.status === 'imported').flatMap(event => {
    if (event.kind === 'observed_repayment' || event.kind === 'disbursement') {
      const debt = state.debts.find(debt => debt.id === event.debtId);
      return [{ id: event.id, date: event.date, kind: event.kind === 'disbursement' ? 'disbursement' : 'payment',
        active: true, title: debt?.name ?? 'Pembayaran utang', category: event.kind === 'disbursement' ? 'Pencairan utang' : 'Cicilan',
        account: account(event.account), accounts: [event.account], categoryId: event.kind, amount: event.kind === 'disbursement' ? event.observedNet : event.observedDebit,
        status: event.kind === 'observed_repayment' && !event.allocation ? 'Pembagian belum diketahui' : '', fee: '', reason: undefined, reference: undefined }];
    }
    return [];
  });
  return [...ordinary, ...financing].sort((a, b) => b.date.localeCompare(a.date));
}

export function Feed({ rows, actions }: { rows: ReturnType<typeof activity>; actions?: (id: string, action: 'correct' | 'cancel') => void }) {
  if (!rows.length) return <p className="v-empty">Tidak ada transaksi yang cocok.</p>;
  return <ul className="v-feed">{rows.map(row => {
    const positive = row.kind === 'income' || row.kind === 'disbursement';
    const transfer = row.kind === 'transfer';
    const editable = row.kind === 'income' || row.kind === 'expense' || transfer;
    return <li key={row.id} className={row.active ? '' : 'v-muted-row'}>
      <div className={'v-feed-icon ' + (positive ? 'income' : transfer ? 'transfer' : 'expense')}>
        <Icon name={positive ? 'arrow-down-bold-duotone' : transfer ? 'transfer-horizontal-bold-duotone' : 'arrow-up-bold-duotone'} />
      </div>
      <div className="v-feed-text">
        <strong>{row.title}</strong><small>{row.category} · {row.account}</small>
        {row.status && <span className="v-chip">{row.status}</span>}
        {row.reason && <details className="v-audit"><summary>Jejak perubahan</summary>
          <p>{row.reason}{row.reference && ' · ' + row.reference}</p></details>}
        {actions && row.active && editable && <div className="v-feed-actions">
          <button type="button" onClick={() => actions(row.id, 'correct')}>Koreksi</button>
          <button type="button" onClick={() => actions(row.id, 'cancel')}>Batalkan</button>
        </div>}
      </div>
      <div className={'v-feed-amount' + (positive ? ' v-positive' : '')}>
        <strong>{positive ? '+' : transfer ? '' : '−'}{money(row.amount)}</strong>
        <small>{dateText(row.date)}{BigInt(row.fee || '0') > 0n && ' · biaya ' + money(row.fee)}</small>
      </div>
    </li>;
  })}</ul>;
}

export function Overview({ state, controller, onEntry, select, blocked }: {
  state: Workspace; controller: PreviewController; onEntry: () => void; select: (screen: string) => void; blocked?: boolean;
}) {
  const { cycle, actual, plan } = planningFacts(state);
  const ledger = controller.projection;
  const balance = ledger.ok && ledger.value.cashStatus === 'confirmed' ? ledger.value.balances : null;
  const debts = state.debts.map(debt => debtPosition(debt, effective(state.native), state.prior, state.links, state.native.today));
  const upcoming = debts.filter(item => !item.debt.hidden && !item.debt.removed && item.remaining !== '0' && item.next)
    .sort((a, b) => a.next!.due.localeCompare(b.next!.due))[0];
  const periodDays = Math.round((Date.parse(cycle.end) - Date.parse(cycle.start)) / 86_400_000);
  const passedDays = Math.round((Date.parse(state.native.today) - Date.parse(cycle.start)) / 86_400_000) + 1;

  return <>
    <ScreenHead title="Ringkasan" subtitle={dateText(state.native.today, true)} actions={
      <Button variant="primary" onClick={onEntry} disabled={blocked}><Icon name="add-circle-bold-duotone" />Catat transaksi</Button>} />
    <div className="v-overview-top">
      <section className="v-hero" aria-label="Saldo kas">
        <div className="v-hero-heading"><Icon name="wallet-broken" /><span>Total kas tercatat</span></div>
        <strong className="v-hero-number" data-testid="v050-cash">{balance ? money(balance.tracked) : 'Belum terkonfirmasi'}</strong>
        <div className="v-hero-breakdown">
          <div><span>Operasional</span><strong>{balance ? money(balance.operational) : '—'}</strong></div>
          <div><span>Tabungan</span><strong>{balance ? money(balance.savings) : '—'}</strong></div>
        </div>
      </section>
      <Panel className="v-cycle">
        <div className="v-cycle-top">
          <span className="v-square"><Icon name="calendar-broken" /></span>
          <div><h2>Siklus gajian</h2><p>{cycleText(cycle)}</p></div>
        </div>
        <div className="v-cycle-progress"><progress max={periodDays} value={passedDays} aria-label="Hari berjalan pada siklus" />
          <small>Hari {passedDays} dari {periodDays} · gajian berikutnya {dateText(cycle.end)}</small></div>
        <Button onClick={() => select('rencana')} variant="quiet">Lihat rencana <span aria-hidden="true">→</span></Button>
      </Panel>
    </div>
    <section className="v-flow-strip" aria-label="Arus kas siklus berjalan">
      <div><span className="v-flow-icon income"><Icon name="arrow-down-bold-duotone" /></span><div><small>Pemasukan</small>
        <strong>{actual ? money(actual.income) : '—'}</strong></div></div>
      <div><span className="v-flow-icon expense"><Icon name="arrow-up-bold-duotone" /></span><div><small>Pengeluaran</small>
        <strong>{actual ? money(actual.expense) : '—'}</strong></div></div>
      <div><span className="v-flow-icon transfer"><Icon name="transfer-horizontal-bold-duotone" /></span><div><small>Tabungan neto</small>
        <strong>{actual ? money(actual.savings, true) : '—'}</strong></div></div>
    </section>
    <div className="v-grid v-overview-bottom">
      <Panel><PanelHead title="Transaksi terbaru" action={<Button variant="quiet" onClick={() => select('riwayat')}>Lihat semua</Button>} />
        <Feed rows={activity(state, controller).filter(item => item.active).slice(0, 5)} /></Panel>
      <div className="v-stack">
        <Panel className="v-mini"><PanelHead title="Rencana siklus" />
          <strong>{plan ? money(plan.basis.total ?? '0') : 'Belum disusun'}</strong>
          <p>{plan ? 'Basis tersimpan · ' + plan.preset : 'Alokasikan pemasukan ke kebutuhan, keinginan dan tabungan.'}</p>
          <Button variant="quiet" onClick={() => select('rencana')}>Buka anggaran <span aria-hidden="true">→</span></Button></Panel>
        <Panel className="v-mini"><PanelHead title="Cicilan terdekat" />
          <strong>{upcoming ? upcoming.debt.name : 'Belum ada jadwal'}</strong>
          <p>{upcoming && upcoming.next ? dateText(upcoming.next.due, true) +
            (upcoming.debt.monthly ? ' · ' + money(upcoming.debt.monthly) : ' · Nominal belum diketahui') : 'Lihat Utang untuk rincian.'}</p>
          <Button variant="quiet" onClick={() => select('utang')}>Lihat jadwal <span aria-hidden="true">→</span></Button></Panel>
      </div>
    </div>
  </>;
}
