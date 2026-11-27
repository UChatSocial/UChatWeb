import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type { QrSession, SessionUser } from '../types/uchat';
import * as api from '../lib/supabaseApi';
import { detectBrowserAndOS, formatPairingCode } from '../lib/utils';
import { PWAInstallButton } from './PWAControls';
import { UChatLogo } from './UChatLogo';

interface LoginScreenProps {
  onAuthenticated: (user: SessionUser) => void;
  revokedNotice?: string | null;
}

interface QrMatrixData {
  size: number;
  path: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAuthenticated,
  revokedNotice,
}) => {
  const [qrSession, setQrSession] = useState<QrSession | null>(null);
  const [qrMatrix, setQrMatrix] = useState<QrMatrixData | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(120);
  const [qrLoading, setQrLoading] = useState<boolean>(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const pollTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const configured = api.isSupabaseConfigured();

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const startQrFlow = useCallback(async () => {
    if (!configured) return;
    stopPolling();
    setQrLoading(true);
    setQrError(null);

    try {
      const { deviceName, platform } = detectBrowserAndOS();
      const session = await api.createQrSession(deviceName, platform);
      if (!mountedRef.current) return;

      const linkUri = `uchat://link?code=${encodeURIComponent(session.qr_code)}&device=${encodeURIComponent(
        session.device_name || deviceName
      )}&platform=${encodeURIComponent(session.platform || platform)}`;

      const qr = QRCode.create(linkUri, { errorCorrectionLevel: 'H' });
      const moduleCount = qr.modules.size;
      const data = qr.modules.data;
      const margin = 2;
      const parts: string[] = [];

      for (let row = 0; row < moduleCount; row++) {
        for (let col = 0; col < moduleCount; col++) {
          if (data[row * moduleCount + col]) {
            parts.push(`M${col + margin},${row + margin}h1v1h-1z`);
          }
        }
      }

      if (!mountedRef.current) return;

      setQrSession(session);
      setQrMatrix({
        size: moduleCount + margin * 2,
        path: parts.join(''),
      });

      let initialSeconds = 120;
      if (session.expires_at) {
        const diff = Math.round((new Date(session.expires_at).getTime() - Date.now()) / 1000);
        if (diff > 5 && diff <= 300) {
          initialSeconds = diff;
        }
      }
      setSecondsLeft(initialSeconds);

      // Poll every 2 seconds for Android approval
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const res = await api.claimQrSession(session.qr_code, session.poll_secret);
          if (!mountedRef.current) return;
          if (
            res.status === 'approved' &&
            res.session_token &&
            res.user_id
          ) {
            stopPolling();
            api.setSessionToken(res.session_token);
            onAuthenticated({
              user_id: res.user_id,
              username: res.username ?? '',
              display_name: res.display_name ?? res.username ?? 'UChat User',
              avatar_url: res.avatar_url ?? null,
              session_token: res.session_token,
              session_id: res.session_id ?? '',
            });
          } else if (res.status === 'expired' || res.status === 'rejected') {
            stopPolling();
            startQrFlow();
          }
        } catch {
          // Transient poll error; keep polling until expiry
        }
      }, 2000);
    } catch (err) {
      if (!mountedRef.current) return;
      setQrError(
        err instanceof Error ? err.message : 'Could not reach UChat server to generate QR code.'
      );
    } finally {
      if (mountedRef.current) {
        setQrLoading(false);
      }
    }
  }, [configured, onAuthenticated, stopPolling]);

  useEffect(() => {
    mountedRef.current = true;
    if (configured) {
      startQrFlow();
    } else {
      stopPolling();
    }
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [configured, startQrFlow, stopPolling]);

  // Countdown timer & auto-refresh on expiry
  useEffect(() => {
    if (!qrSession || !configured) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          startQrFlow();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [configured, qrSession, startQrFlow]);

  const handleCopyPairingCode = () => {
    if (!qrSession?.pairing_code) return;
    const formatted = formatPairingCode(qrSession.pairing_code);
    navigator.clipboard?.writeText(formatted).then(() => {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    });
  };

  const formattedCountdown = `${Math.floor(secondsLeft / 60)}:${(secondsLeft % 60)
    .toString()
    .padStart(2, '0')}`;

  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-[#08100C]">
      {/* Top deep-emerald accent strip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-gradient-to-b from-[#0B2416] via-[#0B2416]/75 to-transparent"
      />

      {/* Minimal Header */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-6 px-6 py-6">
        <div className="flex items-center gap-3">
          <UChatLogo className="h-10 w-10 shrink-0 shadow-lg shadow-black/35" />
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
            UChat Web
          </span>
        </div>

        <div className="flex items-center gap-3">
          <PWAInstallButton />
        </div>
      </header>

      {/* Main Centered Surface */}
      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 pb-12">
        {revokedNotice && (
          <div className="mb-5 flex items-center gap-3 rounded-xl border border-amber-500/30 bg-[#1F180A] px-4 py-3 text-sm text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{revokedNotice}</span>
          </div>
        )}

        {!configured && (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-[#1C160A] p-4 text-sm text-amber-100">
            <p className="font-semibold text-amber-300">
              Supabase environment variables not detected
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-200/80">
              Set <code className="font-mono text-amber-200">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono text-amber-200">VITE_SUPABASE_ANON_KEY</code> in your{' '}
              <code className="font-mono text-amber-200">.env</code> file or Cloudflare Pages
              environment settings, then rebuild to connect to your UChat Supabase backend.
            </p>
          </div>
        )}

        <div className="rounded-2xl border border-[#1C2E24] bg-[#0E1712] shadow-2xl shadow-black/50">
          <div className="grid grid-cols-1 gap-8 p-8 md:grid-cols-12 md:p-11 lg:gap-12">
              {/* Left Instructions Column */}
              <div className="flex flex-col justify-between md:col-span-7">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-3xl">
                    Log into UChat Web
                  </h1>
                  <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#92AC9C]">
                    Sync your chats, channels, voice messages, and WebRTC calls with your Android
                    device in real time.
                  </p>

                  <ol className="mt-8 space-y-4 text-sm text-[#D6E5DC]">
                    <li className="flex items-start gap-3.5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#13291D] font-mono text-xs font-semibold text-[#25D366]">
                        1
                      </span>
                      <span className="leading-relaxed">
                        Open <strong className="font-semibold text-white">UChat</strong> on your
                        Android phone
                      </span>
                    </li>
                    <li className="flex items-start gap-3.5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#13291D] font-mono text-xs font-semibold text-[#25D366]">
                        2
                      </span>
                      <span className="leading-relaxed">
                        Go to <strong className="font-semibold text-white">Settings</strong> →{' '}
                        <strong className="font-semibold text-white">Linked Devices</strong>
                      </span>
                    </li>
                    <li className="flex items-start gap-3.5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#13291D] font-mono text-xs font-semibold text-[#25D366]">
                        3
                      </span>
                      <span className="leading-relaxed">
                        Tap <strong className="font-semibold text-white">Link a Device</strong> and
                        scan this QR code or enter the pairing code
                      </span>
                    </li>
                  </ol>
                </div>

                <div className="mt-10 border-t border-[#1A2B21] pt-6">
                  <div className="flex items-center gap-2 text-xs text-[#7F9A8A]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#25D366]" />
                    <span>Encrypted local session · Revocable anytime from Android</span>
                  </div>
                </div>
              </div>

              {/* Right QR Code Column */}
              <div className="flex flex-col items-center justify-center border-t border-[#1A2B21] pt-8 md:col-span-5 md:border-t-0 md:border-l md:pt-0 md:pl-10">
                <div
                  onContextMenu={(e) => e.preventDefault()}
                  onDragStart={(e) => e.preventDefault()}
                  draggable={false}
                  className="qr-no-save relative flex h-64 w-64 items-center justify-center overflow-hidden rounded-2xl bg-white p-3.5 shadow-xl"
                >
                  {!configured ? (
                    <div className="flex flex-col items-center justify-center px-4 text-center text-[#0B2416]">
                      <Smartphone className="h-10 w-10 text-[#0B2416]/50" />
                      <p className="mt-3 text-xs font-semibold">Waiting for Supabase config</p>
                      <p className="mt-1 text-[11px] text-[#0B2416]/70">
                        Configure VITE_SUPABASE_URL &amp; VITE_SUPABASE_ANON_KEY
                      </p>
                    </div>
                  ) : qrLoading && !qrMatrix ? (
                    <div className="flex flex-col items-center gap-2 text-[#0B2416]">
                      <Loader2 className="h-8 w-8 animate-spin text-[#0B2416]" />
                      <span className="text-xs font-medium">Generating QR…</span>
                    </div>
                  ) : qrError ? (
                    <div className="flex flex-col items-center gap-3 px-4 text-center text-[#0B2416]">
                      <AlertCircle className="h-8 w-8 text-red-600" />
                      <p className="text-xs font-medium text-red-700">{qrError}</p>
                      <button
                        type="button"
                        onClick={startQrFlow}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2416] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#123823]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </button>
                    </div>
                  ) : qrMatrix ? (
                    <>
                      <svg
                        viewBox={`0 0 ${qrMatrix.size} ${qrMatrix.size}`}
                        shapeRendering="crispEdges"
                        aria-label="UChat Android device linking QR code"
                        role="img"
                        className="pointer-events-none h-full w-full select-none"
                      >
                        <rect width={qrMatrix.size} height={qrMatrix.size} fill="#FFFFFF" />
                        <path d={qrMatrix.path} fill="#071B10" />
                      </svg>

                      {/* Official UChat U Logo centered in the QR code */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute flex items-center justify-center rounded-[14px] bg-white p-1.5 shadow-sm"
                      >
                        <UChatLogo className="h-11 w-11" />
                      </div>

                      {qrLoading && (
                        <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-white/80">
                          <Loader2 className="h-7 w-7 animate-spin text-[#0B2416]" />
                        </div>
                      )}
                    </>
                  ) : null}
                </div>

                {/* Pairing Code & Countdown */}
                <div className="mt-5 w-full max-w-64 space-y-3">
                  {qrSession?.pairing_code && (
                    <div className="flex items-center justify-between rounded-xl border border-[#1E3427] bg-[#0B140F] px-3.5 py-2.5">
                      <div>
                        <div className="text-[11px] text-[#7D9988]">Pairing code</div>
                        <div className="font-mono text-base font-semibold tracking-wider text-white tabular-nums">
                          {formatPairingCode(qrSession.pairing_code)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyPairingCode}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8CA897] transition-colors hover:bg-[#17291F] hover:text-[#25D366]"
                        title="Copy pairing code"
                      >
                        {copiedCode ? (
                          <Check className="h-4 w-4 text-[#25D366]" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-[#88A393]">
                    <span className="font-mono tabular-nums">
                      {configured && qrSession ? `Expires in ${formattedCountdown}` : 'Ready to link'}
                    </span>
                    <button
                      type="button"
                      onClick={startQrFlow}
                      disabled={!configured || qrLoading}
                      className="inline-flex items-center gap-1.5 font-medium text-[#25D366] transition-colors hover:text-[#4DE084] disabled:opacity-40"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh QR</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
        </div>
      </main>
    </div>
  );
};
