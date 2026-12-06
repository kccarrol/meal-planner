import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Header, LinkButton, SectionTitle } from '../components/ui';
import { PlusIcon } from '../components/icons';
import { useRecipes } from '../db';
import { MEAL_LABEL, MEALS } from '../types';

export function RecipesScreen() {
  const recipes = useRecipes();
  const [q, setQ] = useState('');
  if (!recipes) return null;
  const found = recipes.filter((r) => r.title.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      <Header title="Recipes">
        <LinkButton to="/recipes/new" variant="primary"><PlusIcon /> New</LinkButton>
      </Header>
      <input type="search" aria-label="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipes"
        className="min-h-11 w-full rounded-2xl border border-control bg-surface px-4 text-[16px] text-ink placeholder:text-muted" />
      {found.length === 0 && <p className="mt-4 text-[15px] text-muted">No recipes match.</p>}
      {MEALS.map((meal) => {
        const list = found.filter((r) => r.meals.includes(meal));
        if (!list.length) return null;
        return (
          <section key={meal}>
            <SectionTitle>{MEAL_LABEL[meal]} · {list.length}</SectionTitle>
            <Card className="px-2">
              <ul className="m-0 list-none p-0">
                {list.map((r) => (
                  <li key={r.id} className="border-t border-line-soft first:border-t-0">
                    <Link to={`/recipes/${r.id}`} className="flex min-h-12 items-center gap-2 px-2 py-2 text-ink no-underline">
                      <span className="flex-1 text-[15px] font-medium">{r.title}</span>
                      {r.favorite && <span aria-label="Favorite" className="text-brand-text">★</span>}
                      {r.minutes ? <span className="text-[13px] text-muted">{r.minutes} min</span> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        );
      })}
    </>
  );
}
