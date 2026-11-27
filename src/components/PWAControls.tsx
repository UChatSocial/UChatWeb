import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install UChat Web"
        className={
          compact
            ? 'flex h-10 w-10 items-center justify-center rounded-lg text-[#95B2A0] transition-colors hover:bg-[#16281F] hover:text-[#25D366] focus-visible:outline-2 focus-visible:outline-[#25D366]'
            : 'inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#25D366]/30 bg-[#0B2416] px-3.5 py-2 text-xs font-medium text-[#25D366] transition-colors hover:bg-[#103420] focus-visible:outline-2 focus-visible:outline-[#25D366]'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        {!compact && <span>Install App</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install UChat on iOS"
          className={
            compact
              ? 'flex h-10 w-10 items-center justify-center rounded-lg text-[#95B2A0] transition-colors hover:bg-[#16281F] hover:text-[#25D366]'
              : 'inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#1F3428] bg-[#0F1B15] px-3.5 py-2 text-xs font-medium text-[#C2D8CA] transition-colors hover:border-[#25D366]/40 hover:text-white'
          }
        >
          <Download className="h-4 w-4 shrink-0" />
          {!compact && <span>Install on iOS</span>}
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-xl border border-[#1E3327] bg-[#0D1813] p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#E9F2EC]">Install UChat Web</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8CA696] hover:bg-[#16281F] hover:text-white"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#B4C9BC]">
                <li>1. Tap the Share button in Safari’s toolbar.</li>
                <li>2. Scroll down and tap Add to Home Screen.</li>
                <li>3. Tap Add to launch UChat Web like a native app.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#25D366] py-2.5 text-sm font-semibold text-[#061A0E] transition-colors hover:bg-[#20BD5A]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-[#231A0B] px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span>Offline — showing cached conversations</span>
    </div>
  );
};
