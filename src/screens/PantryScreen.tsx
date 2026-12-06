import { useState, type FormEvent } from 'react';
import { Button, Card, Header } from '../components/ui';
import { TrashIcon } from '../components/icons';
import { db, newId, usePantry } from '../db';

export function PantryScreen() {
  const pantry = usePantry();
  const [text, setText] = useState('');
  if (!pantry) return null;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const have = new Set(pantry.map((p) => p.name.toLowerCase()));
    // "rice, eggs, milk" adds three things.
    const names = [...new Set(text.split(',').map((s) => s.trim()).filter((s) => s && !have.has(s.toLowerCase())))];
    await db.pantry.bulkAdd(names.map((name) => ({ id: newId(), name })));
    setText('');
  };

  return (
    <>
      <Header title="Pantry" />
      <p className="m-0 mb-3 text-[15px] text-muted">What you have at home. The plan favors recipes that use these, and they're left off the shopping list.</p>
      <form onSubmit={(e) => void add(e)} className="mb-4 flex gap-2">
        <input aria-label="Add to pantry" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. rice, eggs, milk"
          className="min-h-11 flex-1 rounded-2xl border border-control bg-surface px-4 text-[16px] text-ink placeholder:text-muted" />
        <Button type="submit" variant="primary">Add</Button>
      </form>
      {pantry.length === 0 ? (
        <p className="m-0 text-[15px] text-muted">Nothing here yet.</p>
      ) : (
        <Card className="px-2">
          <ul className="m-0 list-none p-0">
            {pantry.map((p) => (
              <li key={p.id} className="flex min-h-12 items-center border-t border-line-soft pl-2 first:border-t-0">
                <span className="flex-1 text-[15px] first-letter:uppercase">{p.name}</span>
                <button type="button" aria-label={`Remove ${p.name}`} onClick={() => void db.pantry.delete(p.id)}
                  className="flex h-11 w-11 items-center justify-center border-0 bg-transparent text-muted"><TrashIcon /></button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
