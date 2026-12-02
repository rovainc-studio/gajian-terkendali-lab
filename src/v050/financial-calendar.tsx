import { useMemo, useState } from 'react';
import { shiftPayday, cycleAt } from '../../engineering/m3_1-native/payday-plan';
import { Button, Icon } from '../m2/ui';
import { money } from '../native-preview/presentation';
import { calendarFacts, currentSavingsGoal } from './calendar';
import type { CalendarRow } from './calendar';
import type { Workspace } from './notebook';
import { cycleText, dateText, Panel, PanelHead, Progress, ScreenHead } from './views';

const labels: Record<CalendarRow['status'], string> = {
  payday: 'Terjadwal', recorded: 'Tercatat', late: 'Tunggakan', due: 'Jatuh tempo hari ini', planned: 'Terjadwal',
  partial: 'Sebagian terpenuhi', unknown: 'Sisa belum pasti', covered: 'Terpenuhi',
};
const monthFormat = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const weekdays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export function FinancialCalendar({ state }: { state: Workspace }) {
  const [month, setMonth] = useState(state.native.today.slice(0, 7));
  const [day, setDay] = useState('');
  const goal = useMemo(() => currentSavingsGoal(state), [state]);
  const rows = useMemo(() => calendarFacts(state, month), [state, month]);
  const first = month + '-01';
  const min = state.native.baseline.date.slice(0, 7);
  const nextPayday = cycleAt(state.native.today, state.payday).end;
  const max = state.debts.filter(debt => !debt.hidden && !debt.removed).reduce((end, debt) => {
    const last = shiftPayday(debt.firstDue, debt.installments - 1, Number(debt.firstDue.slice(-2)));
    return last > end ? last : end;
  }, nextPayday).slice(0, 7);
  const monthStart = new Date(first + 'T00:00:00Z');
  const offset = (monthStart.getUTCDay() + 6) % 7;
  const count = Number(shiftPayday(first, 0, 31).slice(-2));
  const groups = new Map<string, CalendarRow[]>();
  for (const row of rows) {
    const entries = groups.get(row.date) ?? [];
    entries.push(row);
    groups.set(row.date, entries);
  }
  const selected = day ? groups.get(day) ?? [] : rows;
  const switchMonth = (offset: number) => {
    setMonth(shiftPayday(first, offset, 1).slice(0, 7)); setDay('');
  };

  return <>
    <ScreenHead title="Kalender finansial" subtitle="Lihat tanggal gajian dan jadwal cicilan dari data contoh."
      actions={<a className="button secondary" href="#rencana">Kembali ke Rencana</a>} />
    <div className="v-core-grid">
      <div className="v-stack">
        <Panel className="v-calendar">
          <PanelHead title={monthFormat.format(monthStart)} action={<div className="v-actions">
            <Button aria-label="Bulan sebelumnya" disabled={month <= min} onClick={() => switchMonth(-1)}>‹</Button>
            <Button aria-label="Bulan berikutnya" disabled={month >= max} onClick={() => switchMonth(1)}>›</Button>
          </div>} />
          <div className="v-calendar-grid">
            {weekdays.map(name => <span className="v-calendar-weekday" key={name}>{name}</span>)}
            {Array.from({ length: offset }, (_, index) => <span aria-hidden="true" key={'offset-' + index} />)}
            {Array.from({ length: count }, (_, index) => {
              const date = month + '-' + String(index + 1).padStart(2, '0');
              const appointments = groups.get(date);
              const isToday = date === state.native.today;
              return appointments ? <button type="button" key={date} aria-pressed={day === date} aria-current={isToday ? 'date' : undefined}
                aria-label={dateText(date, true) + ', ' + appointments.length + ' agenda'} onClick={() => setDay(day === date ? '' : date)}>
                {index + 1}<small>{appointments.length}</small>
              </button> : <span key={date} aria-current={isToday ? 'date' : undefined}>{index + 1}</span>;
            })}
          </div>
          <p className="v-note">Angka kecil menunjukkan jumlah agenda. Pilih tanggal untuk melihat rinciannya.</p>
        </Panel>
        <Panel>
          <PanelHead title={day ? dateText(day, true) : 'Agenda bulan ini'} action={day && <Button variant="quiet" onClick={() => setDay('')}>Lihat sebulan</Button>} />
          {selected.length ? <ul className="v-core-list">{selected.map(row => <li key={row.id}>
            <div><small>{dateText(row.date, true)}</small><strong>{row.title}</strong></div>
            <div className="v-core-amount"><strong>{row.amount !== null ? money(row.amount) : row.status === 'unknown' ? 'Belum pasti' : '—'}</strong>
              <small className={row.overdue ? 'v-shortfall' : ''}>{labels[row.status]}{row.overdue && row.status !== 'late' && ' · Lewat tempo'}</small></div>
          </li>)}</ul> : <p className="v-empty">Belum ada agenda terlihat pada bulan ini.</p>}
          <p className="v-note">Nominal cicilan menunjukkan sisa jadwal. Gajian terjadwal tidak membawa nominal estimasi.</p>
        </Panel>
      </div>
      <div className="v-stack">
        <Panel className="v-goal">
          <PanelHead title="Target tabungan siklus" />
          <p className="v-note">{cycleText(goal.cycle)} · Siklus berjalan</p>
          <div className="v-core-highlight"><Icon name="wallet-broken" />
            <div><small>Setoran neto tercatat</small>
              <strong>{goal.net === null ? 'Belum terkonfirmasi' : money(String(goal.net))}</strong></div>
          </div>
          {goal.target !== null && goal.target > 0n && goal.net !== null &&
            <Progress actual={String(goal.net)} target={String(goal.target)} title="Realisasi target tabungan siklus" />}
          <dl className="v-facts">
            <div><dt>Target dari anggaran</dt><dd>{goal.target === null ? 'Belum disusun' : money(String(goal.target))}</dd></div>
            <div><dt>Sisa target</dt><dd>{goal.remaining === null ? '—' : money(String(goal.remaining))}</dd></div>
          </dl>
          {goal.stale && <p className="v-note v-budget-note">Basis anggaran berubah. Tinjau ulang di Rencana untuk mengonfirmasi sisa target.</p>}
          <p className="v-note">Setoran dikurangi penarikan dari rekening tabungan. Saldo rekening dan cadangan dalam simulasi ditampilkan di tempatnya masing-masing.</p>
        </Panel>
        <Panel className="v-core-links">
          <PanelHead title="Lihat rincian" />
          <a className="button secondary" href="#utang">Utang &amp; cicilan</a>
          <a className="button quiet" href="#rencana">Anggaran dan simulasi</a>
        </Panel>
      </div>
    </div>
  </>;
}
