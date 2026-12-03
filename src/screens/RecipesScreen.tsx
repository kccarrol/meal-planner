import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';

export function RecipesScreen() {
  return (
    <>
      <ScreenHeader title="Recipes" />
      <EmptyState title="Coming soon">The 60 starter recipes and your own recipes will be listed here.</EmptyState>
    </>
  );
}
