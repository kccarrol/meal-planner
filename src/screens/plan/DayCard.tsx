// One day of the week plan: dinner up top, tap to see every meal, and (on daycare days) a way to change that day's lunches.
import { useState } from 'react';
import { BottomSheet, Button, Card, ChoiceCard, Tag } from '../../components/ui';
import type { ISODate, PlannedMeal, Settings } from '../../data/schema';
import { dayName } from '../../domain/dates';
import type { LunchOverride } from '../../planner/engine';
import { isSettled } from '../../planner/week';
import { fmtDate, OutcomeTag, sentence, slotLabel } from '../mealText';

type UsualLunches = Settings['lunchSchedule'][keyof Settings['lunchSchedule']];

export function DayCard({ date, meals, title, onOpen, defaultOpen, past, override, usual, onLunches }: {
  date: ISODate; meals: PlannedMeal[]; title: (m: PlannedMeal) => string; onOpen: (id: string) => void; defaultOpen: boolean;
  past: boolean; override?: LunchOverride; usual?: UsualLunches;
  /** Missing when the day's lunches can't be changed (a past day, or while re-planning). */
  onLunches?: (l: LunchOverride | null) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [lunchSheet, setLunchSheet] = useState(false);
  const hasDaycare = (usual ?? []).some((g) => g.mode === 'daycare');
  const closed = !!override?.length && override.every((g) => g.group === 'all' && g.mode === 'home');
  const dinner = meals.find((m) => m.slot === 'dinner');
  const others = meals.filter((m) => m !== dinner);
  const day = dayName(date);
  const id = `day-${date}`;
  return (
    <Card>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="flex min-h-16 w-full items-center justify-between gap-3 rounded-[14px] bg-transparent px-4 py-3 text-left text-ink">
        <span className="flex min-w-0 flex-col">
          <span className="text-[13px] font-semibold text-muted">{day} · {fmtDate(date).split(', ')[1]}{past ? ' · done' : ''}{closed ? ' · daycare closed' : ''}</span>
          <span className="text-[16px] font-semibold leading-snug">{dinner ? title(dinner) : 'No dinner planned'}</span>
          {!open && <span className="truncate text-[13px] text-muted">{others.map(title).join(' · ')}</span>}
        </span>
        <span aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
      </button>
      {open && (
        <ul id={id} className="m-0 list-none border-t border-line-soft p-0" aria-label={day}>
          {meals.map((m) => (
            <li key={m.id} className="border-t border-line-soft first:border-t-0">
              <button type="button" onClick={() => onOpen(m.id)} data-testid={`meal-${m.slotKey}`}
                className="flex min-h-14 w-full flex-col items-start gap-0.5 bg-transparent px-4 py-2.5 text-left text-ink">
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-[0.05em] text-muted">{slotLabel(m)}</span>
                  <span className="flex gap-1.5">
                    <OutcomeTag meal={m} />
                    {m.locked && !isSettled(m) && <Tag tone="green">Kept</Tag>}
                    {m.kind === 'leftover' && <Tag tone="blue">Leftovers</Tag>}
                  </span>
                </span>
                <span className="text-[15px] font-semibold leading-snug">{title(m)}</span>
                <span className="text-[13px] text-muted">{sentence(m.explanation)}</span>
              </button>
            </li>
          ))}
          {onLunches && hasDaycare && (
            <li className="border-t border-line-soft px-4 py-2">
              <Button variant="quiet" className="!px-0" onClick={() => setLunchSheet(true)}>Change lunches</Button>
            </li>
          )}
        </ul>
      )}
      <BottomSheet open={lunchSheet} onClose={() => setLunchSheet(false)} title={`${day}’s lunches`}>
        <div role="radiogroup" aria-label="Lunches" className="flex flex-col gap-2 pb-2">
          {[
            { label: 'As usual', hint: 'Packed daycare lunch for the kids; the adults eat at home', value: null, on: !closed },
            { label: 'Daycare closed', hint: 'Everyone has lunch at home together', value: [{ group: 'all', mode: 'home' }] as LunchOverride, on: closed }
          ].map((o) => (
            <ChoiceCard key={o.label} label={o.label} checked={o.on}
              onClick={() => { setLunchSheet(false); if (!o.on) onLunches?.(o.value); }}>
              <span className="text-[13px] text-muted">{o.hint}</span>
            </ChoiceCard>
          ))}
          <p className="m-0 text-[13px] text-muted">Only this day’s lunches (and leftovers made from them) are planned again.</p>
        </div>
      </BottomSheet>
    </Card>
  );
}
