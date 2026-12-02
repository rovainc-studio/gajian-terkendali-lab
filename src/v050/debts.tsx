import { useState } from 'react';
import type { ReactNode } from 'react';
import { basisFor } from '../../engineering/m3_1-native/payday-plan';
import { installmentRatio } from '../../engineering/m3_1-native/debt-plan';
import { readAccountRegistry } from '../../engineering/m3_1-native/account-registry';
import type { Debt } from '../../engineering/m3_1-native/debt-plan';
import type { RepaymentSplit } from '../../engineering/m3_1-native/adjustment-engine';
import { Button, Dialog, Feedback, Icon, Select } from '../m2/ui';
import { CurrencyInput } from '../native-preview/CurrencyInput';
import { money } from '../native-preview/presentation';
import { debtPositions } from './daily-planning';
import { exampleDisbursement, planningFacts } from './notebook';
import type { Action, Workspace } from './notebook';
import type { Write } from './planning';
import { historicalDay, paymentOptions as options, profiles } from './connected/presets';
import { dateText, Panel, PanelHead, ScreenHead } from './views';

type Editor = 'register' | 'pay' | 'split' | 'disburse' | 'history' | 'link';
const dueLabel = { covered: 'Terpenuhi', partial: 'Sebagian', late: 'Lewat jatuh tempo', planned: 'Terjadwal', unknown: 'Belum terkonfirmasi' };
const metadata = { principal: 'Pokok', interest: 'Bunga', admin: 'Administrasi', penalty: 'Denda' } as const;

export function Debts({ state, write, busy, fault, preview }: { state: Workspace; write: Write; busy: boolean; fault: string; preview?: ReactNode }) {
  const [selected, setSelected] = useState('laptop');
  const [showHidden, setShowHidden] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  const [profile, setProfile] = useState(0);
  const [account, setAccount] = useState('rekening-awal');
  const [payment, setPayment] = useState(0);
  const [paymentDate, setPaymentDate] = useState(state.native.today);
  const [pending, setPending] = useState('');
  const [unknown, setUnknown] = useState(false);
  const [due, setDue] = useState('');
  const [details, setDetails] = useState('');
  const { actual, events } = planningFacts(state);
  const all = debtPositions(state, events);
  const visible = all.filter(item => showHidden || !item.debt.hidden);
  const item = visible.find(row => row.debt.id === selected) ?? visible[0];
  const basis = basisFor(actual, state.estimate, false);
  const ratio = installmentRatio(all, basis.salary);
  const percent = ratio.tenths?.padStart(2, '0');
  const chosenProfile = profiles[profile];
  const option = options[payment];
  const registry = readAccountRegistry(state.native.accounts, state.native.today);
  const accounts = registry.ok ? registry.value.accounts.filter(row => row.status === 'active').map(row => row.account) : [];
  const close = () => setEditor(undefined);
  const dateOptions = [...new Set([state.native.today, '2026-01-01', '2025-12-31'])]
    .filter(date => date >= state.native.baseline.date && (!item || date >= item.debt.openedOn));
  const loan = item ? exampleDisbursement(item.debt) : null;
  const pendingDebit = item?.effective.find(row => row.id === pending)?.debit;

  async function save(action: Action) { if (await write(action)) close(); }
  function submit() {
    const date = state.native.today;
    if (editor === 'register') {
      const debt: Debt = { ...chosenProfile, id: 'utang-' + crypto.randomUUID(), hidden: false, openedOn: date };
      void write({ kind: 'register', debt }).then(ok => { if (ok) { setSelected(debt.id); close(); } });
    } else if (item && loan && editor === 'disburse') {
      void save({ kind: 'disburse', debtId: item.debt.id, account, date, ...loan });
    } else if (item && editor === 'split') {
      void save({ kind: 'allocate', debtId: item.debt.id, paymentId: pending, split: option.split, reason: 'Rincian tagihan sintetis telah dikonfirmasi' });
    } else if (item && editor === 'link') {
      void save({ kind: 'link', debtId: item.debt.id, paymentId: pending, due: due || null });
    } else if (item && editor === 'history') {
      void save({ kind: 'history', payment: { id: 'bukti-' + crypto.randomUUID(), debtId: item.debt.id,
        date: historicalDay, debit: option.debit, split: unknown ? null : option.split } });
    } else if (item && editor === 'pay') {
      void save({ kind: 'pay', debtId: item.debt.id, account, date: paymentDate, debit: option.debit, due: due || null, split: unknown ? null : option.split });
    }
  }

  return <>
    <ScreenHead title="Utang & cicilan" subtitle="Lihat sisa pokok, jadwal, dan pembayaran." actions={
      <div className="v-actions">{preview}
        <Button variant="primary" disabled={busy} onClick={() => { setProfile(0); setEditor('register'); }}><Icon name="add-circle-bold-duotone" />Daftarkan utang</Button>
      </div>} />
    <Panel className="v-debt-summary">
      <div><small>Cicilan bulanan diketahui</small><strong>{money(ratio.monthly)}</strong></div>
      <div><small>{basis.origin === 'estimate' ? 'Rasio dari estimasi gaji' : 'Rasio dari gaji tercatat'}</small><strong>{percent ? percent.slice(0, -1) + ',' + percent.slice(-1) + '%' : '—'}</strong>
        {ratio.partial && <span className="v-chip">Cakupan sebagian</span>}</div>
      <p>{ratio.warning ? basis.origin === 'estimate' ? 'Rasio cicilan melebihi 30% dari estimasi gaji.' : 'Rasio cicilan melebihi 30% dari gaji tercatat.' :
        'Perhitungan mencakup utang aktif yang disembunyikan.'}</p>
    </Panel>
    <div className="v-grid v-debt-grid">
      <Panel>
        <PanelHead title="Daftar utang" action={<Button variant="quiet" aria-pressed={showHidden}
          onClick={() => setShowHidden(value => !value)}>{showHidden ? 'Utang terlihat saja' : 'Tampilkan tersembunyi'}</Button>} />
        {visible.length === 0 && <p className="v-empty">Belum ada utang di daftar ini.</p>}
        <ul className="v-debt-list">{visible.map(row => <li key={row.debt.id}>
          <button type="button" aria-pressed={row.debt.id === item?.debt.id} onClick={() => { setSelected(row.debt.id); setDetails(''); }}>
            <span className="v-square"><Icon name="bill-list-broken" /></span>
            <span><strong>{row.debt.name}</strong><small>{row.debt.hidden ? 'Disembunyikan · ' : ''}{row.settled ? 'Pokok dan jadwal selesai' :
              row.remaining === '0' ? 'Pokok Rp0 · jadwal terbuka' : 'Sisa pokok'}</small></span>
            <strong>{row.remaining === null ? '—' : money(row.remaining)}</strong>
          </button>
        </li>)}</ul>
      </Panel>
      {item && <div className="v-stack">
        <Panel>
          <PanelHead title={item.debt.name} action={<Button variant="primary" disabled={busy || !accounts.length} onClick={() => {
            setAccount(accounts[0].id); setPayment(item.debt.id === 'laptop' ? 1 : 0); setUnknown(false); setDue(item.next?.due ?? ''); setPaymentDate(state.native.today);
            setEditor('pay');
          }}>Catat pembayaran</Button>} />
          <dl className="v-facts">
            <div><dt>Pokok awal</dt><dd>{money(item.debt.principal)}</dd></div>
            <div><dt>Pokok terbayar diketahui</dt><dd>{money(item.paid)}</dd></div>
            <div><dt>Sisa pokok</dt><dd>{item.remaining === null ? 'Belum terkonfirmasi' : money(item.remaining)}</dd></div>
            <div><dt>Jadwal tercatat</dt><dd>{item.next ? item.next.remaining === null ? 'Sisa belum pasti' : 'Masih terbuka' : 'Terpenuhi'}</dd></div>
          </dl>
          {(item.excess || item.historicalExcess) && <Feedback tone="validation">Bukti historis melebihi pokok. Tinjau histori.</Feedback>}
          {item.remaining === '0' && item.next && <Feedback tone="pending">Pokok sudah Rp0. Jadwal masih terbuka untuk bunga atau pembayaran yang perlu ditinjau.</Feedback>}
          {!item.next && !item.settled && <Feedback tone="pending">Jadwal tercatat terpenuhi, tetapi sisa pokok belum selesai atau belum pasti.</Feedback>}
          {item.pending && <Feedback tone="pending">Alokasikan debit yang belum terbagi untuk mengonfirmasi sisa pokok.</Feedback>}
          {fault && !editor && <Feedback tone="error">{fault}</Feedback>}
          <div className="v-actions">
            <Button variant="quiet" disabled={busy} onClick={() => void write({ kind: 'visibility', debtId: item.debt.id })}>
              {item.debt.hidden ? 'Tampilkan utang' : 'Sembunyikan utang'}
            </Button>
            {!events.some(row => row.kind === 'disbursement' && row.debtId === item.debt.id) &&
              <Button variant="quiet" disabled={busy || !accounts.length} onClick={() => { setAccount(accounts[0].id); setEditor('disburse'); }}>Catat pencairan</Button>}
            <Button variant="quiet" disabled={busy} onClick={() => setDetails(value => value ? '' : item.debt.id)}>Opsi penghapusan</Button>
          </div>
          {details === item.debt.id && <div className="v-inline">
            <span>Utang dengan pembayaran, pencairan, atau bukti historis tetap tersimpan.</span>
            <Button disabled={busy} onClick={() => void write({ kind: 'remove', debtId: item.debt.id }).then(ok => { if (ok) setDetails(''); })}>Hapus utang</Button>
          </div>}
        </Panel>
        <Panel><PanelHead title="Jadwal cicilan" />
          <p className="v-note">Pokok dan bunga terkonfirmasi mengurangi sisa jadwal. Administrasi dan denda tetap tercatat sebagai biaya.</p>
          {item.unlinked && <p className="v-note">Tinjau pembayaran tanpa tautan untuk memastikan sisa jadwal.</p>}
          <ul className="v-simple-list">{item.scheduled.map(slot => <li key={slot.due}>
            <span><strong>{dateText(slot.due, true)}</strong><small>{item.debt.monthly === null ? 'Nominal belum diketahui' : slot.status === 'unknown' && slot.pending ?
                'Menunggu pembagian' : dueLabel[slot.status]}
                {slot.pending && slot.status === 'partial' && ' · Menunggu pembagian'}</small></span>
            <span className="v-slot-value"><strong>{slot.remaining === null ? 'Belum pasti' : money(slot.remaining)}</strong>
              <small>{item.debt.monthly === null ? 'Nominal jadwal belum diketahui' : 'Sisa dari ' + money(item.debt.monthly)}</small>
              {slot.fulfilled !== '0' && <small>{money(slot.fulfilled)} terkonfirmasi</small>}</span>
          </li>)}</ul>
        </Panel>
        <Panel><PanelHead title="Bukti pembayaran" action={item.debt.openedOn <= historicalDay &&
          historicalDay < state.native.baseline.date && <Button variant="quiet" disabled={busy} onClick={() => {
            setPayment(2); setUnknown(false); setEditor('history');
          }}>Tambah bukti lama</Button>} />
          {item.effective.length + item.prior.length === 0 && <p className="v-empty">Belum ada pembayaran.</p>}
          <ul className="v-simple-list">{[...item.effective, ...item.prior].sort((a, b) => b.date.localeCompare(a.date)).map(row =>
            <li key={row.id}><span><strong>{dateText(row.date, true)} · {money(row.debit)}</strong>
              <small>{row.date < state.native.baseline.date ? 'Bukti sebelum saldo awal · tanpa dampak kas' : row.split ? 'Pembagian terkonfirmasi' : 'Pembagian belum diketahui'}</small>
              <small>{row.due ? 'Tertaut ke ' + dateText(row.due, true) : 'Tanpa tautan jadwal'}</small>
              {row.split && <small>{Object.entries(metadata).map(([key, label]) =>
                label + ' ' + money(row.split![key as keyof RepaymentSplit])).join(' · ')}</small>}</span>
              <div className="v-actions">
              <Button variant="quiet" disabled={busy} onClick={() => { setPending(row.id); setDue(row.due ?? ''); setEditor('link'); }}>Atur tautan jadwal</Button>
              {row.date >= state.native.baseline.date && <Button variant="quiet" disabled={busy} onClick={() => {
                setPending(row.id); setPayment(options.findIndex(choice => choice.debit === row.debit)); setEditor('split');
              }}>{row.split ? 'Koreksi pembagian' : 'Tinjau pembagian'}</Button>}</div>
              {state.native.audit.some(audit => audit.payload.kind === 'confirm_allocation' && audit.references.originalRecordId === row.id) &&
                <details className="v-audit"><summary>Jejak pembagian</summary><ul>
                  {state.native.audit.filter(audit => audit.payload.kind === 'confirm_allocation' &&
                    audit.references.originalRecordId === row.id).map(audit => <li key={audit.operationId}>{audit.reason}</li>)}
                </ul></details>}</li>)}</ul>
        </Panel>
      </div>}
    </div>
    {editor && <Dialog drawer title={{ register: 'Daftarkan utang', pay: 'Catat pembayaran', split: 'Tinjau pembagian', disburse: 'Catat pencairan', history: 'Bukti sebelum saldo awal', link: 'Tautkan ke jadwal' }[editor]}
      onClose={close} busy={busy}>
      <form className="entry-form" onSubmit={event => { event.preventDefault(); submit(); }}>
        {editor === 'register' && <>
          <Select label="Profil utang contoh" value={profile} onChange={event => setProfile(Number(event.target.value))}>
            {profiles.map((row, index) => <option key={row.name} value={index}>{row.name}</option>)}
          </Select>
          <CurrencyInput label="Pokok awal (Rp)" readOnly value={chosenProfile.principal} onValueChange={() => undefined} />
          <p className="v-note">{chosenProfile.installments} kali · mulai {dateText(chosenProfile.firstDue, true)} · {
            chosenProfile.monthly === null ? 'nominal cicilan belum diketahui' : money(chosenProfile.monthly) + ' per bulan'}. Registrasi tidak mengubah kas.</p>
        </>}
        {(editor === 'pay' || editor === 'disburse') && <Select label="Rekening" value={account} onChange={event => setAccount(event.target.value)}>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
        </Select>}
        {editor === 'disburse' && loan && <dl className="v-facts">
          <div><dt>Pencairan bruto</dt><dd>{money(loan.gross)}</dd></div>
          <div><dt>Biaya dipotong</dt><dd>{money(loan.fee)}</dd></div>
          <div><dt>Kas bersih masuk</dt><dd>{money(loan.net)}</dd></div>
        </dl>}
        {(editor === 'pay' || editor === 'history') && <>
          <Select label="Nominal debit contoh" value={payment} onChange={event => setPayment(Number(event.target.value))}>
            {options.slice(0, 3).map((choice, index) => <option value={index} key={choice.debit}>{money(choice.debit)}</option>)}
          </Select>
          {editor === 'history' ? <p className="v-note">{dateText(historicalDay, true)} · bukti contoh sebelum saldo awal. Kas tidak berubah.</p> :
            <Select label="Tanggal efektif" value={paymentDate} onChange={event => setPaymentDate(event.target.value)}>
              {dateOptions.map(date => <option value={date} key={date}>{dateText(date, true)}</option>)}
            </Select>}
          {editor === 'pay' && <Select label="Jadwal terkait" value={due} onChange={event => setDue(event.target.value)}>
            <option value="">Tanpa jadwal</option>{item?.scheduled.map(slot => <option value={slot.due} key={slot.due}>{dateText(slot.due, true)}</option>)}
          </Select>}
          <label className="v-check"><input type="checkbox" checked={unknown} onChange={event => setUnknown(event.target.checked)} /> Pembagian belum diketahui</label>
        </>}
        {editor === 'link' && <>
          <Select label="Jadwal terkait" value={due} onChange={event => setDue(event.target.value)}>
            <option value="">Tanpa jadwal</option>
            {item?.scheduled.map(slot => <option key={slot.due} value={slot.due}>{dateText(slot.due, true)}</option>)}
          </Select>
          <p className="v-note">Perubahan ini hanya memperbarui status jadwal. Debit dan saldo tetap sama.</p>
        </>}
        {editor === 'split' && <Select label="Bukti pembagian contoh" value={payment} onChange={event => setPayment(Number(event.target.value))}>
          {options.map((choice, index) => choice.debit === pendingDebit &&
            <option value={index} key={index}>Pokok {money(choice.split.principal)}</option>)}
        </Select>}
        {(editor === 'pay' || editor === 'split' || editor === 'history') && option && <>
          <CurrencyInput label="Debit aktual (Rp)" readOnly value={option.debit} onValueChange={() => undefined} />
          {(editor === 'split' || !unknown) && <dl className="v-facts">
            {Object.entries(metadata).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{money(option.split[key as keyof RepaymentSplit])}</dd></div>)}
          </dl>}
          {editor === 'split' && <p className="v-note">Konfirmasi mengalokasikan debit asli. Saldo kas tidak berubah.</p>}
        </>}
        {fault && <Feedback tone="error">{fault}</Feedback>}
        <Button variant="primary" type="submit" disabled={busy || (editor === 'split' && !option)}>
          {editor === 'split' ? 'Konfirmasi pembagian' : 'Simpan catatan'}
        </Button>
      </form>
    </Dialog>}
  </>;
}
