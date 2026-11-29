import type { ComponentProps, ClipboardEvent } from 'react';
import { Input } from './ui';

const digitsOnly = /^\d*$/;
const groupedRupiah = /^\d{1,3}(?:\.\d{3})+$/;

function formatRupiah(digits: string) {
  const firstGroup = digits.length % 3 || 3;
  return digits.slice(0, firstGroup) + digits.slice(firstGroup).replace(/\d{3}/g, '.$&');
}

function withoutSeparators(value: string) {
  return value.replaceAll('.', '');
}

function caretAfterDigits(value: string, count: number, afterSeparator: boolean) {
  let caret = 0;
  while (count > 0 && caret < value.length) {
    if (value[caret] !== '.') count--;
    caret++;
  }
  return afterSeparator && value[caret] === '.' ? caret + 1 : caret;
}

type CurrencyInputProps = Omit<ComponentProps<typeof Input>,
  'value' | 'defaultValue' | 'type' | 'inputMode' | 'onChange' | 'onPaste'> & {
  /** Unformatted digit string, empty string, or invalid text awaiting correction by the user. */
  value: string;
  onValueChange: (value: string) => void;
};

export function CurrencyInput({ value, onValueChange, ...props }: CurrencyInputProps) {
  const formatted = digitsOnly.test(value) ? formatRupiah(value) : value;

  function commit(input: HTMLInputElement, next: string, caret: number, display = next) {
    if (input.value !== display) input.value = display;
    input.setSelectionRange(caret, caret);
    onValueChange(next);
  }

  function applyDigits(input: HTMLInputElement, text: string, caret: number, deletion = '') {
    let digits = withoutSeparators(text);
    let count = withoutSeparators(text.slice(0, caret)).length;
    let afterSeparator = text[caret - 1] === '.';
    // Deleting a generated dot should delete the adjacent digit in the same direction.
    if (digits === value && text.length < formatted.length && deletion) {
      const index = deletion === 'deleteContentBackward' ? count - 1 : count;
      if (index >= 0 && index < digits.length) {
        digits = digits.slice(0, index) + digits.slice(index + 1);
        count = index;
        afterSeparator = false;
      }
    }
    const display = formatRupiah(digits);
    commit(input, digits, caretAfterDigits(display, count, afterSeparator), display);
  }

  function paste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const input = event.currentTarget;
    const start = input.selectionStart ?? formatted.length;
    const end = input.selectionEnd ?? start;
    const pasted = event.clipboardData.getData('text/plain');
    const rupiah = pasted.trim().replace(/^Rp\s*/i, '');
    if (!pasted) return;

    if (/^\d+$/.test(rupiah) || groupedRupiah.test(rupiah)) {
      const inserted = withoutSeparators(rupiah);
      const text = formatted.slice(0, start) + inserted + formatted.slice(end);
      if (digitsOnly.test(value) || digitsOnly.test(text) || groupedRupiah.test(text)) {
        applyDigits(input, text, start + inserted.length);
        return;
      }
      commit(input, text, start + inserted.length);
      return;
    }

    // Preserve invalid pasted text so validation can catch decimals or other ambiguous amounts.
    const text = formatted.slice(0, start) + pasted + formatted.slice(end);
    commit(input, text, start + pasted.length);
  }

  return <Input {...props} type="text" inputMode="numeric" value={formatted} onPaste={paste}
    onChange={event => {
      const input = event.currentTarget;
      const text = input.value;
      const caret = input.selectionStart ?? text.length;
      const { inputType = '', data } = event.nativeEvent as InputEvent;
      const deletion = inputType === 'deleteContentBackward' || inputType === 'deleteContentForward'
        ? inputType : '';
      const editingDigits = digitsOnly.test(value) && (/^delete/.test(inputType)
        || (typeof data === 'string' && /^\d+$/.test(data)));
      if (digitsOnly.test(text) || groupedRupiah.test(text) || (editingDigits && /^[\d.]*$/.test(text))) {
        applyDigits(input, text, caret, deletion);
      } else {
        commit(input, text, caret);
      }
    }} />;
}
