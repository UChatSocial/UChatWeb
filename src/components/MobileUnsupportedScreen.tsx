import React from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { UChatLogo } from './UChatLogo';

export const MobileUnsupportedScreen: React.FC = () => {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-y-auto bg-[#08100C] px-6 py-10 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-52 bg-gradient-to-b from-[#0B2416] via-[#0B2416]/70 to-transparent"
      />

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center rounded-2xl border border-[#1C2E24] bg-[#0E1712] p-8 shadow-2xl shadow-black/50">
        <UChatLogo className="h-16 w-16 shadow-lg shadow-black/40" />

        <h1 className="mt-5 text-xl font-bold tracking-tight text-white [text-wrap:balance]">
          UChat Web is not available on mobile
        </h1>

        <p className="mt-2.5 text-sm leading-relaxed text-[#92AC9C]">
          Please open UChat Web on a desktop computer or enable Desktop site mode in your mobile
          browser to link your device.
        </p>

        <div className="mt-6 w-full space-y-2.5 border-t border-[#1A2B21] pt-5 text-left text-xs text-[#BFD4C7]">
          <div className="flex items-start gap-3">
            <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-[#25D366]" />
            <span>
              On a computer, open this link in a desktop browser window to scan the QR code.
            </span>
          </div>
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#25D366]" />
            <span>
              On mobile, use the UChat Android app directly, or switch your browser menu to{' '}
              <strong className="font-semibold text-white">Desktop site</strong>.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
