import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PWAInstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface PWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIOSUA = /iphone|ipad|ipod/.test(ua);
  // iPadOS 13+ reports as MacIntel with touch points
  const isIPadOS =
    window.navigator.platform === 'MacIntel' &&
    window.navigator.maxTouchPoints > 1;
  return isIOSUA || isIPadOS;
}

// Global singleton store so every PWAInstallButton shares the same captured
// beforeinstallprompt event across page transitions (e.g. AuthGate -> Home -> Header).
let globalState: PWAState = {
  deferredPrompt: null,
  isInstalled: detectStandalone(),
  isIOS: detectIOS(),
};

const listeners = new Set<() => void>();
let initialized = false;

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function initPWAInstallListener(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  globalState = {
    ...globalState,
    isInstalled: detectStandalone(),
    isIOS: detectIOS(),
  };

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalState = {
      ...globalState,
      deferredPrompt: e as BeforeInstallPromptEvent,
    };
    emit();
  });

  window.addEventListener('appinstalled', () => {
    globalState = {
      ...globalState,
      isInstalled: true,
      deferredPrompt: null,
    };
    emit();
  });

  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        globalState = { ...globalState, isInstalled: true, deferredPrompt: null };
        emit();
      }
    };
    mq.addEventListener?.('change', onChange);
  } catch {
    // ignore older Safari media query listener issues
  }
}

// Start listening immediately when module is imported so early events are never missed.
initPWAInstallListener();

export function usePWAInstall() {
  const [state, setState] = useState<PWAState>(globalState);

  useEffect(() => {
    initPWAInstallListener();
    setState(globalState);

    const onUpdate = () => setState(globalState);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const install = useCallback(async (): Promise<PWAInstallOutcome> => {
    const promptEvent = globalState.deferredPrompt;
    if (!promptEvent) return 'unavailable';

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      // Browser consumes the event after prompt() is called once
      globalState = {
        ...globalState,
        deferredPrompt: null,
        isInstalled: outcome === 'accepted' ? true : globalState.isInstalled,
      };
      emit();
      return outcome;
    } catch {
      globalState = {
        ...globalState,
        deferredPrompt: null,
      };
      emit();
      return 'unavailable';
    }
  }, []);

  return {
    isInstallable: Boolean(state.deferredPrompt),
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    install,
  };
}
