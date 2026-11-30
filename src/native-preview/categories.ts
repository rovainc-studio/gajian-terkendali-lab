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
