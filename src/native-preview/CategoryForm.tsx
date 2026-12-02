import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Button, Dialog, Feedback, Icon, Input, Select } from '../m2/ui';
import { budgetGroups, canArchive, categoryColors, categoryIcons } from './categories';
import type { Category, CategoryKind, CategoryStyle } from './categories';
import type { CategoryCommand, PreviewController, PreviewIssue } from './controller';
import { issueMessage, transactionTypes } from './presentation';
import { useConnected } from './alpha/connected/control';
import { categoryNames } from './alpha/connected/presets';

export function CategoryBadge({ category }: { category: CategoryStyle }) {
  return <span className={'type-chip category-' + category.color}>
    <Icon name={categoryIcons[category.icon][1]} />{category.name}
  </span>;
}

export type CategoryEditor = { expectedVersion: number; category?: Category };

export function CategoryForm({ controller, editor, notice, onClose, onSaved }: {
  controller: PreviewController;
  editor: CategoryEditor;
  notice?: ReactNode;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const connected = import.meta.env.MODE === 'connected-alpha' ? useConnected() : undefined;
  const { category, expectedVersion } = editor;
  const [kind, setKind] = useState<CategoryKind>(category?.kind === 'income' ? 'income' : 'expense');
  const [style, setStyle] = useState<CategoryStyle>(category ?? { name: '', icon: 'list', color: 'neutral', budgetGroup: '' });
  const [error, setError] = useState<PreviewIssue>();
  const fixed = category?.origin === 'built-in';

  function change<K extends keyof CategoryStyle>(key: K, value: CategoryStyle[K]) {
    setStyle({ ...style, [key]: value });
    setError(undefined);
  }

  function save(command: CategoryCommand, message: string) {
    if (import.meta.env.MODE === 'connected-alpha' && connected) {
      const prepared = !(import.meta.env.DEV && connected.syntheticFreeInput) && (command.action === 'edit' || command.action === 'create')
        ? { ...command, style: { name: style.name, icon: style.icon, color: style.color, budgetGroup: '' as const } }
        : command;
      void connected.commit<unknown, PreviewIssue>(working => working.manageCategory(prepared), () => onSaved(message), setError);
      return;
    }
    const result = controller.manageCategory(command);
    if (result.ok) onSaved(message);
    else setError(result.error);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save(category ? { action: 'edit', expectedVersion, id: category.id, style }
      : { action: 'create', expectedVersion, kind, style },
    category ? 'Kategori diperbarui untuk transaksi berikutnya.' : 'Kategori ditambahkan.');
  }

  return <Dialog drawer title={category ? 'Kelola kategori' : 'Tambah kategori'} onClose={onClose}
    initialFocus={fixed ? undefined : '[name=category-name]'}>
    {notice}
    <form className="entry-form" noValidate onSubmit={submit}>
      {fixed ? <p><CategoryBadge category={category} /> · {transactionTypes[category.kind]}</p>
        : import.meta.env.MODE === 'connected-alpha' && connected && !(import.meta.env.DEV && connected.syntheticFreeInput) ? <Select label="Nama kategori contoh" name="category-name"
          value={categoryNames.some(name => name === style.name) ? style.name : ''} onChange={event => change('name', event.target.value)}>
          <option value="">Pilih nama contoh</option>
          {categoryNames.map(name => <option key={name}>{name}</option>)}
        </Select> : <Input label="Nama kategori" name="category-name" maxLength={60} autoComplete="off" value={style.name}
          error={error?.field === 'categoryName' ? issueMessage(error) : undefined}
          onChange={event => change('name', event.target.value)} />}
      {!category && <Select label="Jenis kategori" value={kind} onChange={event => {
        setKind(event.target.value === 'income' ? 'income' : 'expense');
        change('budgetGroup', '');
      }}>
        <option value="expense">Pengeluaran</option>
        <option value="income">Pemasukan</option>
      </Select>}
      {!fixed && <div className="form-grid">
        <Select label="Ikon kategori" value={style.icon}
          onChange={event => change('icon', event.target.value as CategoryStyle['icon'])}>
          {Object.entries(categoryIcons).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select label="Warna kategori" value={style.color}
          onChange={event => change('color', event.target.value as CategoryStyle['color'])}>
          {Object.entries(categoryColors).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </div>}
      {(import.meta.env.MODE === 'connected-alpha' && connected && !(import.meta.env.DEV && connected.syntheticFreeInput) ? false : kind === 'expense') && <Select label="Kelompok anggaran" value={style.budgetGroup}
        onChange={event => change('budgetGroup', event.target.value as CategoryStyle['budgetGroup'])}>
        <option value="">Belum dipetakan</option>
        {Object.entries(budgetGroups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>}
      {error && error.field !== 'categoryName' && <Feedback tone="validation">{issueMessage(error)}</Feedback>}
      <div className="modal-actions">
        <Button onClick={onClose}>Tutup</Button>
        {(!fixed || (import.meta.env.MODE === 'connected-alpha' && connected && !(import.meta.env.DEV && connected.syntheticFreeInput) ? false : kind === 'expense')) && <Button variant="primary" type="submit">Simpan kategori</Button>}
      </div>
    </form>
    {category && canArchive(category) && <div className="entry-form">
      <p className="muted">Kategori yang diarsipkan tetap muncul dalam riwayat. Perubahan berlaku untuk transaksi berikutnya.</p>
      <div><Button onClick={() => save({ action: category.archived ? 'restore' : 'archive', id: category.id, expectedVersion },
        category.archived ? 'Kategori diaktifkan kembali.' : 'Kategori diarsipkan.')}>
        {category.archived ? 'Aktifkan kembali' : 'Arsipkan kategori'}
      </Button></div>
    </div>}
  </Dialog>;
}
