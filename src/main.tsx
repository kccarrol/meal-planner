import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { db } from './data/db';
import { seedDatabase } from './data/seed';
import { requestPersistentStorage } from './data/persistence';
import './styles.css';

registerSW({ immediate: true });
void seedDatabase(db).catch((e) => console.error('Loading the food catalog failed', e));
void requestPersistentStorage();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>
);
