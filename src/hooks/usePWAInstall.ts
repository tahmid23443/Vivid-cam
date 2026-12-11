import { useCallback, useEffect, useState } from 'react';
import {
  PWAOfflineState,
  applyPWAUpdate,
  subscribePWAOfflineState,
} from '../engine/pwaManager';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __vividInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

const DISMISS_KEY = 'vividcam_install_prompt_seen';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__vividInstallPrompt ?? null : null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });
  const [isIOS, setIsIOS] = useState(false);
  const [showPopup, setShowPopup] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return false;
    return !localStorage.getItem(DISMISS_KEY);
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pwaState, setPwaState] = useState<PWAOfflineState>({
    swReady: false,
    offlineReady: false,
    needRefresh: false,
    storagePersisted: false,
  });

  useEffect(() => {
    const unsubscribePwa = subscribePWAOfflineState(setPwaState);

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (ua.includes('macintosh') && navigator.maxTouchPoints > 1);
    setIsIOS(iosDevice);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const updateStandalone = () => {
      const standalone =
        mediaQuery.matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      setIsInstalled(standalone);
      if (standalone) {
        setShowPopup(false);
      }
    };
    updateStandalone();
    mediaQuery.addEventListener?.('change', updateStandalone);

    if (window.__vividInstallPrompt) {
      setDeferredPrompt(window.__vividInstallPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__vividInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      window.__vividInstallPrompt = null;
      setShowPopup(false);
      localStorage.setItem(DISMISS_KEY, 'installed');
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubscribePwa();
      mediaQuery.removeEventListener?.('change', updateStandalone);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const dismissPopup = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, '1');
    setShowPopup(false);
  }, []);

  const openPopup = useCallback(() => {
    setShowPopup(true);
  }, []);

  const install = useCallback(async () => {
    const promptEv = deferredPrompt ?? window.__vividInstallPrompt ?? null;
    if (!promptEv) return false;
    await promptEv.prompt();
    const { outcome } = await promptEv.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      window.__vividInstallPrompt = null;
      setShowPopup(false);
      localStorage.setItem(DISMISS_KEY, 'installed');
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isOnline,
    offlineReady: pwaState.offlineReady,
    needRefresh: pwaState.needRefresh,
    storagePersisted: pwaState.storagePersisted,
    updateApp: applyPWAUpdate,
    showPopup,
    openPopup,
    dismissPopup,
    install,
  };
}
