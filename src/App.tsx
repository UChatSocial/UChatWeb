import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { SessionUser } from './types/uchat';
import { setSessionToken, validateSession } from './lib/supabaseApi';
import {
  clearPersistedSession,
  loadPersistedSession,
  savePersistedSession,
} from './lib/sessionVault';
import { useTheme } from './hooks/useTheme';
import { LoginScreen } from './components/LoginScreen';
import { Workspace } from './components/Workspace';
import { OfflineIndicator } from './components/PWAControls';
import { MobileUnsupportedScreen } from './components/MobileUnsupportedScreen';
import { UChatLogo } from './components/UChatLogo';

const DESKTOP_MIN_WIDTH = 900;

function checkIsDesktopView(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= DESKTOP_MIN_WIDTH;
}

export default function App() {
  const { theme, setTheme, toggleTheme } = useTheme();
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(true);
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

  // Prevent native long-press context menu / selection callouts everywhere except inputs & profile pictures
  useEffect(() => {
    const isAllowedTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.closest('input, textarea, [contenteditable="true"]')) return true;
      if (target.closest('[data-profile-picture="true"]')) return true;
      return false;
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (isAllowedTarget(e.target)) return;
      e.preventDefault();
    };

    const handleDragStart = (e: DragEvent) => {
      if (isAllowedTarget(e.target)) return;
      e.preventDefault();
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('dragstart', handleDragStart);
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('dragstart', handleDragStart);
    };
  }, []);

  // Restore encrypted persistent session across browser refreshes and restarts
  useEffect(() => {
    let active = true;

    async function restore() {
      try {
        const saved = await loadPersistedSession();
        if (!active) return;
        if (!saved) {
          setRestoringSession(false);
          return;
        }

        setSessionToken(saved.session_token);
        const valid = await validateSession();
        if (!active) return;

        if (valid) {
          setSessionUser(saved);
        } else {
          setSessionToken(null);
          await clearPersistedSession();
          setRevokedNotice(
            'Your previous web session was revoked from UChat Android Linked Devices.'
          );
        }
      } catch {
        // Keep unauthenticated on unexpected restore failure
      } finally {
        if (active) {
          setRestoringSession(false);
        }
      }
    }

    restore();
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = (user: SessionUser) => {
    setSessionToken(user.session_token);
    setRevokedNotice(null);
    setSessionUser(user);
    void savePersistedSession(user);
  };

  const handleSessionEnded = (reason?: string) => {
    setSessionToken(null);
    setSessionUser(null);
    setRevokedNotice(reason ?? null);
    void clearPersistedSession();
  };

  if (!isDesktopView) {
    return (
      <div className="fixed inset-0 h-dvh w-full overflow-hidden bg-[#F4F7F5] text-[#0D2016] dark:bg-[#08100C] dark:text-[#E9F2EC]">
        <MobileUnsupportedScreen theme={theme} onToggleTheme={toggleTheme} />
      </div>
    );
  }

  if (restoringSession) {
    return (
      <div className="fixed inset-0 flex h-dvh w-full flex-col items-center justify-center gap-4 overflow-hidden bg-[#F4F7F5] text-[#0D2016] dark:bg-[#08100C] dark:text-[#E9F2EC]">
        <UChatLogo className="h-16 w-16 shadow-xl shadow-black/15 dark:shadow-black/40" />
        <div className="flex items-center gap-2 text-xs text-[#547060] dark:text-[#8AA796]">
          <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />
          <span>Restoring your UChat session…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 h-dvh w-full overflow-hidden bg-[#F4F7F5] text-[#0D2016] dark:bg-[#08100C] dark:text-[#E9F2EC]">
      {sessionUser ? (
        <Workspace
          sessionUser={sessionUser}
          onSessionEnded={handleSessionEnded}
          theme={theme}
          onSetTheme={setTheme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <LoginScreen
          onAuthenticated={handleAuthenticated}
          revokedNotice={revokedNotice}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
