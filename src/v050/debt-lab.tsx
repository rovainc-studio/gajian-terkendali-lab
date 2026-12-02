import { useState } from 'react';
import { debtPosition } from '../../engineering/m3_1-native/debt-plan';
import { Button, Feedback, Select } from '../m2/ui';
import { money } from '../native-preview/presentation';
import { applyDebtPreview, drawFacts, facilityId, isPreviewPayment, makeDebtPreview, previewPeriods } from './debt-preview';
import type { DebtPreviewOperation } from './debt-preview';
import { paymentOptions } from './connected/presets';
import { dateText, Panel, PanelHead, ScreenHead } from './views';

type Session = ReturnType<typeof makeDebtPreview>;
type Candidate = ReturnType<typeof prepare>;
const sources = ['Bukti debit diperbarui', 'Tanggal atau rekening berbeda', 'Debit tercatat ganda'];
const tranches = [
  { reference: 'Termin-A', gross: '1000000', net: '975000', fee: '25000' },
  { reference: 'Termin-B', gross: '800000', net: '780000', fee: '20000' },
  { reference: 'Termin-C', gross: '600000', net: '585000', fee: '15000' },
];
const idr = (value: bigint) => money(String(value));
const dated = (date: string) => dateText(date, true);

function prepare(session: Session, request: DebtPreviewOperation & { reason: string }) {
  return applyDebtPreview(session, {
    ...request, id: 'sim-' + crypto.randomUUID(), expectedVersion: session.workspace.native.version,
  });
}

export function DebtLab() {
  const [mode, setMode] = useState<'payments' | 'draws'>('payments');
  return <>
    <ScreenHead title="Prototipe utang" subtitle="Periksa dampak tindakan pada salinan data contoh di memori tab."
      actions={<a className="button secondary" href="#utang">Kembali ke Utang</a>} />
    <Panel className="v-core-mode">
      <div className="v-actions" role="group" aria-label="Pilih prototipe utang">
        <Button variant={mode === 'payments' ? 'primary' : 'secondary'} aria-pressed={mode === 'payments'} onClick={() => setMode('payments')}>Pembayaran</Button>
        <Button variant={mode === 'draws' ? 'primary' : 'secondary'} aria-pressed={mode === 'draws'} onClick={() => setMode('draws')}>Pencairan bertahap</Button>
      </div>
      <p className="v-note">Kedua simulasi memakai salinan terpisah. Keluar dari halaman untuk memulai ulang.</p>
    </Panel>
    <div hidden={mode !== 'payments'} inert={mode !== 'payments'} className="v-core-screen"><PaymentLab /></div>
    <div hidden={mode !== 'draws'} inert={mode !== 'draws'} className="v-core-screen"><DrawLab /></div>
  </>;
}

function PaymentLab() {
  const [session, setSession] = useState(() => makeDebtPreview('payments'));
  const [selected, setSelected] = useState('fixture-payment');
  const [kind, setKind] = useState('correct');
  const [reason, setReason] = useState(sources[0]);
  const [date, setDate] = useState('2026-01-02');
  const [account, setAccount] = useState('rekening-awal');
  const [choice, setChoice] = useState(0);
  const [unknown, setUnknown] = useState(false);
  const [due, setDue] = useState('2025-12-31');
  const [candidate, setCandidate] = useState<Candidate>();
  const [fault, setFault] = useState('');
  const { workspace } = session;
  const active = workspace.native.events.filter(isPreviewPayment).filter(event =>
    (event.status === 'posted' || event.status === 'imported') && event.date >= workspace.native.baseline.date);
  const payment = active.find(row => row.id === selected);
  const debt = payment && workspace.debts.find(row => row.id === payment.debtId);
  const position = debt && debtPosition(debt, workspace.native.events, workspace.prior, workspace.links, workspace.native.today);
  const after = candidate && debt && debtPosition(debt, candidate.workspace.native.events, candidate.workspace.prior, candidate.workspace.links, workspace.native.today);
  const oldDue = workspace.links.find(link => link.paymentId === selected)?.due;
  const dateOptions = [...new Set(['2025-12-24', '2025-12-31', workspace.native.today, payment?.date ?? date])].sort();

  function invalidate() { setCandidate(undefined); setFault(''); }
  function preview() {
    const option = paymentOptions[choice];
    try {
      setCandidate(prepare(session, { kind: 'payment', target: selected, reason, replacement: kind === 'cancel' ? null :
        { debit: option.debit, split: unknown ? null : option.split, date, account, due: due || null } }));
      setFault('');
    } catch (error) { setFault(error instanceof Error ? error.message : 'Pratinjau belum dapat dibuat.'); }
  }
  return <div className="v-core-grid v-debt-lab-grid">
    <Panel className="v-debt-lab-input">
      <PanelHead title="Koreksi dan pembatalan debit" />
      <p className="v-note">Pilih pembayaran aktif dan tinjau perubahan kas, pokok, jadwal, dan periode.</p>
      <form className="v-core-form" onChange={invalidate} onSubmit={event => { event.preventDefault(); preview(); }}>
        <Select label="Pembayaran aktif" value={selected} onChange={event => {
          const id = event.target.value;
          setSelected(id); setDue(workspace.links.find(link => link.paymentId === id)?.due ?? '');
        }}>
          <option value="">Pilih pembayaran</option>
          {active.map(row => <option key={row.id} value={row.id}>
            {dated(row.date)} · {workspace.debts.find(item => item.id === row.debtId)?.name}
          </option>)}
        </Select>
        {payment && <p className="v-note">Rekening asal {workspace.native.accounts.find(row => row.id === payment.account)?.label}
          {payment.kind === 'observed_repayment' && ' · ' + money(payment.observedDebit)}
          {payment.kind === 'observed_repayment' && !payment.allocation && ' · Alokasi belum diketahui'}.</p>}
        <div className="v-date-grid">
          <Select label="Tindakan" value={kind} onChange={event => setKind(event.target.value)}>
            <option value="correct">Ganti pembayaran</option><option value="cancel">Batalkan pembayaran</option>
          </Select>
          <Select label="Alasan contoh" value={reason} onChange={event => setReason(event.target.value)}>
            {sources.map(value => <option key={value}>{value}</option>)}
          </Select>
        </div>
        {kind === 'correct' && <>
          <div className="v-date-grid">
            <Select label="Tanggal pengganti" value={date} onChange={event => setDate(event.target.value)}>
              {dateOptions.map(value => <option key={value} value={value}>{dated(value)}</option>)}
            </Select>
            <Select label="Rekening pengganti" value={account} onChange={event => setAccount(event.target.value)}>
              {workspace.native.accounts.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </Select>
          </div>
          <Select label="Debit pengganti contoh" value={choice} onChange={event => setChoice(Number(event.target.value))}>
            {paymentOptions.slice(0, 3).map((row, index) => <option key={row.debit} value={index}>
              {money(row.debit)} · pokok {money(row.split.principal)} · bunga {money(row.split.interest)}
            </option>)}
          </Select>
          <label className="v-check"><input type="checkbox" checked={unknown} onChange={event => setUnknown(event.target.checked)} /> Alokasi pengganti belum diketahui</label>
          <Select label="Jadwal pengganti" value={due} onChange={event => setDue(event.target.value)}>
            <option value="">Tanpa tautan jadwal</option>
            {position?.scheduled.map(row => <option value={row.due} key={row.due}>{dated(row.due)}</option>)}
          </Select>
        </>}
        <Button variant="primary" type="submit" disabled={!payment}>Pratinjau pembayaran</Button>
        {fault && <Feedback tone="error">{fault}</Feedback>}
      </form>
    </Panel>
    <div className="v-stack v-debt-lab-result">
      {candidate ? <>
        <Impact session={session} candidate={candidate} />
        <Panel>
          <PanelHead title="Dampak pada utang" />
          <dl className="v-facts">
            <div><dt>Sisa pokok</dt><dd>{position?.remaining === null ? 'Belum pasti' : money(position?.remaining ?? '0')} → {after?.remaining === null ? 'Belum pasti' : money(after?.remaining ?? '0')}</dd></div>
            {[...new Set([oldDue, candidate.receipts.at(-1)?.nextDue].filter((value): value is string => !!value))].map(value => {
              const previous = position?.scheduled.find(row => row.due === value)?.remaining;
              const next = after?.scheduled.find(row => row.due === value)?.remaining;
              return <div key={value}><dt>Sisa jadwal {dated(value)}</dt><dd>{previous == null ? 'Belum pasti' : money(previous)} → {next == null ? 'Belum pasti' : money(next)}</dd></div>;
            })}
          </dl>
          <Button variant="primary" onClick={() => {
            const request = candidate.receipts.at(-1)!.request;
            setSession(applyDebtPreview(session, request));
            setSelected(candidate.receipts.at(-1)?.replacement?.id ?? '');
            invalidate();
          }}>Terapkan pembayaran di simulasi</Button>
        </Panel>
      </> : <Panel className="v-core-placeholder"><PanelHead title="Dampak pembayaran" />
        <p className="v-note">Pratinjau menampilkan dampak sebelum perubahan diterapkan ke salinan.</p></Panel>}
    </div>
    <div className="v-stack v-debt-lab-trail">
      <Panel>
        <PanelHead title="Bukti sebelum saldo awal" />
        <ul className="v-core-list">{workspace.prior.map(row => <li key={row.id}><span>{dated(row.date)} · Bukti pembayaran</span><strong>{money(row.debit)}</strong></li>)}</ul>
        <p className="v-note">Bukti lama tetap menjadi histori dan tidak diputar ulang ke kas.</p>
      </Panel>
      <Trail session={session} />
    </div>
  </div>;
}

function DrawLab() {
  const [session, setSession] = useState(() => makeDebtPreview('draws'));
  const [selected, setSelected] = useState(0);
  const [date, setDate] = useState('2025-12-24');
  const [candidate, setCandidate] = useState<Candidate>();
  const [fault, setFault] = useState('');
  const totals = drawFacts(session.workspace, facilityId);
  const option = tranches[selected];
  const next = candidate && drawFacts(candidate.workspace, facilityId);
  return <div className="v-core-grid v-debt-lab-grid">
    <Panel className="v-debt-lab-input">
      <PanelHead title="Fasilitas renovasi contoh" />
      <div className="v-core-highlight"><div><small>Plafon terdaftar</small><strong>{idr(totals.registered)}</strong></div></div>
      <dl className="v-facts">
        <div><dt>Bruto sudah ditarik</dt><dd>{idr(totals.gross)}</dd></div>
        <div><dt>Neto masuk kas</dt><dd>{idr(totals.net)}</dd></div>
        <div><dt>Biaya dipotong</dt><dd>{idr(totals.fee)}</dd></div>
        <div><dt>Plafon belum ditarik</dt><dd>{idr(totals.undrawn)}</dd></div>
      </dl>
      <p className="v-note">Pelunasan dan basis sisa pokok untuk fasilitas yang baru ditarik sebagian masih memerlukan keputusan produk.</p>
      <form className="v-core-form" onChange={() => { setCandidate(undefined); setFault(''); }} onSubmit={event => {
        event.preventDefault();
        try {
          setCandidate(prepare(session, { kind: 'draw', debtId: facilityId, account: 'rekening-awal', date,
            ...option, reason: 'Bukti pencairan contoh' }));
        } catch (error) { setFault(error instanceof Error ? error.message : 'Tahap belum dapat ditinjau.'); }
      }}>
        <Select label="Tahap contoh" value={selected} onChange={event => setSelected(Number(event.target.value))}>
          {tranches.map((row, index) => <option key={row.reference} value={index} disabled={session.receipts.some(receipt =>
            receipt.request.kind === 'draw' && receipt.request.reference === row.reference)}>
            {row.reference.replace('-', ' ')} · bruto {money(row.gross)}
          </option>)}
        </Select>
        <Select label="Tanggal pencairan" value={date} onChange={event => setDate(event.target.value)}>
          {['2025-12-24', session.workspace.native.today].map(value => <option key={value} value={value}>{dated(value)}</option>)}
        </Select>
        <p className="v-note">Neto {money(option.net)} + biaya {money(option.fee)} = bruto {money(option.gross)}.</p>
        <Button variant="primary" type="submit" disabled={session.receipts.length === tranches.length}>Pratinjau pencairan</Button>
        {fault && <Feedback tone="error">{fault}</Feedback>}
      </form>
    </Panel>
    <div className="v-stack v-debt-lab-result">
      {candidate && next ? <>
        <Impact session={session} candidate={candidate} />
        <Panel>
          <PanelHead title="Plafon setelah tahap ini" />
          <dl className="v-facts">
            <div><dt>Bruto kumulatif</dt><dd>{idr(next.gross)}</dd></div>
            <div><dt>Plafon belum ditarik</dt><dd>{idr(next.undrawn)}</dd></div>
          </dl>
          <Button variant="primary" onClick={() => {
            setSession(applyDebtPreview(session, candidate.receipts.at(-1)!.request));
            const unused = tranches.findIndex(row => !candidate.receipts.some(receipt =>
              receipt.request.kind === 'draw' && receipt.request.reference === row.reference));
            if (unused >= 0) setSelected(unused);
            setCandidate(undefined); setFault('');
          }}>Terapkan pencairan di simulasi</Button>
        </Panel>
      </> : <Panel className="v-core-placeholder"><PanelHead title="Dampak pencairan" />
        <p className="v-note">Pratinjau memeriksa bruto, biaya, kas neto, dan batas plafon kumulatif.</p></Panel>}
    </div>
    <div className="v-debt-lab-trail"><Trail session={session} /></div>
  </div>;
}

function Impact({ session, candidate }: { session: Session; candidate: Candidate }) {
  const receipt = candidate.receipts.at(-1)!;
  const rows = previewPeriods(session.workspace, candidate.workspace, receipt);
  return <Panel className="v-preview-impact">
    <PanelHead title="Dampak pada salinan" />
    <div className="v-core-highlight"><div><small>Perubahan kas jika diterapkan</small><strong>{money(receipt.cashDelta, true)}</strong></div></div>
    {rows.map(row => row.before && row.after && <details key={row.kind + row.range.start} open={row.kind === 'cycle'}>
      <summary>{row.kind === 'cycle' ? 'Siklus' : 'Bulan'} · {dated(row.range.start)} – {dated(row.range.end)}</summary>
      <dl className="v-facts">
        <div><dt>Arus kas bersih</dt><dd>{idr(row.before.net)} → {idr(row.after.net)}</dd></div>
        {receipt.request.kind === 'draw' ? <div><dt>Pencairan bruto</dt><dd>{idr(row.before.financing)} → {idr(row.after.financing)}</dd></div>
          : <div><dt>Pokok terbayar</dt><dd>{idr(row.before.principal)} → {idr(row.after.principal)}</dd></div>}
        <div><dt>Pengeluaran ekonomi</dt><dd>{idr(row.before.expense)} → {idr(row.after.expense)}</dd></div>
        {receipt.request.kind === 'draw' ? <div><dt>Biaya belum dipetakan</dt><dd>{idr(row.before.unmapped)} → {idr(row.after.unmapped)}</dd></div>
          : <div><dt>Debit belum terklasifikasi</dt><dd>{idr(row.before.unknown)} → {idr(row.after.unknown)}</dd></div>}
        {receipt.request.kind === 'payment' && row.budgetBefore && row.budgetAfter &&
          <div><dt>Cicilan di anggaran</dt><dd>{money(row.budgetBefore.installments)} → {money(row.budgetAfter.installments)}</dd></div>}
        {receipt.request.kind === 'payment' && row.allocationBefore !== undefined && row.allocationAfter !== undefined &&
          <div><dt>Sisa alokasi kebutuhan &amp; cicilan</dt><dd>{idr(row.allocationBefore)} → {idr(row.allocationAfter)}</dd></div>}
      </dl>
    </details>)}
  </Panel>;
}

function Trail({ session }: { session: Session }) {
  return <Panel>
    <PanelHead title="Jejak tindakan simulasi" />
    {session.receipts.length ? <ul className="v-core-list v-core-audit">{session.receipts.map(row => <li key={row.request.id}>
      <div><strong>{row.request.kind === 'draw' ? row.request.reference.replace('-', ' ') + ' dicatat' :
        row.replacement ? 'Pembayaran diganti' : 'Pembayaran dibatalkan'}</strong>
        <small>{row.request.reason} · dampak kas {money(row.cashDelta, true)}</small>
        {row.original && <small>Debit awal {row.original.id} · {dated(row.original.date)}
          {row.replacement ? ' → ' + row.replacement.id : ''}</small>}
        <small>ID operasi {row.request.id}</small>
      </div>
    </li>)}</ul> : <p className="v-empty">Belum ada tindakan diterapkan.</p>}
  </Panel>;
}
