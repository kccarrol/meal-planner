import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { init } from './db';
import './styles.css';

registerSW({ immediate: true });
void navigator.storage?.persist?.();

/** Waits for the first-run setup (starter recipes) before showing the app. */
function Root() {
  const [ready, setReady] = useState(false);
  useEffect(() => { void init().catch((e) => console.error('Setting up storage failed', e)).finally(() => setReady(true)); }, []);
  return ready ? <App /> : <div className="h-dvh bg-bg" aria-busy="true" />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Root />
    </BrowserRouter>
  </StrictMode>
);
