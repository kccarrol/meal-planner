import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Chip, Header, TextArea, TextField } from '../components/ui';
import { db, newId } from '../db';
import { MEAL_LABEL, MEALS, type Meal, type Recipe } from '../types';

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

export function RecipeEditScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<Recipe | null | undefined>(id ? undefined : null);
  const [title, setTitle] = useState('');
  const [meals, setMeals] = useState<Meal[]>(['dinner']);
  const [servings, setServings] = useState('4');
  const [minutes, setMinutes] = useState('');
  const [ingredients, setIngredients] = useState('');
  const [steps, setSteps] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    void db.recipes.get(id).then((r) => {
      setLoaded(r ?? null);
      if (!r) return;
      setTitle(r.title); setMeals(r.meals); setServings(String(r.servings)); setMinutes(r.minutes ? String(r.minutes) : '');
      setIngredients(r.ingredients.join('\n')); setSteps(r.steps.join('\n'));
    });
  }, [id]);
  if (loaded === undefined) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError('Give the recipe a name.');
    if (!meals.length) return setError('Pick at least one meal.');
    if (!lines(ingredients).length) return setError('Add at least one ingredient.');
    const recipe: Recipe = {
      id: loaded?.id ?? newId(),
      title: title.trim(),
      meals: MEALS.filter((m) => meals.includes(m)),
      servings: Math.max(1, Math.round(Number(servings)) || 4),
      minutes: Number(minutes) > 0 ? Math.round(Number(minutes)) : undefined,
      ingredients: lines(ingredients),
      steps: lines(steps),
      favorite: loaded?.favorite
    };
    await db.recipes.put(recipe);
    navigate(`/recipes/${recipe.id}`, { replace: true });
  };

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
      <Header title={loaded ? 'Edit recipe' : 'New recipe'} />
      <TextField label="Name" value={title} onChange={(e) => setTitle(e.target.value)} />
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-[13px] font-semibold text-muted">Meals it's for</legend>
        <div className="flex flex-wrap gap-2">
          {MEALS.map((m) => (
            <Chip key={m} selected={meals.includes(m)} onToggle={() => setMeals(meals.includes(m) ? meals.filter((x) => x !== m) : [...meals, m])}>{MEAL_LABEL[m]}</Chip>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Serves" type="number" inputMode="numeric" min={1} value={servings} onChange={(e) => setServings(e.target.value)} />
        <TextField label="Minutes (optional)" type="number" inputMode="numeric" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </div>
      <TextArea label="Ingredients" hint="One per line, e.g. “2 cups rice”. Add “(optional)” to leave one off the shopping list." rows={7}
        value={ingredients} onChange={(e) => setIngredients(e.target.value)} />
      <TextArea label="Steps" hint="One per line." rows={6} value={steps} onChange={(e) => setSteps(e.target.value)} />
      {error && <p role="alert" className="m-0 text-[14px] font-semibold text-orange-ink">{error}</p>}
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => navigate(-1)}>Cancel</Button>
        <Button type="submit" variant="primary" className="flex-1">Save</Button>
      </div>
    </form>
  );
}
