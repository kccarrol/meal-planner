import { Navigate, Route, Routes } from 'react-router-dom';
import { BottomNav } from './components/BottomNav';
import { TodayScreen } from './screens/TodayScreen';
import { PlanScreen } from './screens/PlanScreen';
import { ShopScreen } from './screens/ShopScreen';
import { PantryScreen } from './screens/PantryScreen';
import { RecipesScreen } from './screens/RecipesScreen';
import { SettingsScreen } from './screens/SettingsScreen';

export function App() {
  return (
    <div className="mx-auto flex h-dvh max-w-[480px] flex-col bg-bg">
      <main className="flex-1 overflow-y-auto px-5 pb-6 pt-5">
        <Routes>
          <Route path="/" element={<TodayScreen />} />
          <Route path="/plan" element={<PlanScreen />} />
          <Route path="/shop" element={<ShopScreen />} />
          <Route path="/pantry" element={<PantryScreen />} />
          <Route path="/recipes" element={<RecipesScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <BottomNav />
    </div>
  );
}
