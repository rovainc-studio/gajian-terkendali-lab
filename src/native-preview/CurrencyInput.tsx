import type { ClipboardEvent, ComponentProps } from 'react';
import { Input } from '../m2/ui';
import { normalizeMinus, normalizeRupiahInput, ungroup } from './rupiah-input';

const unsigned = /^\d*$/;
const signedInteger = /^-?\d*$/;

function format(value: string) {
  const sign = value.startsWith('-') ? '-' : '';
  const digits = value.slice(sign.length);
  const firstGroup = digits.length % 3 || 3;
  return sign + digits.slice(0, firstGroup) + digits.slice(firstGroup).replace(/\d{3}/g, '.$&');
}

// Find the text introduced by this edit even on browsers that omit InputEvent.data.
function insertedText(previous: string, next: string) {
  let start = 0;
  while (start < Math.min(previous.length, next.length) && previous[start] === next[start]) start++;
  let sharedEnd = 0;
  while (sharedEnd < Math.min(previous.length, next.length) - start &&
    previous[previous.length - 1 - sharedEnd] === next[next.length - 1 - sharedEnd]) sharedEnd++;
  return next.slice(start, next.length - sharedEnd);
}

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'defaultValue' | 'onChange' | 'onPaste' | 'type' | 'inputMode'> & {
  value: string;
  onValueChange: (value: string) => void;
  signed?: boolean;
};

export function CurrencyInput({ value, signed = false, onValueChange, ...props }: Props) {
  const editable = signed ? signedInteger : unsigned;
  const display = editable.test(value) ? format(value) : value;

  function commit(input: HTMLInputElement, next: string, caret: number, shown = next) {
    if (input.value !== shown) input.value = shown;
    input.setSelectionRange(caret, caret);
    onValueChange(next);
  }

  function regroup(input: HTMLInputElement, text: string, caret: number, direction?: string) {
    let next = ungroup(text);
    let ordinal = ungroup(text.slice(0, caret)).length;
    let afterDot = text[caret - 1] === '.';
    // Backspace/Delete on a generated dot removes the adjacent digit, never the sign.
    if (next === value && text.length < display.length && direction) {
      const index = ordinal - (direction === 'deleteContentBackward' ? 1 : 0);
      if (/\d/.test(next[index] ?? '')) {
        next = next.slice(0, index) + next.slice(index + 1);
        ordinal = index;
        afterDot = false;
      }
    }
    const shown = format(next);
    let cursor = 0;
    while (ordinal > 0 && cursor < shown.length) {
      if (shown[cursor++] !== '.') ordinal--;
    }
    if (afterDot && shown[cursor] === '.') cursor++;
    commit(input, next, cursor, shown);
  }

  function paste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    if (import.meta.env.MODE === 'connected-alpha' && props.readOnly) return;
    const input = event.currentTarget;
    const start = input.selectionStart ?? display.length;
    const end = input.selectionEnd ?? start;
    const pasted = event.clipboardData.getData('text/plain');
    if (!pasted) return;
    const token = normalizeMinus(pasted.trim()).replace(/^(-?)Rp\s*/i, '$1');
    const inserted = normalizeRupiahInput(token);
    if (editable.test(inserted) && /\d/.test(inserted)) {
      // Remove separators inherited from the previous valid display before inserting the paste.
      const before = editable.test(value) ? ungroup(display.slice(0, start)) : display.slice(0, start);
      const after = editable.test(value) ? ungroup(display.slice(end)) : display.slice(end);
      const next = before + inserted + after;
      if (editable.test(next)) {
        regroup(input, next, before.length + inserted.length);
        return;
      }
    }
    // Leave fractional or otherwise invalid text visible for correction and engine validation.
    commit(input, display.slice(0, start) + pasted + display.slice(end), start + pasted.length);
  }

  return <Input {...props} type="text" inputMode={signed ? 'text' : 'numeric'} autoComplete="off" value={display}
    onPaste={paste} onChange={event => {
      const input = event.currentTarget;
      const text = signed ? normalizeMinus(input.value) : input.value;
      const caret = input.selectionStart ?? text.length;
      const { inputType } = event.nativeEvent as InputEvent;
      const direction = inputType === 'deleteContentBackward' || inputType === 'deleteContentForward' ? inputType : undefined;
      const normalized = normalizeRupiahInput(text);
      const editsDigits = editable.test(value) && editable.test(ungroup(text)) &&
        editable.test(insertedText(display, text));
      if (editable.test(normalized) || editsDigits) regroup(input, text, caret, direction);
      else commit(input, text, caret);
    }} />;
}
