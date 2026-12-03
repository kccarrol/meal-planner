import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';

export function ShopScreen() {
  return (
    <>
      <ScreenHeader title="Shopping" />
      <EmptyState title="Coming soon">The shopping list, split by store and aisle, will appear here after you approve a plan.</EmptyState>
    </>
  );
}
