// Shared controls (DESIGN §2.4). Colors come from the theme tokens, so dark mode needs no variants.
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-green text-white border-green',
  secondary: 'bg-surface text-ink border-line',
  quiet: 'bg-transparent text-green-text border-transparent',
  danger: 'bg-surface text-orange-ink border-line'
};

export function Button({ variant = 'secondary', block, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; block?: boolean }) {
  return (
    <button
      type="button"
      {...p}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-[15px] font-semibold disabled:opacity-50 ${VARIANT[variant]} ${block ? 'h-[50px] w-full' : ''} ${className}`}
    />
  );
}

/** Tap-to-select chip (aria-pressed). */
export function Chip({ selected, onToggle, children }: { selected: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={`min-h-11 rounded-full border px-3.5 text-sm font-medium ${selected ? 'border-green bg-green-tint text-green-ink' : 'border-control bg-surface text-ink'}`}
    >
      {selected && <span aria-hidden className="mr-1">✓</span>}
      {children}
    </button>
  );
}

/** On/off setting: 48 × 28 track, role="switch". */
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
        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${checked ? 'border-green bg-green' : 'border-control bg-line'}`}
      >
        <span className={`absolute top-0.5 h-[22px] w-[22px] rounded-full bg-white shadow transition-[left] ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

export function SegmentedControl<T extends string>({ value, options, onChange, label, size = 'md' }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-line bg-bg p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`${size === 'sm' ? 'min-h-9 px-2.5 text-[13px]' : 'min-h-10 px-3 text-sm'} rounded-[10px] font-semibold ${value === o.value ? 'bg-surface text-ink shadow-sm ring-1 ring-inset ring-control' : 'text-muted'}`}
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
      className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[90dvh] w-full max-w-[480px] overflow-hidden rounded-t-[22px] border border-line bg-surface p-0 text-ink backdrop:bg-black/40"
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

export function Banner({ tone = 'blue', title, children, action }: { tone?: 'blue' | 'orange' | 'green'; title: string; children?: ReactNode; action?: ReactNode }) {
  const tones = { blue: 'bg-blue-tint text-blue-ink', orange: 'bg-orange-tint text-orange-ink', green: 'bg-green-wash text-green-ink' };
  return (
    <section role="status" className={`flex items-center justify-between gap-3 rounded-[14px] px-4 py-3 ${tones[tone]}`}>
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
      <input id={id} {...p} className="min-h-11 rounded-xl border border-control bg-surface px-3 text-[16px] text-ink placeholder:text-muted" />
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[14px] border border-line bg-surface ${className}`}>{children}</div>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="m-0 mb-2 mt-5 text-xs font-bold uppercase tracking-[0.06em] text-muted">{children}</h2>;
}

export function TextArea({ label, hint, rows = 5, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-semibold text-muted">{label}</label>
      {hint && <span id={hintId} className="text-[12px] text-muted">{hint}</span>}
      <textarea id={id} rows={rows} aria-describedby={hint ? hintId : undefined} {...p}
        className="rounded-xl border border-control bg-surface px-3 py-2.5 text-[16px] leading-relaxed text-ink placeholder:text-muted" />
    </div>
  );
}

/** Small read-only label. green = yours/good, orange = needs attention, blue = information, plain = neutral fact. */
export function Tag({ tone = 'plain', children }: { tone?: 'plain' | 'green' | 'orange' | 'blue'; children: ReactNode }) {
  const tones = {
    plain: 'border border-line bg-surface text-muted',
    green: 'bg-green-tint text-green-ink',
    orange: 'bg-orange-tint text-orange-ink',
    blue: 'bg-blue-tint text-blue-ink'
  };
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${tones[tone]}`}>{children}</span>;
}
