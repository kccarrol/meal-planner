import { useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { todayISO, useSettings } from './data/hooks';
import { db } from './data/db';
import { autoComplete } from './planner/week';
import { SetupScreen } from './screens/SetupScreen';
import { BottomNav } from './components/BottomNav';
import { TodayScreen } from './screens/TodayScreen';
import { PlanScreen } from './screens/plan/PlanScreen';
import { PlanWizard } from './screens/plan/PlanWizard';
import { ShopScreen } from './screens/ShopScreen';
import { PantryScreen } from './screens/PantryScreen';
import { RecipesScreen } from './screens/RecipesScreen';
import { RecipeScreen } from './screens/recipes/RecipeScreen';
import { RecipeEditScreen } from './screens/recipes/RecipeEditScreen';
import { ImportScreen } from './screens/recipes/ImportScreen';
import { SettingsScreen } from './screens/SettingsScreen';

export function App() {
  const settings = useSettings();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  // <main> is the scroller, so a new page has to be put back at its top.
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);
  // Meals from days gone by count as made (INV-5): the pantry follows along without any taps.
  const ready = !!settings;
  useEffect(() => { if (ready) void autoComplete(db, todayISO()); }, [ready]);
  if (settings === undefined) return <div className="h-dvh bg-bg" aria-busy="true" />;
  // First run: setup until settings exist.
  if (settings === null) {
    return (
      <div className="mx-auto flex h-dvh max-w-[480px] flex-col bg-bg">
        <main className="flex-1 overflow-y-auto px-5 pb-2 pt-5">
          {pathname === '/setup' ? <SetupScreen /> : <Navigate to="/setup" replace />}
        </main>
      </div>
    );
  }
  return (
    <div className="mx-auto flex h-dvh max-w-[480px] flex-col bg-bg">
      {/* The bottom padding lives on an inner div, not <main>: a sticky action bar stops short of the scroller's own padding. */}
      <main ref={main} className="flex-1 overflow-y-auto px-5 pt-5">
        <div className="pb-6">
        <Routes>
          <Route path="/setup" element={<Navigate to="/pantry" replace />} />{/* lands here right after setup */}
          <Route path="/" element={<TodayScreen />} />
          <Route path="/plan" element={<PlanScreen />} />
          <Route path="/plan/new" element={<PlanWizard />} />
          <Route path="/shop" element={<ShopScreen />} />
          <Route path="/pantry" element={<PantryScreen />} />
          <Route path="/recipes" element={<RecipesScreen />} />
          <Route path="/recipes/new" element={<RecipeEditScreen />} />
          <Route path="/recipes/import" element={<ImportScreen />} />
          <Route path="/recipes/:id" element={<RecipeScreen />} />
          <Route path="/recipes/:id/edit" element={<RecipeEditScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </div>
      </main>
      <BottomNav />
    </div>
  );
}
