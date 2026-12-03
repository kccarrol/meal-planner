import type { ReactNode } from 'react';

export function ScreenHeader({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <header className="mb-4 flex items-start justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        {eyebrow && <span className="text-[13px] font-medium text-muted">{eyebrow}</span>}
        <h1 className="m-0 font-display text-[30px] font-bold leading-tight">{title}</h1>
      </div>
      {action}
    </header>
  );
}
