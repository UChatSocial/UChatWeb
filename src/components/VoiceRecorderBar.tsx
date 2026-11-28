import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Trash2 } from 'lucide-react';
import { formatDuration } from '../lib/utils';

interface VoiceRecorderBarProps {
  onSendVoice: (blob: Blob, durationSec: number, waveform: number[]) => Promise<void>;
  onCancel: () => void;
}

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  onSendVoice,
  onCancel,
}) => {
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(Array(24).fill(0.15));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const samplesRef = useRef<number[]>([]);
  const startedAtRef = useRef<number>(Date.now());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        startedAtRef.current = Date.now();

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        recorderRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.start(200);

        // Live waveform analyzer
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          let lastSample = 0;
          const tick = (now: number) => {
            if (!active) return;
            if (now - lastSample > 90) {
              lastSample = now;
              analyser.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i++) sum += data[i];
              const avg = Math.min(1, Math.max(0.12, (sum / data.length) / 140));
              samplesRef.current.push(Number(avg.toFixed(2)));
              setLevels((prev) => [...prev.slice(1), avg]);
            }
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        } catch {
          // AudioContext optional
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Microphone permission denied.'
          );
        }
      }
    }

    start();

    const timer = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 500);

    return () => {
      active = false;
      window.clearInterval(timer);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleStopAndSend = async () => {
    const recorder = recorderRef.current;
    if (!recorder || sending) return;
    setSending(true);

    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));

    const blob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
      };
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
      }
    });

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
    }

    // Downsample waveform to 24 points for compact DB storage
    const raw = samplesRef.current;
    const waveform: number[] = [];
    if (raw.length > 0) {
      const target = 24;
      for (let i = 0; i < target; i++) {
        const idx = Math.floor((i / target) * raw.length);
        waveform.push(raw[idx] ?? 0.25);
      }
    }

    try {
      await onSendVoice(blob, elapsedSec, waveform);
    } finally {
      setSending(false);
    }
  };

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-500/30 dark:bg-red-950/30 dark:text-red-200">
        <span>{error}</span>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 dark:bg-red-900/50 dark:hover:bg-red-800"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center gap-3 rounded-xl border border-[#118746]/35 bg-[#EEF8F2] px-3 py-2 dark:border-[#25D366]/35 dark:bg-[#0C1D14]">
      <button
        type="button"
        onClick={onCancel}
        disabled={sending}
        title="Discard recording"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 transition-colors hover:bg-red-100 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
      >
        <Trash2 className="h-4 w-4" />
      </button>

      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden="true" />
        <span className="font-mono text-xs font-medium text-[#0D2016] tabular-nums dark:text-white">
          {formatDuration(seconds)}
        </span>
      </div>

      <div className="flex h-7 flex-1 items-center gap-[3px] overflow-hidden px-1">
        {levels.map((lv, i) => (
          <span
            key={i}
            style={{ height: `${Math.max(18, Math.round(lv * 100))}%` }}
            className="w-[3px] flex-1 rounded-full bg-[#118746]/80 transition-all duration-100 dark:bg-[#25D366]/80"
          />
        ))}
      </div>

      <button
        type="button"
        onClick={handleStopAndSend}
        disabled={sending}
        title="Send voice note"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#25D366] text-[#071A0F] transition-colors hover:bg-[#20BD5A] disabled:opacity-50"
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
      </button>
    </div>
  );
};
