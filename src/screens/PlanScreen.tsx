import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';

export function PlanScreen() {
  return (
    <>
      <ScreenHeader title="Week plan" />
      <EmptyState title="Coming soon">Your 7-day plan (Saturday to Friday) with costs, health and swaps will appear here.</EmptyState>
    </>
  );
}
