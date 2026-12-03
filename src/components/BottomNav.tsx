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
    <nav aria-label="Main" className="grid shrink-0 grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
      {tabs.map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `flex h-[72px] flex-col items-center justify-center gap-1 text-[11px] no-underline ${isActive ? 'font-bold text-green-text' : 'font-medium text-muted'}`
          }
        >
          <Icon />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
