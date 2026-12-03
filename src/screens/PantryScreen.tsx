import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';

export function PantryScreen() {
  return (
    <>
      <ScreenHeader title="Pantry" />
      <EmptyState title="Coming soon">Everything in your fridge, freezer, pantry and spice rack will be listed here.</EmptyState>
    </>
  );
}
