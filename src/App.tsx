import { useState } from 'react';
import type { SessionUser } from './types/uchat';
import { setSessionToken } from './lib/supabaseApi';
import { LoginScreen } from './components/LoginScreen';
import { Workspace } from './components/Workspace';
import { OfflineIndicator } from './components/PWAControls';

export default function App() {
  // Strictly in-memory session state — never persisted to localStorage or sessionStorage.
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);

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
