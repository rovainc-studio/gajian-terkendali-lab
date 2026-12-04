import { useState } from 'react';
import type { ComponentProps } from 'react';
import { parseIdr } from '../engineering/m3_1-native/money';
import { Button } from '../src/m2/ui';
import { CurrencyInput } from '../src/native-preview/CurrencyInput';
import { normalizeMinus, normalizeRupiahInput } from '../src/native-preview/rupiah-input';

type Props = Omit<ComponentProps<typeof CurrencyInput>, 'pattern' | 'maxLength'>;

export function RupiahInput({ value, onValueChange, signed, error, label, onKeyDown, ...props }: Props) {
  const negative = signed && value.startsWith('-');
  const magnitude = negative ? value.slice(1) : value;
  const checked = parseIdr(value, signed ? 'signed' : 'nonnegative');
  const currencyError = value && !(signed && value === '-') && !checked.ok
    ? checked.error.code === 'overflow' ? 'Nominal melampaui batas rupiah.' : 'Masukkan rupiah bulat tanpa pecahan.'
    : undefined;

  function change(next: string) {
    if (signed) {
      // The shared keypad edits the magnitude. Accept a leading sign when pasting a whole value.
      const pasted = normalizeRupiahInput(normalizeMinus(next.trim()).replace(/^(-?)Rp\s*/i, '$1'));
      if (/^-\d+$/.test(pasted)) {
        onValueChange(pasted);
        return;
      }
      if (negative) {
        onValueChange('-' + next);
        return;
      }
    }
    onValueChange(next);
  }

  function toggleSign() {
    onValueChange(negative ? magnitude : value === '0' ? '-' : '-' + value);
  }

  const canChangeSign = !props.disabled && !props.readOnly && /^\d*$/.test(magnitude);
  const input = <CurrencyInput {...props} label={label} value={magnitude} error={error ?? currencyError}
    pattern={currencyError ? '(?!)' : '[0-9]+|[0-9]{1,3}(?:[.][0-9]{3})+'} onValueChange={change}
    onKeyDown={event => {
      onKeyDown?.(event);
      if (signed && canChangeSign && !event.defaultPrevented && event.key === '-') {
        event.preventDefault();
        toggleSign();
      }
    }}
    onPasteCapture={props.readOnly ? event => {
      event.preventDefault();
      event.stopPropagation();
    } : props.onPasteCapture} />;

  // A numeric iPhone keyboard does not include a minus key.
  return signed ? <div className="rupiah-signed">
    {input}
    <Button variant="quiet" disabled={!canChangeSign} aria-label={label + ' · Negatif'}
      aria-pressed={!!negative} onClick={toggleSign}>− Negatif</Button>
  </div> : input;
}

export function RupiahField({ defaultValue = '', name, ...props }:
Omit<Props, 'value' | 'onValueChange' | 'name'> & { defaultValue?: string; name: string }) {
  const [value, setValue] = useState(defaultValue);
  return <>
    <RupiahInput {...props} value={value} onValueChange={setValue} />
    <input type="hidden" name={name} value={value} disabled={props.disabled} form={props.form} />
  </>;
}
