import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Empty, Header, LinkButton, SectionTitle } from '../components/ui';
import { StarIcon } from '../components/icons';
import { db } from '../db';
import { MEAL_LABEL } from '../types';

export function RecipeScreen() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const recipe = useLiveQuery(async () => (await db.recipes.get(id)) ?? null, [id]);
  if (recipe === undefined) return null;
  if (recipe === null) return <Empty title="Recipe not found"><LinkButton to="/recipes">All recipes</LinkButton></Empty>;

  const remove = async () => {
    if (!confirm(`Delete “${recipe.title}”?`)) return;
    await db.recipes.delete(recipe.id);
    navigate('/recipes', { replace: true });
  };

  return (
    <>
      <Button variant="quiet" className="-ml-5 mb-1" onClick={() => navigate(-1)}>‹ Back</Button>
      <Header title={recipe.title}>
        <Button variant="quiet" aria-pressed={!!recipe.favorite} aria-label="Favorite"
          onClick={() => void db.recipes.update(recipe.id, { favorite: !recipe.favorite })}>
          <StarIcon filled={recipe.favorite} />
        </Button>
      </Header>
      <p className="m-0 text-[14px] text-muted">
        {[recipe.meals.map((m) => MEAL_LABEL[m]).join(', '), `serves ${recipe.servings}`, recipe.minutes ? `${recipe.minutes} min` : ''].filter(Boolean).join(' · ')}
      </p>
      <SectionTitle>Ingredients</SectionTitle>
      <Card className="px-4 py-3">
        <ul className="m-0 flex flex-col gap-1.5 pl-5 text-[15px]">{recipe.ingredients.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </Card>
      {recipe.steps.length > 0 && (
        <>
          <SectionTitle>Steps</SectionTitle>
          <Card className="px-4 py-3">
            <ol className="m-0 flex flex-col gap-2 pl-5 text-[15px] leading-relaxed">{recipe.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </Card>
        </>
      )}
      <div className="mt-5 flex gap-2">
        <LinkButton to={`/recipes/${recipe.id}/edit`} className="flex-1">Edit</LinkButton>
        <Button variant="danger" className="flex-1" onClick={() => void remove()}>Delete</Button>
      </div>
    </>
  );
}
