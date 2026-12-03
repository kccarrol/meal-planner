import type { ReactNode } from 'react';

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-[14px] border border-line bg-surface p-5">
      <h2 className="m-0 font-display text-lg font-semibold">{title}</h2>
      <div className="text-sm leading-relaxed text-muted">{children}</div>
    </section>
  );
}
