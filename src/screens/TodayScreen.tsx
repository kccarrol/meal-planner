import { Link } from 'react-router-dom';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { SlidersIcon } from '../components/icons';
import { Banner } from '../components/ui';
import { backupDue } from '../data/backup';
import { todayISO, useSettings } from '../data/hooks';

const today = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date());

export function TodayScreen() {
  const settings = useSettings();
  const due = settings ? backupDue(settings.lastBackupAt, true, todayISO(), settings.setupCompletedAt) : false;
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
      {due && (
        <div className="mb-3">
          <Banner tone="blue" title="Time for a backup" action={<Link to="/settings" className="font-semibold text-blue-ink">Back up</Link>}>
            It’s been over a week. A backup keeps your pantry and recipes safe.
          </Banner>
        </div>
      )}
      <EmptyState title="Today’s meals">
        <p className="m-0 mb-3">Today’s meals and what to use up soon will show here. Start by planning the week.</p>
        <Link to="/plan" className="flex h-[50px] items-center justify-center rounded-xl border border-green bg-green text-[15px] font-semibold text-white no-underline">
          Go to the week plan
        </Link>
      </EmptyState>
    </>
  );
}
