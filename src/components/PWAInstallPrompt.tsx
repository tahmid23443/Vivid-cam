import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, WifiOff, CheckCircle2, RefreshCw } from 'lucide-react';

interface PWAInstallModalProps {
  isOpen: boolean;
  isInstalled: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  offlineReady: boolean;
  storagePersisted: boolean;
  onInstall: () => Promise<boolean>;
  onDismiss: () => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  isOpen,
  isInstalled,
  isInstallable,
  isIOS,
  offlineReady,
  storagePersisted,
  onInstall,
  onDismiss,
}) => {
  const [manualFallbackVisible, setManualFallbackVisible] = useState(false);

  if (!isOpen || isInstalled) return null;

  const handlePrimaryInstall = async () => {
    if (isInstallable) {
      const accepted = await onInstall();
      if (!accepted) {
        onDismiss();
      }
      return;
    }
    setManualFallbackVisible(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-3 sm:p-4"
      onClick={onDismiss}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/15 p-5 text-white shadow-2xl animate-[modalSlide_220ms_cubic-bezier(0.16,1,0.3,1)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/pwa-192x192.png"
              alt="VividCam App Icon"
              className="w-14 h-14 rounded-2xl border border-white/15 shadow-lg shrink-0"
            />
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">Install VividCam</h2>
              <p className="text-xs text-white/60 mt-0.5">
                Offline-ready iPhone Vivid Camera
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close install prompt"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 mb-5 text-xs text-white/75">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#FFD60A] shrink-0" />
            <span>Full-screen standalone viewfinder with zero browser bars</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#FFD60A] shrink-0" />
            <span>
              {offlineReady
                ? 'App cached offline — launch & shoot with zero internet'
                : 'Works offline with local IndexedDB 4K photo storage'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#FFD60A] shrink-0" />
            <span>
              {storagePersisted
                ? 'Protected local storage & home screen camera shortcuts'
                : 'Home screen shortcuts for Photo, Portrait, and Video'}
            </span>
          </div>
        </div>

        {isIOS ? (
          <div className="rounded-2xl bg-white/6 border border-white/10 p-3.5 mb-4 space-y-2.5 text-xs text-white/85">
            <p className="font-semibold text-[#FFD60A]">Install on iPhone / iPad</p>
            <div className="flex items-center gap-2.5">
              <Share className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                1. Tap <strong>Share</strong> in Safari&apos;s toolbar
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <PlusSquare className="w-4 h-4 text-white shrink-0" />
              <span>
                2. Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>
              </span>
            </div>
          </div>
        ) : manualFallbackVisible && !isInstallable ? (
          <div className="rounded-2xl bg-white/6 border border-white/10 p-3.5 mb-4 text-xs text-white/80 leading-relaxed">
            Open your browser menu (<strong>⋮</strong> or address bar install icon) and select{' '}
            <strong>Install VividCam</strong> or <strong>Add to Home screen</strong>.
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          {!isIOS && (
            <button
              type="button"
              onClick={handlePrimaryInstall}
              className="w-full h-11 rounded-xl bg-[#FFD60A] hover:bg-[#ffe03b] text-black text-sm font-bold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
            >
              <Download className="w-4 h-4" />
              <span>{isInstallable ? 'Install App Now' : 'Install VividCam'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="w-full h-10 rounded-xl bg-white/10 hover:bg-white/15 text-white/85 text-xs font-medium transition-colors"
          >
            {isIOS ? 'Got It' : 'Continue in Browser'}
          </button>
        </div>
      </div>

      <style>{`
        @keyframes modalSlide {
          from { transform: translateY(16px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
    </div>
  );
};

interface PWAInstallButtonProps {
  isInstalled: boolean;
  onClick: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ isInstalled, onClick }) => {
  if (isInstalled) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="h-8 px-2.5 rounded-full bg-[#FFD60A]/15 hover:bg-[#FFD60A]/25 border border-[#FFD60A]/35 text-[#FFD60A] text-[11px] font-semibold flex items-center gap-1.5 transition-colors shrink-0"
      title="Install VividCam for full-screen offline use"
    >
      <Download className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">Install</span>
    </button>
  );
};

export const OfflineIndicator: React.FC<{ isOnline: boolean }> = ({ isOnline }) => {
  if (isOnline) return null;

  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-amber-500/95 text-black text-[11px] font-semibold flex items-center gap-1.5 shadow-lg pointer-events-none">
      <WifiOff className="w-3.5 h-3.5" />
      <span>Offline Mode · Full Camera & Photos Ready</span>
    </div>
  );
};

export const PWAUpdateBanner: React.FC<{ needRefresh: boolean; onUpdate: () => void }> = ({
  needRefresh,
  onUpdate,
}) => {
  if (!needRefresh) return null;

  return (
    <button
      type="button"
      onClick={onUpdate}
      className="fixed bottom-24 right-4 z-40 px-3.5 py-2 rounded-full bg-[#FFD60A] text-black text-xs font-bold flex items-center gap-1.5 shadow-xl active:scale-95 transition-transform"
    >
      <RefreshCw className="w-3.5 h-3.5" />
      <span>Update Ready · Reload</span>
    </button>
  );
};
