// Shared controls. Colors come from the theme in styles.css, so dark mode needs no extra classes.
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-brand text-on-brand border-brand shadow-hero',
  secondary: 'bg-surface text-ink border-line shadow-card',
  quiet: 'bg-transparent text-brand-text border-transparent',
  danger: 'bg-surface text-orange-ink border-line'
};
const buttonClass = (variant: Variant, block?: boolean) =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-5 text-[15px] font-semibold no-underline transition-colors disabled:opacity-50 ${VARIANT[variant]} ${block ? 'h-[50px] w-full' : ''}`;

export function Button({ variant = 'secondary', block, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; block?: boolean }) {
  return <button type="button" {...p} className={`${buttonClass(variant, block)} ${className}`} />;
}

export function LinkButton({ variant = 'secondary', block, className = '', ...p }: LinkProps & { variant?: Variant; block?: boolean }) {
  return <Link {...p} className={`${buttonClass(variant, block)} ${className}`} />;
}

/** A screen's title, with room for a button on the right. */
export function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-4 flex min-h-11 items-center justify-between gap-3">
      <h1 className="m-0 font-display text-[28px] font-bold">{title}</h1>
      <div className="flex items-center gap-1">{children}</div>
    </header>
  );
}

/** The actions docked above the tabs; the page fades out behind them. */
export function StickyBar({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none sticky bottom-0 z-10 -mx-5 -mb-6 mt-4 bg-linear-to-t from-bg from-60% to-bg/0 px-5 pb-3 pt-9">
      <div className="pointer-events-auto flex gap-2">{children}</div>
    </div>
  );
}

export function Chip({ selected, onToggle, children }: { selected: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onToggle}
      className={`min-h-11 rounded-full border px-3.5 text-sm font-medium ${selected ? 'border-brand-edge bg-brand text-on-brand' : 'border-line bg-surface text-ink shadow-card'}`}>
      {selected && <span aria-hidden className="mr-1">✓</span>}
      {children}
    </button>
  );
}

/** Bottom sheet on the native <dialog>: focus stays inside, Escape and the backdrop close it. */
export function BottomSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[85dvh] w-full max-w-[480px] overflow-hidden rounded-t-[28px] border border-line bg-surface p-0 text-ink backdrop:bg-black/40">
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
            <h2 id={titleId} className="m-0 font-display text-xl font-semibold">{title}</h2>
            <Button variant="quiet" onClick={onClose}>Close</Button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-[calc(16px+env(safe-area-inset-bottom))]">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function TextField({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted">{label}</label>
      <input id={id} {...p} className="min-h-11 rounded-2xl border border-control bg-surface px-4 text-[16px] text-ink placeholder:text-muted" />
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </div>
  );
}

export function TextArea({ label, hint, rows = 5, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted">{label}</label>
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
      <textarea id={id} rows={rows} {...p}
        className="rounded-2xl border border-control bg-surface px-4 py-2.5 text-[16px] leading-relaxed text-ink placeholder:text-muted" />
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border border-line bg-surface shadow-card ${className}`}>{children}</div>;
}

export function SectionTitle({ children, className = 'mb-2 mt-5' }: { children: ReactNode; className?: string }) {
  return <h2 className={`m-0 text-xs font-bold uppercase tracking-[0.06em] text-muted ${className}`}>{children}</h2>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-3 px-6 py-8 text-center">
      <p className="m-0 font-display text-lg font-semibold">{title}</p>
      {children}
    </Card>
  );
}
