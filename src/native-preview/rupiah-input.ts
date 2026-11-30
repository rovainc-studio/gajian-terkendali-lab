const grouped = /^-?\d{1,3}(?:\.\d{3})+$/;
export const ungroup = (text: string) => text.replaceAll('.', '');
export const normalizeMinus = (text: string) => text.replace(/^−/, '-');

export function normalizeRupiahInput(text: string) {
  const value = normalizeMinus(text);
  return grouped.test(value) ? ungroup(value) : value;
}
