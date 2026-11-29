import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { accounts } from '../finance/ledger';
import { CurrencyInput } from './CurrencyInput';
import { accountLabels, categories, demoEntry, demoId, kinds, DemoConflict, saveDemo } from './demo';
import type { DemoRow, Draft } from './demo';
import { Button, Dialog, Feedback, Input, Select, Skeleton } from './ui';
import type { Tone } from './ui';

export type Scenario = 'normal' | 'pending' | 'error' | 'conflict';
const scenarios: Record<Scenario, string> = {
  normal: 'Simpan lokal', pending: 'Simulasi tertunda', error: 'Simulasi gagal', conflict: 'Simulasi konflik',
};

export function QuickEntry({ draft, update, onClose, onSaved, open }: {
  draft: Draft; update: (draft: Draft) => void; onClose: () => void;
  onSaved: (rows: DemoRow[]) => void; open: boolean;
}) {
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [state, setState] = useState<Tone>();
  const [attempt, setAttempt] = useState<DemoRow>();
  const [mode, setMode] = useState<Scenario>('normal');
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const busy = state === 'processing';

  useLayoutEffect(() => {
    if (!open) return;
    if (state === 'error' || state === 'pending' || state === 'conflict') {
      form.current?.querySelector<HTMLElement>('[data-recovery-action]')?.focus();
    }
    if (state === 'recovery') form.current?.querySelector<HTMLElement>('[name="amount"]')?.focus();
  }, [open, state]);

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    update({ ...draft, [key]: value });
    setErrors(previous => ({ ...previous, [key]: undefined }));
    if (state === 'validation') setState(undefined);
  }

  async function persist(row: DemoRow, chosen: Scenario) {
    if (lock.current) return;
    lock.current = true;
    setAttempt(row);
    setMode(chosen);
    setState('processing');
    try {
      if (chosen !== 'normal') {
        // These scenarios simulate a response so the processing state can be reviewed.
        await new Promise(resolve => window.setTimeout(resolve, 550));
        setState(chosen);
        return;
      }
      const rows = saveDemo(sessionStorage, row);
      setAttempt(undefined);
      setState(undefined);
      setMode('normal');
      onSaved(rows);
    } catch (error) {
      setState(error instanceof DemoConflict ? 'conflict' : 'error');
    } finally {
      lock.current = false;
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || attempt) return;
    const { row, errors: nextErrors } = demoEntry(draft, demoId());
    setErrors(nextErrors);
    if (!row) {
      setState('validation');
      const field = form.current?.querySelector<HTMLElement>('[name="' + Object.keys(nextErrors)[0] + '"]');
      field?.focus();
      return;
    }
    void persist(row, mode);
  }

  const transfer = draft.kind === 'Transfer';
  return <Dialog title="Catat transaksi" onClose={onClose} open={open} drawer busy={busy} initialFocus='[name="amount"]:enabled'>
    <p className="muted">Gunakan data contoh untuk sesi tab ini.</p>
    <form ref={form} className="entry-form" noValidate onSubmit={submit}>
      <fieldset className="entry-fields" disabled={Boolean(attempt)} aria-label="Detail transaksi">
        <div className="entry-amount">
          <CurrencyInput label="Nominal (Rp)" name="amount" value={draft.amount}
            placeholder="0" error={errors.amount} onValueChange={value => change('amount', value)} />
        </div>
        <fieldset className="entry-kind">
          <legend>Jenis transaksi</legend>
          <div className="segments">
            {kinds.map(kind => <label key={kind} className="segment">
              <input type="radio" name="kind" checked={draft.kind === kind}
                onChange={() => {
                  update({ ...draft, kind, category: categories[kind][0] });
                  setErrors({});
                  setState(undefined);
                }} /> <span>{kind}</span>
            </label>)}
          </div>
        </fieldset>
        <div className="form-grid">
          <Select label={transfer ? 'Rekening asal' : 'Rekening'} name="account" value={draft.account}
            onChange={event => change('account', event.target.value as Draft['account'])}>
            {accounts.map(account => <option key={account} value={account}>{accountLabels[account]}</option>)}
          </Select>
          {transfer ? <Select label="Rekening tujuan" name="destination" value={draft.destination} error={errors.destination}
            onChange={event => change('destination', event.target.value as Draft['destination'])}>
            {accounts.map(account => <option key={account} value={account}>{accountLabels[account]}</option>)}
          </Select> : <Select label="Kategori" value={draft.category} onChange={event => change('category', event.target.value)}>
            {categories[draft.kind].map(category => <option key={category}>{category}</option>)}
          </Select>}
          <Input label="Tanggal" type="date" name="date" value={draft.date} error={errors.date}
            onChange={event => change('date', event.target.value)} />
          {transfer && <CurrencyInput label="Biaya aktual (opsional)" name="fee" value={draft.fee}
            error={errors.fee} onValueChange={value => change('fee', value)} />}
        </div>
        <Input label="Catatan (opsional)" value={draft.note} maxLength={120} onChange={event => change('note', event.target.value)} />
        <details className="scenario">
          <summary>Skenario uji demo</summary>
          <Select label="Hasil percobaan pertama" value={mode} onChange={event => setMode(event.target.value as Scenario)}>
            {Object.entries(scenarios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </details>
      </fieldset>
      {state === 'validation' && <Feedback tone="validation">Periksa kolom yang ditandai.</Feedback>}
      {busy && <><Feedback tone="processing">Memeriksa penyimpanan demo…</Feedback><Skeleton label="Penyimpanan sedang diproses" /></>}
      {state === 'pending' && <Feedback tone="pending">Simulasi tertunda. Data masih berupa draf di formulir.</Feedback>}
      {state === 'error' && <Feedback tone="error">{mode === 'error' ? 'Simulasi gagal. Draf tetap tersedia.' : 'Penyimpanan belum terkonfirmasi. Coba lagi dengan ID yang sama.'}</Feedback>}
      {state === 'conflict' && <Feedback tone="conflict">{mode === 'conflict' ? 'Simulasi konflik ID.' : 'ID sudah dipakai oleh transaksi berbeda.'} Data sebelumnya tetap utuh. Tinjau draf sebelum membuat percobaan baru.</Feedback>}
      {state === 'recovery' && <Feedback tone="recovery">Draf siap diperiksa. Simpan untuk memulai percobaan baru.</Feedback>}
      <div className="modal-actions">
        <Button disabled={busy} onClick={onClose}>Tutup dan simpan draf</Button>
        {attempt && (state === 'error' || state === 'pending') &&
          <Button data-recovery-action variant="primary" onClick={() => void persist(attempt, 'normal')}>Coba simpan lokal</Button>}
        {state === 'conflict' &&
          <Button data-recovery-action variant="primary" onClick={() => { setAttempt(undefined); setMode('normal'); setState('recovery'); }}>Tinjau draf</Button>}
        {!attempt && <Button type="submit" variant="primary">Simpan demo</Button>}
      </div>
    </form>
  </Dialog>;
}
