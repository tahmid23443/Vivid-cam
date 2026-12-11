import { registerSW } from 'virtual:pwa-register';

export interface PWAOfflineState {
  swReady: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  storagePersisted: boolean;
}

type Listener = (state: PWAOfflineState) => void;

const state: PWAOfflineState = {
  swReady: false,
  offlineReady: false,
  needRefresh: false,
  storagePersisted: false,
};

const listeners = new Set<Listener>();
let initialized = false;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

function notify() {
  const snapshot = { ...state };
  listeners.forEach((fn) => fn(snapshot));
}

async function warmOfflineShellCache() {
  if (typeof window === 'undefined' || !('caches' in window) || !navigator.onLine) return;
  try {
    const cache = await caches.open('vividcam-pages-cache');
    const urlsToWarm = ['/', '/index.html'];
    await Promise.allSettled(
      urlsToWarm.map(async (url) => {
        const res = await fetch(url, { cache: 'reload' }).catch(() => null);
        if (res && res.ok) {
          await cache.put(url, res);
        }
      })
    );
  } catch {
    // Cache warming is best-effort
  }
}

async function requestPersistentStorage() {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (navigator.storage.persisted) {
        const alreadyPersisted = await navigator.storage.persisted();
        if (alreadyPersisted) {
          state.storagePersisted = true;
          notify();
          return;
        }
      }
      if (navigator.storage.persist) {
        const granted = await navigator.storage.persist();
        state.storagePersisted = Boolean(granted);
        notify();
      }
    }
  } catch {
    // Ignore unsupported storage permission APIs
  }
}

export function initPWA(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  try {
    updateSWFn = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        state.swReady = true;
        state.offlineReady = true;
        notify();
        warmOfflineShellCache();

        if (registration) {
          // Periodically check for updates when online
          setInterval(() => {
            if (navigator.onLine) {
              registration.update().catch(() => {});
            }
          }, 60 * 60 * 1000);
        }
      },
      onOfflineReady() {
        state.swReady = true;
        state.offlineReady = true;
        notify();
      },
      onNeedRefresh() {
        state.needRefresh = true;
        notify();
      },
      onRegisterError() {
        state.swReady = false;
        notify();
      },
    });
  } catch {
    // SW registration unsupported in this context
  }

  requestPersistentStorage();
}

export function applyPWAUpdate(): void {
  if (updateSWFn) {
    updateSWFn(true).catch(() => window.location.reload());
  } else {
    window.location.reload();
  }
}

export function subscribePWAOfflineState(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}
