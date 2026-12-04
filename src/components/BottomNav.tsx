import { NavLink } from 'react-router-dom';
import { BookIcon, BoxIcon, CalendarIcon, CartIcon, HomeIcon } from './icons';

const tabs = [
  { to: '/', label: 'Today', Icon: HomeIcon, end: true },
  { to: '/plan', label: 'Plan', Icon: CalendarIcon, end: false },
  { to: '/shop', label: 'Shop', Icon: CartIcon, end: false },
  { to: '/pantry', label: 'Pantry', Icon: BoxIcon, end: false },
  { to: '/recipes', label: 'Recipes', Icon: BookIcon, end: false }
];

export function BottomNav() {
  return (
    <div className="shrink-0 px-3 pb-[calc(8px+env(safe-area-inset-bottom))] pt-1">
      <nav aria-label="Main" className="grid grid-cols-5 gap-1 rounded-[26px] border border-line bg-surface p-1.5 shadow-nav">
        {tabs.map(({ to, label, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex h-[60px] flex-col items-center justify-center gap-0.5 rounded-[20px] text-[11px] no-underline ${isActive ? 'bg-brand font-bold text-on-brand' : 'font-medium text-muted'}`
            }
          >
            <Icon size={22} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
