import { useId, useState } from 'react';
import { Button } from '../src/m2/ui';
import { budgetGroups } from '../src/native-preview/categories';
import type { Category, CategoryStyle } from '../src/native-preview/categories';

export type BudgetGroup = CategoryStyle['budgetGroup'];
const groups = ['', ...Object.keys(budgetGroups)] as BudgetGroup[];
export const budgetLabel = (group: BudgetGroup) => group ? budgetGroups[group] : 'Tanpa pemetaan';

const shortcuts = {
  income: ['income-salary', 'income-freelance', 'income-bonus', 'income-gift', 'income-other'],
  expense: ['expense-food', 'expense-snack', 'expense-transport', 'expense-shopping', 'expense-other'],
};

export function EntryCategories({ kind, categories, value, onChange }: {
  kind: 'income' | 'expense'; categories: readonly Category[]; value: string; onChange: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const group = useId();
  const primary = shortcuts[kind].flatMap(id => categories.filter(row => row.id === id));
  const selected = categories.find(row => row.id === value);
  if (selected && !primary.includes(selected)) primary.push(selected);
  const others = categories.filter(row => !primary.includes(row));
  const shown = expanded ? [...primary, ...others] : primary;
  return <fieldset className="product-category-choice">
    <legend>{kind === 'income' ? 'Kategori pemasukan' : 'Kategori pengeluaran'}</legend>
    <div className="product-choice-grid" id={group}>
      {shown.map(row => <label className="product-choice" key={row.id}>
        <input type="radio" name={group} value={row.id} checked={row.id === value} onChange={() => onChange(row.id)} />
        <span>{row.name}</span>
      </label>)}
    </div>
    {!!others.length && <Button variant="quiet" aria-expanded={expanded} aria-controls={group}
      onClick={() => setExpanded(value => !value)}>{expanded ? 'Ringkas kategori' : 'Kategori lain'}</Button>}
  </fieldset>;
}

export function BudgetChoices({ label, name, value, onChange }: {
  label: string; name?: string; value: BudgetGroup; onChange?: (group: BudgetGroup) => void;
}) {
  const group = useId();
  return <fieldset className="product-category-choice">
    <legend>{label}</legend>
    <div className="product-choice-grid">{groups.map(option => <label className="product-choice" key={option}>
      <input type="radio" name={name ?? group} value={option}
        {...(onChange ? { checked: value === option, onChange: () => onChange(option) } : { defaultChecked: value === option })} />
      <span>{budgetLabel(option)}</span>
    </label>)}</div>
  </fieldset>;
}
