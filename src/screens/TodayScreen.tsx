import { Link } from 'react-router-dom';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { SlidersIcon } from '../components/icons';

const today = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date());

export function TodayScreen() {
  return (
    <>
      <ScreenHeader
        eyebrow={today}
        title="Today"
        action={
          <Link to="/settings" aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-ink">
            <SlidersIcon />
          </Link>
        }
      />
      <EmptyState title="No plan yet">
        Once your pantry and recipes are set up, your first week's plan will show here with today's meals and what to use up soon.
      </EmptyState>
    </>
  );
}
