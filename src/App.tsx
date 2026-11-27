import { useEffect, useState } from 'react';
import type { SessionUser } from './types/uchat';
import { setSessionToken } from './lib/supabaseApi';
import { LoginScreen } from './components/LoginScreen';
import { Workspace } from './components/Workspace';
import { OfflineIndicator } from './components/PWAControls';
import { MobileUnsupportedScreen } from './components/MobileUnsupportedScreen';

const DESKTOP_MIN_WIDTH = 900;

function checkIsDesktopView(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= DESKTOP_MIN_WIDTH;
}

export default function App() {
  // Strictly in-memory session state — never persisted to localStorage or sessionStorage.
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);
  const [isDesktopView, setIsDesktopView] = useState<boolean>(checkIsDesktopView);

  useEffect(() => {
    const updateViewport = () => {
      setIsDesktopView(checkIsDesktopView());
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  const handleAuthenticated = (user: SessionUser) => {
    setSessionToken(user.session_token);
    setRevokedNotice(null);
    setSessionUser(user);
  };

  const handleSessionEnded = (reason?: string) => {
    setSessionToken(null);
    setSessionUser(null);
    setRevokedNotice(reason ?? null);
  };

  if (!isDesktopView) {
    return (
      <div className="h-full w-full overflow-hidden bg-[#08100C] text-[#E9F2EC]">
        <MobileUnsupportedScreen />
      </div>
    );
  }

  return (
    <div className="h-full w-full overflow-hidden bg-[#08100C] text-[#E9F2EC]">
      {sessionUser ? (
        <Workspace sessionUser={sessionUser} onSessionEnded={handleSessionEnded} />
      ) : (
        <LoginScreen
          onAuthenticated={handleAuthenticated}
          revokedNotice={revokedNotice}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
