// First-run setup: 4 steps (DESIGN §1a rule 8).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banner, Button, Card, Chip, SectionTitle, SegmentedControl, Switch, TextField, useBusy } from '../components/ui';
import { db } from '../data/db';
import { searchIngredients, todayISO, useIngredients } from '../data/hooks';
import type { Allergen, Weekday } from '../data/schema';
import { ALLERGEN_LABEL, completeSetup, DEFAULT_ANSWERS, HAVE_GROUPS, type SetupAnswers } from '../data/setup';

const STEPS = ["Who's eating", 'Allergies & foods to avoid', 'Shopping', 'What do you already have?'];
const DAYS: { value: Weekday; label: string }[] = [
  { value: 'sat', label: 'Sat' }, { value: 'sun', label: 'Sun' }, { value: 'mon', label: 'Mon' }, { value: 'tue', label: 'Tue' },
  { value: 'wed', label: 'Wed' }, { value: 'thu', label: 'Thu' }, { value: 'fri', label: 'Fri' }
];
const AGES = Array.from({ length: 18 }, (_, i) => i);

export function SetupScreen() {
  const [step, setStep] = useState(0);
  const [a, setA] = useState<SetupAnswers>(DEFAULT_ANSWERS);
  const { busy: saving, error, run } = useBusy();
  const nav = useNavigate();
  const set = (p: Partial<SetupAnswers>) => setA((x) => ({ ...x, ...p }));
  const last = step === STEPS.length - 1;

  const finish = () => run('Saving', async () => {
    await completeSetup(db, a, todayISO());
    nav('/pantry', { replace: true });
  });

  return (
    <div className="flex min-h-full flex-col">
      <header className="mb-4 flex flex-col gap-1">
        <span className="text-[13px] font-medium text-muted">Set up · step {step + 1} of {STEPS.length}</span>
        <h1 className="m-0 font-display text-[28px] font-bold leading-tight">{STEPS[step]}</h1>
        <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden>
          {STEPS.map((s, i) => <span key={s} className={`h-1.5 rounded-full ${i <= step ? 'bg-brand' : 'bg-line'}`} />)}
        </div>
      </header>

      <div className="flex-1">
        {step === 0 && <WhoStep a={a} set={set} />}
        {step === 1 && <AllergyStep a={a} set={set} />}
        {step === 2 && <ShoppingStep a={a} set={set} />}
        {step === 3 && <HaveStep a={a} set={set} />}
      </div>

      {error && <div className="mt-4"><Banner tone="orange" title="Setup couldn’t be saved">{error}</Banner></div>}
      <div className="sticky bottom-0 mt-6 flex gap-3 bg-bg pb-2 pt-3">
        {step > 0 && <Button onClick={() => setStep(step - 1)} className="h-[50px] px-5">Back</Button>}
        <Button variant="primary" block disabled={!!saving} onClick={() => (last ? void finish() : setStep(step + 1))}>
          {last ? (saving ? 'Saving…' : 'Finish setup') : 'Next'}
        </Button>
      </div>
    </div>
  );
}

type StepProps = { a: SetupAnswers; set: (p: Partial<SetupAnswers>) => void };

function WhoStep({ a, set }: StepProps) {
  const planned = a.kids.some((k) => k.includeInPlans);
  return (
    <>
      <p className="mt-0 text-[15px] text-muted">Calorie amounts start at sensible defaults; you can change them later in Settings.</p>
      <SectionTitle>Adults</SectionTitle>
      <Card className="divide-y divide-line-soft">
        {a.adults.map((ad, i) => (
          <div key={i} className="px-3.5 py-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Adult {i + 1}</span>
              {a.adults.length > 1 && <Button variant="quiet" onClick={() => set({ adults: a.adults.filter((_, j) => j !== i) })}>Remove</Button>}
            </div>
            <Switch label="Breastfeeding" hint="Adds about 400 calories a day" checked={ad.breastfeeding}
              onChange={(v) => set({ adults: a.adults.map((x, j) => (j === i ? { breastfeeding: v } : x)) })} />
          </div>
        ))}
      </Card>
      {a.adults.length < 4 && <Button variant="quiet" className="mt-1" onClick={() => set({ adults: [...a.adults, { breastfeeding: false }] })}>+ Add an adult</Button>}

      <SectionTitle>Children</SectionTitle>
      {a.kids.length > 0 && (
        <Card className="divide-y divide-line-soft">
          {a.kids.map((k, i) => (
            <div key={i} className="flex flex-col gap-1 px-3.5 py-2">
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 font-semibold">
                  Child {i + 1}, age
                  <select value={k.ageYears} aria-label={`Child ${i + 1} age`}
                    onChange={(e) => set({ kids: a.kids.map((x, j) => (j === i ? { ageYears: Number(e.target.value), includeInPlans: Number(e.target.value) >= 1 } : x)) })}
                    className="min-h-11 rounded-2xl border border-control bg-surface px-2 text-[16px] text-ink">
                    {AGES.map((n) => <option key={n} value={n}>{n === 0 ? 'under 1' : n}</option>)}
                  </select>
                </label>
                <Button variant="quiet" onClick={() => set({ kids: a.kids.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
              <Switch label="Eats our planned meals" hint={k.ageYears < 1 ? 'Babies on milk usually don’t' : undefined} checked={k.includeInPlans}
                onChange={(v) => set({ kids: a.kids.map((x, j) => (j === i ? { ...x, includeInPlans: v } : x)) })} />
            </div>
          ))}
        </Card>
      )}
      <Button variant="quiet" className="mt-1" onClick={() => set({ kids: [...a.kids, { ageYears: 2, includeInPlans: true }] })}>+ Add a child</Button>
      {planned && (
        <Card className="mt-3 px-3.5 py-1">
          <Switch label="Packed daycare lunch on weekdays" hint="Always nut-free and easy to pack" checked={a.daycareLunches} onChange={(v) => set({ daycareLunches: v })} />
        </Card>
      )}
    </>
  );
}

function AllergyStep({ a, set }: StepProps) {
  const ings = useIngredients();
  const [q, setQ] = useState('');
  const hits = ings ? searchIngredients(q, ings.list).filter((i) => !a.avoidIngredientIds.includes(i.id)) : [];
  const toggle = (x: Allergen) => set({ allergies: a.allergies.includes(x) ? a.allergies.filter((y) => y !== x) : [...a.allergies, x] });
  return (
    <>
      <p className="mt-0 text-[15px] text-muted">Recipes with these are never planned. Daycare lunches are always nut-free.</p>
      <SectionTitle>Allergies</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(ALLERGEN_LABEL) as Allergen[]).map((x) => (
          <Chip key={x} selected={a.allergies.includes(x)} onToggle={() => toggle(x)}>{ALLERGEN_LABEL[x]}</Chip>
        ))}
      </div>
      <SectionTitle>Foods you’d rather avoid</SectionTitle>
      <TextField label="Search foods" placeholder="e.g. mushrooms" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && (
        <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
          {hits.map((i) => (
            <li key={i.id}>
              <Button className="w-full justify-start" onClick={() => { set({ avoidIngredientIds: [...a.avoidIngredientIds, i.id] }); setQ(''); }}>+ {i.name}</Button>
            </li>
          ))}
        </ul>
      )}
      {a.avoidIngredientIds.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {a.avoidIngredientIds.map((id) => (
            <Chip key={id} selected onToggle={() => set({ avoidIngredientIds: a.avoidIngredientIds.filter((x) => x !== id) })}>
              {ings?.byId.get(id)?.name ?? id}
            </Chip>
          ))}
        </div>
      )}
    </>
  );
}

function ShoppingStep({ a, set }: StepProps) {
  return (
    <>
      <p className="mb-4 mt-0 text-[15px] text-muted">Start with one store. You can add more later; the app only suggests a second store when it saves at least $5.</p>
      <TextField label="Where do you usually shop?" placeholder="e.g. Aldi" value={a.storeName} onChange={(e) => set({ storeName: e.target.value })} />
      <SectionTitle>Shopping day</SectionTitle>
      <p className="mb-2 mt-0 text-[13px] text-muted">Each week's plan starts on this day.</p>
      <div className="overflow-x-auto"><SegmentedControl label="Shopping day" size="sm" value={a.shoppingDay} options={DAYS} onChange={(v) => set({ shoppingDay: v })} /></div>
      <div className="mt-3">
        <SegmentedControl label="Time of day" value={a.shoppingTime}
          options={[{ value: 'morning', label: 'Morning' }, { value: 'afternoon', label: 'Afternoon' }]} onChange={(v) => set({ shoppingTime: v })} />
      </div>
    </>
  );
}

function HaveStep({ a, set }: StepProps) {
  const ings = useIngredients();
  const toggle = (id: string) => set({ have: a.have.includes(id) ? a.have.filter((x) => x !== id) : [...a.have, id] });
  return (
    <>
      <p className="mt-0 text-[15px] text-muted">Tap what's in your kitchen now. Rough is fine: amounts and dates are estimated, and you can fix them in Pantry.</p>
      {HAVE_GROUPS.map((g) => (
        <section key={g.title}>
          <SectionTitle>{g.title}</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {g.ids.map((id) => (
              <Chip key={id} selected={a.have.includes(id)} onToggle={() => toggle(id)}>{ings?.byId.get(id)?.name ?? '…'}</Chip>
            ))}
          </div>
        </section>
      ))}
      <p className="mt-4 text-[13px] text-muted">{a.have.length} ticked. Add anything else from the Pantry screen.</p>
    </>
  );
}
