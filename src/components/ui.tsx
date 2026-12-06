// Shared controls (DESIGN §2.4). Colors come from the theme tokens, so dark mode needs no variants.
import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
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

/** A link that looks like a button: for moving to another screen ("Go to the shopping list"). */
export function LinkButton({ variant = 'secondary', block, className = '', ...p }: LinkProps & { variant?: Variant; block?: boolean }) {
  return <Link {...p} className={`${buttonClass(variant, block)} ${className}`} />;
}

/**
 * The actions docked above the tabs. No band or rule: the page fades out behind the buttons, and the bar sits flush on
 * the scroller's bottom edge so nothing peeks through between it and the tabs (-mb-6 swallows the page's pb-6).
 */
export function StickyBar({ status, children }: { status?: string | null; children: ReactNode }) {
  return (
    <div className="pointer-events-none sticky bottom-0 z-10 -mx-5 -mb-6 mt-4 bg-linear-to-t from-bg from-60% to-bg/0 px-5 pb-3 pt-9">
      <div className="pointer-events-auto flex flex-col gap-2">
        {status && (
          <p role="status" className="m-0 flex items-center justify-center gap-2 text-[13px] font-medium text-muted">
            <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-brand-text" />
            {status}…
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

/**
 * Runs one action at a time: `busy` says what's running ("Saving"), and a failure becomes `error` in plain words
 * instead of an unhandled rejection.
 */
export function useBusy() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (what: string, f: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try { await f(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  }, []);
  return { busy, error, run };
}

/** Tap-to-select chip (aria-pressed). */
export function Chip({ selected, onToggle, children }: { selected: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={`min-h-11 rounded-full border px-3.5 text-sm font-medium ${selected ? 'border-brand-edge bg-brand text-on-brand' : 'border-line bg-surface text-ink shadow-card'}`}
    >
      {selected && <span aria-hidden className="mr-1">✓</span>}
      {children}
    </button>
  );
}

/** On/off setting: 48 × 28 track, role="switch". */
/** One choice in a radiogroup of cards (a sheet's options): a bold label, then whatever describes it. */
export function ChoiceCard({ checked, onClick, label, children }: { checked: boolean; onClick: () => void; label: ReactNode; children?: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={checked} onClick={onClick}
      className={`flex flex-col items-start gap-1 rounded-card border px-4 py-3 text-left text-ink ${checked ? 'border-2 border-brand-edge bg-brand-wash' : 'border-line bg-surface shadow-card'}`}>
      <span className="text-[15px] font-semibold">{label}</span>
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <span className="flex flex-col">
        <span className="text-[15px]">{label}</span>
        {hint && <span className="text-[13px] text-muted">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${checked ? 'border-brand-edge bg-brand' : 'border-control bg-line'}`}
      >
        <span className={`absolute top-0.5 h-[22px] w-[22px] rounded-full bg-white shadow transition-[left] ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

/** Pill switch. An option marked `warn` (Low, Out, Didn't) turns orange when selected, so it never reads as "all good" blue. */
export function SegmentedControl<T extends string>({ value, options, onChange, label, size = 'md' }: {
  value: T; options: { value: T; label: string; warn?: boolean }[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-line bg-surface p-1 shadow-card">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`${size === 'sm' ? 'min-h-9 px-2.5 text-[13px]' : 'min-h-10 px-3 text-sm'} rounded-full font-semibold transition-colors ${value === o.value ? (o.warn ? 'bg-orange text-white' : 'bg-brand text-on-brand') : 'text-muted'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Bottom sheet on the native <dialog>: focus stays inside, Escape and the backdrop close it. */
export function BottomSheet({ open, onClose, title, children, footer }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[90dvh] w-full max-w-[480px] overflow-hidden rounded-t-[28px] border border-line bg-surface p-0 text-ink backdrop:bg-black/40"
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
            <h2 id={titleId} className="m-0 font-display text-xl font-semibold">{title}</h2>
            <Button variant="quiet" onClick={onClose}>Close</Button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer && <div className="border-t border-line-soft px-5 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function Banner({ tone = 'info', title, children, action }: { tone?: 'info' | 'orange' | 'brand'; title: string; children?: ReactNode; action?: ReactNode }) {
  const tones = { info: 'bg-info-tint text-info-ink', orange: 'bg-orange-tint text-orange-ink', brand: 'bg-brand-tint text-brand-ink' };
  return (
    <section role="status" className={`flex items-center justify-between gap-3 rounded-card px-4 py-3 ${tones[tone]}`}>
      <div className="flex flex-col gap-0.5">
        <span className="text-[15px] font-semibold">{title}</span>
        {children && <span className="text-[13px]">{children}</span>}
      </div>
      {action}
    </section>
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

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border border-line bg-surface shadow-card ${className}`}>{children}</div>;
}

export function SectionTitle({ children, className = 'mb-2 mt-5' }: { children: ReactNode; className?: string }) {
  return <h2 className={`m-0 text-xs font-bold uppercase tracking-[0.06em] text-muted ${className}`}>{children}</h2>;
}

export function TextArea({ label, hint, rows = 5, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted">{label}</label>
      {hint && <span id={hintId} className="text-[12px] text-muted">{hint}</span>}
      <textarea id={id} rows={rows} aria-describedby={hint ? hintId : undefined} {...p}
        className="rounded-2xl border border-control bg-surface px-4 py-2.5 text-[16px] leading-relaxed text-ink placeholder:text-muted" />
    </div>
  );
}

/** Small read-only label. brand (blue) = yours/good, orange = needs attention, info (violet) = good to know, plain = neutral fact. */
export function Tag({ tone = 'plain', children }: { tone?: 'plain' | 'brand' | 'orange' | 'info'; children: ReactNode }) {
  const tones = {
    plain: 'border border-line bg-surface text-muted',
    brand: 'bg-brand-tint text-brand-ink',
    orange: 'bg-orange-tint text-orange-ink',
    info: 'bg-info-tint text-info-ink'
  };
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${tones[tone]}`}>{children}</span>;
}

/** Donut showing how far along something is (decorative: the words beside it say the same). */
export function ProgressRing({ value, size = 64 }: { value: number; size?: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <span aria-hidden className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 64 64" className="-rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" className="stroke-brand-tint" />
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-brand-edge transition-[stroke-dashoffset]"
          strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ opacity: v > 0 ? 1 : 0 }} />
      </svg>
      <span className="absolute font-display text-[15px] font-bold tabular-nums">{Math.round(v * 100)}%</span>
    </span>
  );
}

/** A labeled count with − and + buttons, e.g. guests or how many dinners to plan. */
export function Stepper({ label, hint, value, min = 0, max, onChange, testId }: {
  label: string; hint?: string; value: number; min?: number; max: number; onChange: (v: number) => void; testId?: string;
}) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 px-3.5 py-2">
      <span className="flex flex-col">
        <span className="text-[15px]">{label}</span>
        {hint && <span className="text-[13px] text-muted">{hint}</span>}
      </span>
      <span className="flex items-center gap-2">
        <Button aria-label={`Fewer ${label.toLowerCase()}`} className="!h-11 !w-11 !px-0" disabled={value <= min} onClick={() => onChange(value - 1)}>−</Button>
        <span className="w-6 text-center font-display text-lg font-semibold tabular-nums" data-testid={testId}>{value}</span>
        <Button aria-label={`More ${label.toLowerCase()}`} className="!h-11 !w-11 !px-0" disabled={value >= max} onClick={() => onChange(value + 1)}>+</Button>
      </span>
    </div>
  );
}
