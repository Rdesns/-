import { registerSW } from 'virtual:pwa-register';
import { createRoot } from 'react-dom/client';
import { initPWAInstallListener } from './hooks/usePWAInstall';
import App from './App.tsx';
import './index.css';

initPWAInstallListener();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const checkForUpdates = () => {
        if (navigator.onLine) {
          void registration.update().catch(() => {
            // ignore offline/transient SW update checks
          });
        }
      };

      checkForUpdates();

      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          checkForUpdates();
        }
      }, 60 * 1000);

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdates();
        }
      });

      window.addEventListener('online', checkForUpdates);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
