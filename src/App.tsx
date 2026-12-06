import { useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { BottomNav } from './components/BottomNav';
import { PlanScreen } from './screens/PlanScreen';
import { ShopScreen } from './screens/ShopScreen';
import { PantryScreen } from './screens/PantryScreen';
import { RecipesScreen } from './screens/RecipesScreen';
import { RecipeScreen } from './screens/RecipeScreen';
import { RecipeEditScreen } from './screens/RecipeEditScreen';
import { SettingsScreen } from './screens/SettingsScreen';

export function App() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  // <main> is the scroller, so a new page has to be put back at its top.
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="mx-auto flex h-dvh max-w-[480px] flex-col bg-bg">
      <main ref={main} className="flex-1 overflow-y-auto px-5 pt-5">
        <div className="pb-6">
          <Routes>
            <Route path="/" element={<PlanScreen />} />
            <Route path="/shop" element={<ShopScreen />} />
            <Route path="/pantry" element={<PantryScreen />} />
            <Route path="/recipes" element={<RecipesScreen />} />
            <Route path="/recipes/new" element={<RecipeEditScreen />} />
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
