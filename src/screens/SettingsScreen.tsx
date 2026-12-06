import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Chip, Header, SectionTitle, TextField } from '../components/ui';
import { exportBackup, importBackup, saveSettings, useSettings } from '../db';
import { todayISO } from '../dates';
import { MEAL_LABEL, MEALS } from '../types';

export function SettingsScreen() {
  const settings = useSettings();
  const navigate = useNavigate();
  const file = useRef<HTMLInputElement>(null);
  const [avoid, setAvoid] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  if (!settings) return null;

  const backup = async () => {
    const url = URL.createObjectURL(new Blob([await exportBackup()], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `meal-planner-${todayISO()}.json` });
    a.click();
    URL.revokeObjectURL(url);
  };
  const restore = async (f: File | undefined) => {
    if (!f || !confirm('Replace everything in the app with this backup?')) return;
    try { await importBackup(await f.text()); setMessage('Backup restored.'); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <>
      <Button variant="quiet" className="-ml-5 mb-1" onClick={() => navigate(-1)}>‹ Back</Button>
      <Header title="Settings" />
      <p className="m-0 text-[14px] text-muted">Changes apply the next time you shuffle or start a plan.</p>

      <SectionTitle>People eating</SectionTitle>
      <Card className="flex items-center justify-between px-4 py-2">
        <span className="text-[15px]">Recipes are scaled for</span>
        <div className="flex items-center gap-2">
          <Button aria-label="Fewer people" disabled={settings.people <= 1} onClick={() => void saveSettings({ ...settings, people: settings.people - 1 })}>−</Button>
          <span aria-live="polite" className="w-8 text-center text-lg font-semibold">{settings.people}</span>
          <Button aria-label="More people" onClick={() => void saveSettings({ ...settings, people: settings.people + 1 })}>+</Button>
        </div>
      </Card>

      <SectionTitle>Meals to plan</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {MEALS.map((m) => {
          const on = settings.meals.includes(m);
          return (
            <Chip key={m} selected={on} onToggle={() => {
              const meals = on ? settings.meals.filter((x) => x !== m) : [...settings.meals, m];
              if (meals.length) void saveSettings({ ...settings, meals });
            }}>{MEAL_LABEL[m]}</Chip>
          );
        })}
      </div>

      <SectionTitle>Foods to avoid</SectionTitle>
      <TextField label="Never plan recipes with" hint="Separate with commas, e.g. peanut, mushroom" value={avoid ?? settings.avoid.join(', ')}
        onChange={(e) => setAvoid(e.target.value)}
        onBlur={() => { if (avoid !== null) void saveSettings({ ...settings, avoid: avoid.split(',').map((s) => s.trim()).filter(Boolean) }); setAvoid(null); }} />

      <SectionTitle>Backup</SectionTitle>
      <p className="m-0 mb-2 text-[14px] text-muted">Everything is stored on this device only. Save a backup file now and then.</p>
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => void backup()}>Save backup</Button>
        <Button className="flex-1" onClick={() => file.current?.click()}>Restore</Button>
      </div>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = ''; }} />
      {message && <p role="status" className="mt-2 text-[14px]">{message}</p>}
    </>
  );
}
