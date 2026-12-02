import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Button, Dialog, Feedback, Input, Select } from '../m2/ui';
import type { AccountAtDate, AccountType } from '../../engineering/m3_1-native/account-registry';
import type { LedgerIssue } from '../../engineering/m3_1-native/ledger-projection';
import type { PreviewController } from './controller';
import { accountTypes, issueMessage } from './presentation';
import { useConnected } from './alpha/connected/control';
import { accountNames } from './alpha/connected/presets';

export type AccountEditor = { expectedVersion: number; row?: AccountAtDate };

export function AccountForm({ controller, editor, notice, onClose, onSaved }: {
  controller: PreviewController;
  editor: AccountEditor;
  notice?: ReactNode;
  onClose: () => void;
  onSaved: (message: string, moved?: boolean) => void;
}) {
  const connected = import.meta.env.MODE === 'connected-alpha' ? useConnected() : undefined;
  const { expectedVersion, row } = editor;
  const account = row?.account;
  const hidden = row?.status === 'hidden';
  const [label, setLabel] = useState(account?.label ?? '');
  const [type, setType] = useState<AccountType>('operational');
  const [error, setError] = useState<LedgerIssue>();
  const { today, earliest } = controller.accountOpening;
  const canOpen = earliest.ok && today >= earliest.value;

  function save(event: FormEvent) {
    event.preventDefault();
    if (!account && !canOpen) return;
    if (import.meta.env.MODE === 'connected-alpha' && connected) {
      void connected.commit<unknown, LedgerIssue>(working => working.manageAccount(account ? { kind: 'rename', expectedVersion, id: account.id, label }
        : { kind: 'open', expectedVersion, label, type }),
      () => onSaved(account ? 'Nama rekening diperbarui.' : 'Rekening dibuka dengan saldo Rp0.'), setError);
      return;
    }
    const result = controller.manageAccount(account ? { kind: 'rename', expectedVersion, id: account.id, label }
      : { kind: 'open', expectedVersion, label, type });
    if (result.ok) onSaved(account ? 'Nama rekening diperbarui.' : 'Rekening dibuka dengan saldo Rp0.');
    else setError(result.error);
  }

  function toggleVisibility() {
    if (!account) return;
    if (import.meta.env.MODE === 'connected-alpha' && connected) {
      void connected.commit<unknown, LedgerIssue>(working => working.manageAccount({ kind: 'visibility', expectedVersion, id: account.id, hidden: !hidden }),
        () => onSaved(hidden ? 'Rekening ditampilkan kembali.' : 'Rekening disembunyikan dan tetap dihitung dalam saldo.', true), setError);
      return;
    }
    const result = controller.manageAccount({ kind: 'visibility', expectedVersion, id: account.id, hidden: !hidden });
    if (result.ok) {
      onSaved(hidden ? 'Rekening ditampilkan kembali.' : 'Rekening disembunyikan dan tetap dihitung dalam saldo.', true);
    } else setError(result.error);
  }

  return <Dialog title={account ? 'Kelola rekening' : 'Tambah rekening'} drawer onClose={onClose} initialFocus="[name=account-label]">
    {notice}
    {account ? <p className="muted">{account.label} · {accountTypes[account.type]} · Dibuka {account.openedOn}</p>
      : canOpen ? <p className="muted">Rekening dibuka pada {today} (Asia/Jakarta) dengan saldo Rp0.</p>
      : <Feedback tone="pending">{earliest.ok
        ? `Rekening baru bisa dibuka mulai ${earliest.value} (Asia/Jakarta), setelah tanggal saldo awal.`
        : 'Tanggal pembukaan setelah saldo awal berada di luar rentang kalender.'}</Feedback>}
    <form className="entry-form" noValidate onSubmit={save}>
      {import.meta.env.MODE === 'connected-alpha' && connected && !(import.meta.env.DEV && connected.syntheticFreeInput) ? <Select label="Nama rekening contoh" name="account-label"
        value={accountNames[account?.type ?? type].includes(label) ? label : ''}
        onChange={event => { setLabel(event.target.value); setError(undefined); }}>
        <option value="">Pilih nama contoh</option>
        {accountNames[account?.type ?? type].map(name => <option key={name}>{name}</option>)}
      </Select> : <Input label="Nama rekening" name="account-label" maxLength={60} value={label} disabled={!account && !canOpen}
        error={error?.field === 'label' ? issueMessage(error) : undefined}
        onChange={event => { setLabel(event.target.value); setError(undefined); }} />}
      {!account && <Select label="Jenis rekening" value={type} disabled={!canOpen}
        onChange={import.meta.env.MODE === 'connected-alpha' && connected && !(import.meta.env.DEV && connected.syntheticFreeInput) ? event => {
          setType(event.target.value as AccountType);
          setLabel('');
        } : event => setType(event.target.value as AccountType)}>
        <option value="operational">Operasional</option>
        <option value="savings">Tabungan</option>
      </Select>}
      {error && error.field !== 'label' && <Feedback tone="validation">{issueMessage(error)}</Feedback>}
      <div className="modal-actions">
        <Button onClick={onClose}>Batal</Button>
        <Button variant="primary" type="submit" disabled={!account && !canOpen}>{account ? 'Simpan nama' : 'Buka rekening'}</Button>
      </div>
    </form>
    {account && <div className="entry-form">
      <p className="muted">Rekening yang disembunyikan tetap aktif dan tersedia untuk transaksi.</p>
      <div><Button onClick={toggleVisibility}>{hidden ? 'Tampilkan kembali' : 'Sembunyikan rekening'}</Button></div>
    </div>}
  </Dialog>;
}
