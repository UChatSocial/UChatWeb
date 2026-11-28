import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDuration, isSafeMediaUrl } from '../lib/utils';

interface VoiceMessagePlayerProps {
  src: string | null;
  durationSec: number | null;
  waveform?: number[] | null;
  isOwn: boolean;
}

const DEFAULT_BARS = [
  0.25, 0.45, 0.72, 0.55, 0.9, 0.65, 0.35, 0.8, 0.95, 0.6, 0.4, 0.75, 0.85, 0.5, 0.3, 0.68,
  0.9, 0.52, 0.38, 0.7, 0.82, 0.46, 0.3, 0.6,
];

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({
  src,
  durationSec,
  waveform,
  isOwn,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(durationSec ?? 0);

  const safeSrc = isSafeMediaUrl(src) ? src! : null;

  const bars =
    Array.isArray(waveform) && waveform.length >= 6
      ? waveform.slice(0, 28).map((v) => {
          const n = Number(v);
          if (!Number.isFinite(n)) return 0.3;
          return n > 1 ? Math.min(1, n / 100) : Math.max(0.15, Math.min(1, n));
        })
      : DEFAULT_BARS;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => setCurrentTime(audio.currentTime);
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('ended', onEnded);
    };
  }, [safeSrc]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !safeSrc) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const handleSeek = (index: number) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const ratio = index / bars.length;
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  return (
    <div className="flex min-w-[215px] max-w-[280px] items-center gap-3 py-1">
      {safeSrc && <audio ref={audioRef} src={safeSrc} preload="metadata" />}

      <button
        type="button"
        onClick={togglePlay}
        disabled={!safeSrc}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
          isOwn
            ? 'bg-[#118746] text-white hover:bg-[#0D6E38] dark:bg-[#25D366] dark:text-[#071A0F] dark:hover:bg-[#3CE07A]'
            : 'bg-[#E6F5EC] text-[#0E7A3E] hover:bg-[#D4EEDF] dark:bg-[#1D3227] dark:text-[#25D366] dark:hover:bg-[#244031]'
        } disabled:opacity-40`}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
      </button>

      <div className="flex flex-1 flex-col gap-1.5">
        <div className="flex h-7 items-center gap-[3px]">
          {bars.map((amp, i) => {
            const filled = i / bars.length <= progress;
            return (
              <button
                key={i}
                type="button"
                onClick={() => handleSeek(i)}
                aria-label={`Seek to ${Math.round((i / bars.length) * 100)}%`}
                className="flex h-full flex-1 items-center justify-center"
              >
                <span
                  style={{ height: `${Math.max(22, Math.round(amp * 100))}%` }}
                  className={`w-[3px] rounded-full transition-colors ${
                    filled
                      ? 'bg-[#118746] dark:bg-[#25D366]'
                      : isOwn
                      ? 'bg-[#118746]/35 dark:bg-[#74B48C]/45'
                      : 'bg-[#6F8E7C]/40 dark:bg-[#6F8E7C]/45'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div
          className={`flex items-center justify-between font-mono text-[11px] tabular-nums ${
            isOwn
              ? 'text-[#2F6346] dark:text-[#95B5A2]'
              : 'text-[#5B7566] dark:text-[#95B5A2]'
          }`}
        >
          <span>{playing || currentTime > 0 ? formatDuration(currentTime) : formatDuration(duration)}</span>
        </div>
      </div>
    </div>
  );
};
