import React from 'react';
import { Monitor, Moon, Smartphone, Sun } from 'lucide-react';
import type { ThemeMode } from '../hooks/useTheme';
import { UChatLogo } from './UChatLogo';

interface MobileUnsupportedScreenProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export const MobileUnsupportedScreen: React.FC<MobileUnsupportedScreenProps> = ({
  theme,
  onToggleTheme,
}) => {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-y-auto bg-[#F4F7F5] px-6 py-10 text-center dark:bg-[#08100C]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-52 bg-gradient-to-b from-[#DFF2E7] via-[#EBF6F0]/70 to-transparent dark:from-[#0B2416] dark:via-[#0B2416]/70 dark:to-transparent"
      />

      <button
        type="button"
        onClick={onToggleTheme}
        title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute top-4 right-4 z-20 flex h-9 w-9 items-center justify-center rounded-lg border border-[#D4E2DA] bg-white text-[#2A4636] transition-colors hover:border-[#25D366]/60 dark:border-[#1E3327] dark:bg-[#0E1813] dark:text-[#A9C4B4]"
      >
        {theme === 'dark' ? (
          <Sun className="h-4 w-4 text-[#25D366]" />
        ) : (
          <Moon className="h-4 w-4 text-[#118746]" />
        )}
      </button>

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center rounded-2xl border border-[#DCE6E0] bg-white p-8 shadow-xl shadow-[#0B2416]/6 dark:border-[#1C2E24] dark:bg-[#0E1712] dark:shadow-2xl dark:shadow-black/50">
        <UChatLogo className="h-16 w-16 shadow-md shadow-black/10 dark:shadow-lg dark:shadow-black/40" />

        <h1 className="mt-5 text-xl font-bold tracking-tight text-[#0D2016] [text-wrap:balance] dark:text-white">
          UChat Web is not available on mobile
        </h1>

        <p className="mt-2.5 text-sm leading-relaxed text-[#526E5E] dark:text-[#92AC9C]">
          Please open UChat Web on a desktop computer or enable Desktop site mode in your mobile
          browser to link your device.
        </p>

        <div className="mt-6 w-full space-y-2.5 border-t border-[#E4ECE7] pt-5 text-left text-xs text-[#345040] dark:border-[#1A2B21] dark:text-[#BFD4C7]">
          <div className="flex items-start gap-3">
            <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-[#118746] dark:text-[#25D366]" />
            <span>
              On a computer, open this link in a desktop browser window to scan the QR code.
            </span>
          </div>
          <div className="flex items-start gap-3">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#118746] dark:text-[#25D366]" />
            <span>
              On mobile, use the UChat Android app directly, or switch your browser menu to{' '}
              <strong className="font-semibold text-[#0D2016] dark:text-white">Desktop site</strong>.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
