import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { PreviewController, PreviewIssue } from '../../controller';
import { Button } from '../../../m2/ui';
import { money } from '../../presentation';

export type MutationResult<T, E extends PreviewIssue = PreviewIssue> = { ok: true; value: T } | { ok: false; error: E };
export type ConnectedControls = {
  blocked: boolean;
  syntheticFreeInput?: boolean;
  notice: ReactNode;
  panel: ReactNode;
  commit<T, E extends PreviewIssue>(mutate: (candidate: PreviewController) => MutationResult<T, E>, onSaved: (value: T) => void,
    onIssue: (issue: E) => void): Promise<void>;
};

// Keep sandbox and non-connected preview compilation free of runtime connection setup.
export const ConnectedContext = import.meta.env.MODE === 'connected-alpha'
  ? createContext<ConnectedControls | undefined>(undefined) : undefined;
export const useConnected = () => useContext(ConnectedContext!);

export function AmountPresets({ label, values, onChoose, disabled }: {
  label: string; values: readonly string[]; onChoose: (value: string) => void; disabled: boolean;
}) {
  return <fieldset disabled={disabled}>
    <legend>{label}</legend>
    <div className="segments">
      {values.map(value => <Button key={value} onClick={() => onChoose(value)}>{money(value)}</Button>)}
    </div>
  </fieldset>;
}
