import { useLayoutEffect, useId, useRef } from 'react';
import type {
  ButtonHTMLAttributes, InputHTMLAttributes, PointerEvent, ReactNode, SelectHTMLAttributes,
} from 'react';

export function Icon({ name }: { name: string }) {
  return <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24">
    <use href={import.meta.env.BASE_URL + 'assets/solar.svg#' + name} />
  </svg>;
}

export function Button({ variant = 'secondary', className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' }) {
  return <button type="button" className={'button ' + variant + ' ' + className} {...props} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'panel ' + className}>{children}</section>;
}

export function Input({ label, error, 'aria-describedby': describedBy, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  label: string; error?: string;
}) {
  const id = useId();
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input {...props} id={id} aria-invalid={error ? true : undefined} aria-describedby={[describedBy, error && id + '-error'].filter(Boolean).join(' ') || undefined} />
    {error && <small className="field-error" id={id + '-error'}>{error}</small>}
  </div>;
}

export function Select({ label, error, children, 'aria-describedby': describedBy, ...props }: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string; error?: string;
}) {
  const id = useId();
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <select {...props} id={id} aria-invalid={error ? true : undefined} aria-describedby={[describedBy, error && id + '-error'].filter(Boolean).join(' ') || undefined}>
      {children}
    </select>
    {error && <small className="field-error" id={id + '-error'}>{error}</small>}
  </div>;
}

export function Dialog({ title, children, onClose, drawer = false, busy = false, open = true, initialFocus, className, closeText, dragToClose }: {
  title: string; children: ReactNode; onClose: () => void; drawer?: boolean; busy?: boolean; open?: boolean; initialFocus?: string; className?: string; closeText?: string;
  dragToClose?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ id: number; start: number }>(undefined);
  const titleId = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current!;
    const opener = document.activeElement;
    const viewport = window.visualViewport;
    let previousHeight = viewport?.height ?? 0;
    function fitViewport() {
      if (!viewport || viewport.scale !== 1) return;
      const bottom = Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop);
      dialog.style.setProperty('--dialog-height', viewport.height + 'px');
      dialog.style.setProperty('--dialog-bottom', bottom + 'px');
      const shrank = viewport.height < previousHeight;
      previousHeight = viewport.height;
      const focused = document.activeElement;
      if (!drawer || !shrank || !(focused instanceof HTMLElement) || !dialog.contains(focused)) return;

      // The keyboard can shrink the visual viewport after the browser has scrolled to the input.
      const field = focused.getBoundingClientRect();
      const sheet = dialog.getBoundingClientRect();
      const toolbar = dialog.querySelector('.product-sheet-toolbar')?.getBoundingClientRect();
      const top = Math.max(toolbar?.bottom ?? sheet.top, viewport.offsetTop) + 8;
      const lower = Math.min(sheet.bottom, viewport.offsetTop + viewport.height) - 8;
      if (field.bottom > lower) dialog.scrollTop += field.bottom - lower;
      else if (field.top < top) dialog.scrollTop -= top - field.top;
    }
    dialog.showModal();
    fitViewport();
    if (initialFocus) dialog.querySelector<HTMLElement>(initialFocus)?.focus({ preventScroll: true });
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    window.addEventListener('resize', fitViewport);
    return () => {
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
      window.removeEventListener('resize', fitViewport);
      dialog.close();
      if (opener instanceof HTMLElement && opener.getClientRects().length) {
        opener.focus({ preventScroll: true });
      } else if (drawer) {
        document.querySelector<HTMLElement>('.page-head h1')?.focus({ preventScroll: true });
      }
    };
  }, [open, drawer, initialFocus]);
  function finishDrag(event: PointerEvent<HTMLDivElement>, completed: boolean) {
    const gesture = drag.current;
    if (gesture?.id !== event.pointerId) return;
    drag.current = undefined;
    const dialog = ref.current;
    dialog?.removeAttribute('data-dragging');
    dialog?.style.removeProperty('--sheet-drag');
    if (completed && !busy && event.clientY - gesture.start >= 72) onClose();
  }
  const heading = <div className="modal-head">
    <h2 id={titleId}>{title}</h2>
    <Button variant="quiet" aria-label="Tutup" disabled={busy} onClick={onClose}>
      {closeText ?? <Icon name="close-circle-bold-duotone" />}
    </Button>
  </div>;
  return <dialog ref={ref} className={[drawer ? 'modal drawer' : 'modal', className].filter(Boolean).join(' ')} aria-labelledby={titleId} inert={!open}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    {drawer && dragToClose ? <div className="product-sheet-toolbar"><div className="product-sheet-grip" aria-hidden="true"
      onPointerDown={event => {
        if (busy || !event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, start: event.clientY };
        ref.current?.setAttribute('data-dragging', 'true');
      }}
      onPointerMove={event => {
        if (drag.current?.id !== event.pointerId || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        ref.current?.style.setProperty('--sheet-drag', Math.max(0, event.clientY - drag.current.start) + 'px');
      }}
      onPointerUp={event => finishDrag(event, true)} onPointerCancel={event => finishDrag(event, false)}
      onLostPointerCapture={event => finishDrag(event, false)} />{heading}</div> : heading}
    {children}
  </dialog>;
}

const feedbackIcons = {
  processing: 'clock-circle', success: 'check-circle', pending: 'clock-circle',
  validation: 'info-circle', error: 'danger-triangle', conflict: 'danger-triangle', recovery: 'info-circle',
};

export type Tone = keyof typeof feedbackIcons;
export function Feedback({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <div className={'state ' + tone} role={['error', 'conflict', 'validation'].includes(tone) ? 'alert' : 'status'}>
    <Icon name={feedbackIcons[tone] + '-bold-duotone'} /><div>{children}</div>
  </div>;
}

export function Toast({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return <div className="toast">
    <Feedback tone="success">{children}</Feedback>
    <Button variant="quiet" aria-label="Tutup pemberitahuan" onClick={onClose}><Icon name="close-circle-bold-duotone" /></Button>
  </div>;
}

export function Skeleton({ label }: { label: string }) {
  return <div className="skeleton" role="img" aria-label={label}><i /><i /><i /></div>;
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><Icon name="info-circle-bold-duotone" /><h3>{title}</h3><p>{children}</p></div>;
}

export function Chart({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <Card className="chart">
    <h2>{title}</h2><p className="muted">{description}</p>{children}
  </Card>;
}

export function Table({ label, headers, children }: {
  label: string; headers: string[]; children: ReactNode;
}) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
    <table aria-label={label}><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>;
}
