import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { ScreenHeader } from '../components/ScreenHeader';
import { BottomSheet, Button, SectionTitle, Switch, TextField } from '../components/ui';
import { setRating } from '../data/recipes';
import { updateHouseRules, updateSettings, withIngredientCap } from '../data/settings';
import { db } from '../data/db';
import { backupFileName, BackupError, exportBackup, markBackedUp, parseBackup, restoreBackup, type Backup } from '../data/backup';
import { todayISO, useSettings } from '../data/hooks';
import { getPersistenceState, type PersistenceState } from '../data/persistence';
import { daysBetween } from '../domain/dates';
import type { CountedMeal } from '../data/schema';
import { WEEK_DAYS } from '../planner/weekPrefs';
import { MealCountRows, stepCount } from './plan/MealCounts';

const persistenceText: Record<PersistenceState, string> = {
  persisted: 'Protected: the browser won’t clear your data.',
  'not-persisted': 'Not protected yet. Add the app to your home screen, and keep regular backups.',
  unsupported: 'This browser can’t protect storage. Keep regular backups.'
};

export function SettingsScreen() {
  const meta = useLiveQuery(() => db.meta.get('meta'));
  const [persistence, setPersistence] = useState<PersistenceState | null>(null);
  useEffect(() => { void getPersistenceState().then(setPersistence); }, []);

  return (
    <>
      <ScreenHeader title="Settings" />
      <MealsSection />
      <HouseRulesSection />
      <NeverPlanSection />
      <FreezerSection />
      <ImportSection />
      <Section title="Storage">
        <div className="flex flex-col divide-y divide-line-soft rounded-card border border-line bg-surface shadow-card">
          <div className="flex flex-col gap-0.5 px-3.5 py-3">
            <span className="text-[15px] font-semibold">Data on this phone</span>
            <span data-testid="persistence" className="text-[13px] text-muted">{persistence ? persistenceText[persistence] : 'Checking…'}</span>
          </div>
          <div className="flex justify-between px-3.5 py-3 text-sm">
            <span>Database version</span>
            <span data-testid="schema-version" className="font-semibold">{meta ? meta.schemaVersion : '…'}</span>
          </div>
        </div>
      </Section>
      <BackupSection />
      <p className="mt-6 text-xs leading-relaxed text-muted">
        Nutrition and child-safety rules follow general guidance and aren’t medical advice. Check with your pediatrician or doctor, and always read product labels for allergens.
      </p>
    </>
  );
}

const card = 'flex flex-col divide-y divide-line-soft rounded-card border border-line bg-surface shadow-card';

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return <section id={id} className="flex flex-col gap-2"><SectionTitle className="mt-5">{title}</SectionTitle>{children}</section>;
}

const USUAL_MEALS: CountedMeal[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function MealsSection() {
  const settings = useSettings();
  if (!settings) return null;
  return (
    <Section title="Meals to plan">
      <div className={`${card} px-3.5 py-1.5`}>
        <Switch label="Daily smoothie" checked={settings.dailySmoothie}
          hint="Freezer packs made on prep day, blended with milk each morning. Nut-free, so the toddler can share."
          onChange={(v) => void updateSettings(db, (s) => ({ ...s, dailySmoothie: v }))} />
      </div>
      <p className="m-0 mt-1 text-[13px] text-muted">Your usual week: how many of each meal to plan in 7 days. Each new plan starts from these, and you can change them for that week.</p>
      <MealCountRows meals={settings.dailySmoothie ? [...USUAL_MEALS, 'smoothie'] : USUAL_MEALS} counts={settings.usualMealCounts}
        max={WEEK_DAYS} every="Every day" label="Usual meals each week"
        onStep={(m, by) => void updateSettings(db, (s) => ({ ...s, usualMealCounts: stepCount(s.usualMealCounts, m, by, WEEK_DAYS) }))} />
    </Section>
  );
}

/** The household's own planning rules (DESIGN §4a). Kept meals never count against them. */
function HouseRulesSection() {
  const settings = useSettings();
  if (!settings) return null;
  const r = settings.houseRules;
  const tuna = r.ingredientWeeklyCaps.some((c) => c.ingredientId === 'tuna');
  return (
    <Section title="House rules">
      <div className={card}>
        <div className="px-3.5 py-1.5">
          <Switch label="Tuna once a week at most" hint="In any form, lunch or dinner" checked={tuna}
            onChange={(v) => void updateSettings(db, (s) => ({ ...s, houseRules: withIngredientCap(s.houseRules, 'tuna', v ? 1 : null) }))} />
        </div>
        <div className="px-3.5 py-1.5">
          <Switch label="Same protein in 2 dishes a week at most" hint="Across lunches and dinners" checked={r.proteinMaxDishesPerWeek > 0}
            onChange={(v) => void updateHouseRules(db, { proteinMaxDishesPerWeek: v ? 2 : 0 })} />
        </div>
        <div className="px-3.5 py-1.5">
          <Switch label="A vegetable with every dinner" hint="Adds a frozen-veg side when a dinner is light on vegetables" checked={r.vegWithEveryDinner}
            onChange={(v) => void updateHouseRules(db, { vegWithEveryDinner: v })} />
        </div>
        <div className="px-3.5 py-1.5">
          <Switch label="One easy night a week" hint="A weeknight dinner with 20 minutes or less of hands-on time" checked={r.easyNightPerWeek}
            onChange={(v) => void updateHouseRules(db, { easyNightPerWeek: v })} />
        </div>
      </div>
      <p className="m-0 text-[13px] text-muted">Meals you keep in the plan yourself don’t count against these rules.</p>
    </Section>
  );
}

/** Recipes rated “Don’t plan this”, with a way to allow them again. */
function NeverPlanSection() {
  const never = useLiveQuery(async () => {
    const ids = (await db.ratings.toArray()).filter((x) => x.rating === 'dislike').map((x) => x.recipeId);
    const rs = await db.recipes.bulkGet(ids);
    return rs.filter((x) => !!x).map((x) => ({ id: x.id, title: x.title })).sort((a, b) => a.title.localeCompare(b.title));
  });
  return (
    <Section title="Never plan">
      <div className={card}>
        {never?.length ? never.map((x) => (
          <div key={x.id} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2">
            <Link to={`/recipes/${x.id}`} className="text-[15px] text-ink no-underline">{x.title}</Link>
            <Button variant="quiet" className="px-1" onClick={() => void setRating(db, x.id, 'neutral')} aria-label={`Allow ${x.title} again`}>Allow again</Button>
          </div>
        )) : (
          <p className="m-0 px-3.5 py-3 text-[13px] text-muted">{never ? 'Nothing yet. Open a recipe and choose “Don’t plan this” to keep it out of every plan.' : '…'}</p>
        )}
      </div>
    </Section>
  );
}

function FreezerSection() {
  const settings = useSettings();
  if (!settings) return null;
  const on = settings.freezeCookedMeals;
  return (
    <Section title="Freezer">
      <div className={`${card} px-3.5 py-1.5`}>
        <Switch label="Freeze cooked meals" checked={on} onChange={(v) => void updateSettings(db, (s) => ({ ...s, freezeCookedMeals: v }))}
          hint={on
            ? 'Extra portions of freezable dishes can go in the freezer for a later week.'
            : 'Cooked food stays in the fridge and is eaten that week. Only raw food goes in the freezer.'} />
      </div>
    </Section>
  );
}

/** The recipe import helper (REC-3): a small Cloudflare Worker the household runs in its own free account. */
function ImportSection() {
  const settings = useSettings();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ready = !!settings;
  // after the app has put the new page at its top
  useEffect(() => {
    if (!ready || location.hash !== '#import') return;
    const t = setTimeout(() => document.getElementById('import')?.scrollIntoView({ block: 'start' }), 50);
    return () => clearTimeout(t);
  }, [ready]);
  if (!settings) return null;
  const value = url ?? settings.importHelperUrl ?? '';
  const save = (text: string) => {
    setUrl(text);
    const v = text.trim();
    void updateSettings(db, (s) => { const { importHelperUrl: _, ...rest } = s; return v ? { ...rest, importHelperUrl: v } : rest; });
  };
  async function copy() {
    const code = (await import('../../helper/recipe-helper.js?raw')).default;
    await navigator.clipboard.writeText(code);
    setCopied(true);
  }
  return (
    <Section id="import" title="Recipe import">
      <div className={`${card} gap-3 px-3.5 py-3`}>
        <p className="m-0 text-[13px] text-muted">
          Pasting a recipe’s text always works. To import straight from a website, run a tiny free helper in your own Cloudflare account; the app sends it the address and gets back only the recipe.
        </p>
        <ol className="m-0 flex flex-col gap-1 pl-5 text-[13px]">
          <li>Sign up free at cloudflare.com, then go to Workers &amp; Pages → Create → Create Worker.</li>
          <li>Name it (e.g. recipe-helper), Deploy, then Edit code.</li>
          <li>Replace all the code with the helper’s code (button below), and Deploy.</li>
          <li>Copy its address (…workers.dev) into the box below.</li>
        </ol>
        <Button onClick={() => void copy()}>{copied ? '✓ Copied' : 'Copy the helper’s code'}</Button>
        <TextField label="Helper address" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" placeholder="https://recipe-helper.you.workers.dev"
          value={value} onChange={(e) => save(e.target.value)} />
      </div>
    </Section>
  );
}

function lastBackupText(last: string | undefined, today: string): string {
  if (!last) return 'No backup yet.';
  const d = daysBetween(last, today);
  return d <= 0 ? 'Last backup: today.' : d === 1 ? 'Last backup: yesterday.' : `Last backup: ${d} days ago.`;
}

function BackupSection() {
  const settings = useSettings();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const today = todayISO();

  async function doExport() {
    const b = await exportBackup(db);
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = backupFileName(today);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    await markBackedUp(db, today);
    setMessage('Backup saved to your downloads. Keep a copy somewhere safe, like cloud storage or email.');
  }
  async function pick(f: File | undefined) {
    if (!f) return;
    try { setPending(parseBackup(await f.text(), db)); setMessage(null); }
    catch (e) { setMessage(e instanceof BackupError ? e.message : 'That file couldn’t be read.'); }
    if (file.current) file.current.value = '';
  }
  async function confirmRestore() {
    if (!pending) return;
    try { await restoreBackup(db, pending); setMessage('Restored. Everything now matches the backup.'); }
    catch { setMessage('Restore failed, so nothing was changed.'); }
    setPending(null);
  }
  const when = pending ? new Date(pending.exportedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

  return (
    <Section title="Backup">
      <div className="flex flex-col gap-3 rounded-card border border-line bg-surface shadow-card px-3.5 py-3">
        <span data-testid="last-backup" className="text-[15px]">{settings === undefined ? '…' : lastBackupText(settings?.lastBackupAt, today)}</span>
        <span className="text-[13px] text-muted">Everything lives on this phone. A backup file lets you move to a new phone or recover if the browser clears its data.</span>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => void doExport()}>Save a backup</Button>
          <Button onClick={() => file.current?.click()}>Restore…</Button>
          <input ref={file} type="file" accept="application/json,.json" aria-label="Backup file" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
        {message && <p role="status" className="m-0 text-[13px] text-ink">{message}</p>}
      </div>
      <BottomSheet open={!!pending} onClose={() => setPending(null)} title="Restore this backup?"
        footer={<div className="flex gap-3"><Button className="h-[50px]" onClick={() => setPending(null)}>Cancel</Button>
          <Button variant="primary" block onClick={() => void confirmRestore()}>Replace everything</Button></div>}>
        <p className="mt-0 text-[15px]">Everything on this phone will be replaced with the backup from <strong>{when}</strong>
          {pending ? ` (${pending.counts['inventoryLots'] ?? 0} pantry items, ${pending.counts['recipes'] ?? 0} recipes)` : ''}.</p>
        <p className="text-[13px] text-muted">Changes made since that backup will be lost.</p>
      </BottomSheet>
    </Section>
  );
}
