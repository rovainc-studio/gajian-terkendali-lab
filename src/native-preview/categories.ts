import { isOpaqueId } from '../../engineering/m3_1-native/finance-validation';

export const categoryIcons = {
  wallet: ['Dompet', 'wallet-bold-duotone'],
  list: ['Daftar', 'bill-list-bold-duotone'],
  calendar: ['Kalender', 'calendar-bold-duotone'],
  house: ['Rumah', 'home-2-bold-duotone'],
  book: ['Buku', 'book-bold-duotone'],
  shield: ['Perlindungan', 'shield-check-bold-duotone'],
  transfer: ['Transfer', 'transfer-horizontal-bold-duotone'],
} as const;
export const categoryColors = { sage: 'Sage', clay: 'Terakota', lilac: 'Lilac', neutral: 'Netral' } as const;
export const budgetGroups = { needs: 'Kebutuhan', wants: 'Keinginan', debt: 'Cicilan' } as const;

export type CategoryKind = 'income' | 'expense';
export type CategoryStyle = Readonly<{
  name: string;
  icon: keyof typeof categoryIcons;
  color: keyof typeof categoryColors;
  budgetGroup: keyof typeof budgetGroups | '';
}>;
export type Category = CategoryStyle & Readonly<{
  id: string;
  kind: CategoryKind | 'transfer';
  origin: 'built-in' | 'custom';
  archived: boolean;
}>;

export const TRANSFER_CATEGORY = 'transfer-internal';
export const ADMIN_CATEGORY = 'expense-admin';
export const defaultCategory = (kind: Category['kind']) => kind === 'transfer' ? TRANSFER_CATEGORY : kind + '-other';

const builtIn = (id: string, name: string, kind: Category['kind'], icon: CategoryStyle['icon']): Category => ({
  id, kind, name, icon, color: kind === 'income' ? 'sage' : kind === 'expense' ? 'clay' : 'lilac',
  budgetGroup: '', origin: 'built-in', archived: false,
});

export const initialCategories: readonly Category[] = [
  builtIn('income-salary', 'Gaji', 'income', 'wallet'),
  builtIn('income-freelance', 'Freelance', 'income', 'book'),
  builtIn('income-bonus', 'Bonus', 'income', 'wallet'),
  builtIn('income-gift', 'Hadiah', 'income', 'wallet'),
  builtIn('income-other', 'Lainnya', 'income', 'list'),
  builtIn('expense-snack', 'Jajan', 'expense', 'list'),
  builtIn('expense-food', 'Makan', 'expense', 'list'),
  builtIn('expense-transport', 'Transportasi', 'expense', 'calendar'),
  builtIn('expense-shopping', 'Belanja', 'expense', 'wallet'),
  builtIn('expense-household', 'Kebutuhan Rumah', 'expense', 'house'),
  builtIn('expense-child', 'Kebutuhan Anak', 'expense', 'house'),
  builtIn('expense-installment', 'Cicilan', 'expense', 'calendar'),
  builtIn('expense-internet', 'Internet', 'expense', 'house'),
  builtIn('expense-power', 'Listrik', 'expense', 'house'),
  builtIn('expense-charity', 'Sedekah', 'expense', 'wallet'),
  builtIn('expense-health', 'Kesehatan', 'expense', 'shield'),
  builtIn('expense-education', 'Pendidikan', 'expense', 'book'),
  builtIn('expense-entertainment', 'Hiburan', 'expense', 'calendar'),
  builtIn(ADMIN_CATEGORY, 'Biaya Admin', 'expense', 'list'),
  builtIn('expense-other', 'Lainnya', 'expense', 'list'),
  builtIn(TRANSFER_CATEGORY, 'Transfer Internal', 'transfer', 'transfer'),
];

export function canArchive(category: Category) {
  return category.id !== ADMIN_CATEGORY && category.id !== defaultCategory(category.kind);
}

export const normalizeCategoryName = (name: string) => name.trim().normalize('NFC').toLocaleLowerCase('id-ID');

export function validCategoryStyle(style: CategoryStyle) {
  return Object.hasOwn(categoryIcons, style.icon) && Object.hasOwn(categoryColors, style.color) &&
    (style.budgetGroup === '' || Object.hasOwn(budgetGroups, style.budgetGroup));
}

export type CategoryCommand = Readonly<{ expectedVersion: number }> & (
  | Readonly<{ action: 'create'; kind: CategoryKind; style: CategoryStyle }>
  | Readonly<{ action: 'edit'; id: string; style: CategoryStyle }>
  | Readonly<{ action: 'archive' | 'restore'; id: string }>
);

type CategoryError = 'invalid_category' | 'invalid_category_style' | 'invalid_label' | 'duplicate_label';
const reject = (code: CategoryError, field: string) => ({ ok: false, error: { code, field } } as const);

export function applyCategoryCommand(categories: readonly Category[], command: CategoryCommand, categoryId: string) {
  if (!isOpaqueId(categoryId)) return reject('invalid_category', 'categoryId');
  const existing = categories.find(row => row.id === categoryId);
  if (command.action === 'create' ? !!existing : !existing || command.id !== categoryId) {
    return reject('invalid_category', 'categoryId');
  }
  if (command.action === 'archive' || command.action === 'restore') {
    if (!existing || !canArchive(existing)) return reject('invalid_category', 'categoryId');
    return { ok: true, value: categories.map(row => row.id === categoryId
      ? { ...row, archived: command.action === 'archive' } : row) } as const;
  }
  if (command.action !== 'create' && command.action !== 'edit') return reject('invalid_category', 'categoryId');
  const { style } = command;
  const kind = command.action === 'create' ? command.kind : existing!.kind;
  const name = typeof style?.name === 'string' ? style.name.trim() : '';
  if (!name || name.length > 60) return reject('invalid_label', 'categoryName');
  if ((kind !== 'expense' && kind !== 'income') || !validCategoryStyle(style) || (kind === 'income' && style.budgetGroup)) {
    return reject('invalid_category_style', 'categoryStyle');
  }
  if (categories.some(row => row.id !== categoryId && row.kind === kind &&
    normalizeCategoryName(row.name) === normalizeCategoryName(name))) return reject('duplicate_label', 'categoryName');
  if (existing?.origin === 'built-in' && (name !== existing.name || style.icon !== existing.icon || style.color !== existing.color)) {
    return reject('invalid_category_style', 'categoryStyle');
  }
  const category: Category = { name, icon: style.icon, color: style.color, budgetGroup: style.budgetGroup,
    id: categoryId, kind, origin: existing?.origin ?? 'custom', archived: existing?.archived ?? false };
  return { ok: true, value: existing ? categories.map(row => row.id === categoryId ? category : row)
    : [...categories, category] } as const;
}
