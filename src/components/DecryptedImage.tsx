import React, { useEffect, useState } from 'react';
import { ImageOff, Loader2, Lock } from 'lucide-react';
import {
  getCachedMediaEntry,
  getCleanDownloadFileName,
  resolveDecryptedMedia,
} from '../lib/e2eeMedia';
import { isSafeImageDataUrl } from '../lib/utils';

interface DecryptedImageProps {
  messageId: string;
  mediaUrl: string;
  mediaName?: string | null;
  caption?: string | null;
  conversationId: string;
  memberUids: string[];
  convKind?: string;
  syncedKeyB64?: string | null;
  compact?: boolean;
  variant?: 'photo' | 'gif' | 'sticker';
  onOpenImage?: (resolvedUrl: string, caption?: string | null, fileName?: string) => void;
}

export const DecryptedImage: React.FC<DecryptedImageProps> = ({
  messageId,
  mediaUrl,
  mediaName,
  caption,
  conversationId,
  memberUids,
  convKind,
  syncedKeyB64,
  compact = false,
  variant = 'photo',
  onOpenImage,
}) => {
  const fallbackMime =
    variant === 'gif' ? 'image/gif' : variant === 'sticker' ? 'image/webp' : 'image/jpeg';
  const isInlineData = isSafeImageDataUrl(mediaUrl);
  const initialCached = !isInlineData
    ? getCachedMediaEntry({
        messageId,
        mediaUrl,
        mediaName,
        conversationId,
        memberUids,
        convKind,
        syncedKeyB64,
        fallbackMime,
      })
    : null;

  const [status, setStatus] = useState<'loading' | 'ready' | 'encrypted_unavailable' | 'error'>(
    isInlineData || initialCached ? 'ready' : 'loading'
  );
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    isInlineData ? mediaUrl : initialCached?.url ?? null
  );

  const memberUidsKey = memberUids.join(',');

  useEffect(() => {
    if (isInlineData) {
      setResolvedUrl(mediaUrl);
      setStatus('ready');
      return;
    }

    let cancelled = false;
    const cached = getCachedMediaEntry({
      messageId,
      mediaUrl,
      mediaName,
      conversationId,
      memberUids,
      convKind,
      syncedKeyB64,
      fallbackMime,
    });

    if (cached) {
      setResolvedUrl(cached.url);
      setStatus('ready');
      return;
    }

    setStatus('loading');
    resolveDecryptedMedia({
      messageId,
      mediaUrl,
      mediaName,
      conversationId,
      memberUids,
      convKind,
      syncedKeyB64,
      fallbackMime,
    }).then((res) => {
      if (cancelled) return;
      if (res.status === 'ready' && res.url) {
        setResolvedUrl(res.url);
        setStatus('ready');
      } else if (res.status === 'encrypted_unavailable') {
        setStatus('encrypted_unavailable');
      } else {
        setStatus('error');
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId, mediaUrl, mediaName, conversationId, memberUidsKey, convKind, syncedKeyB64, isInlineData]);

  const defaultFileName =
    variant === 'gif'
      ? 'uchat-gif.gif'
      : variant === 'sticker'
      ? 'uchat-sticker.webp'
      : 'uchat-image.jpg';
  const cleanFileName = getCleanDownloadFileName(mediaName, defaultFileName);

  if (status === 'loading') {
    if (compact) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#EAF2ED] dark:bg-[#14231B]">
          <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />
        </div>
      );
    }
    if (variant === 'sticker') {
      return (
        <div className="flex h-36 w-36 items-center justify-center rounded-2xl bg-black/5 text-xs text-[#4E6B5A] dark:bg-white/5 dark:text-[#8DAA99]">
          <Loader2 className="h-5 w-5 animate-spin text-[#118746] dark:text-[#25D366]" />
        </div>
      );
    }
    return (
      <div className="flex h-44 w-60 items-center justify-center gap-2 rounded-xl bg-black/5 text-xs text-[#4E6B5A] dark:bg-black/25 dark:text-[#8DAA99]">
        <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />
        <span>{variant === 'gif' ? 'Loading GIF…' : 'Decrypting photo…'}</span>
      </div>
    );
  }

  if (status === 'encrypted_unavailable') {
    if (compact) {
      return (
        <div
          title="Encrypted photo — open on phone or re-link device to view"
          className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#EAF2ED] p-1 text-center text-[#547060] dark:bg-[#14231B] dark:text-[#8DAA99]"
        >
          <Lock className="h-4 w-4" />
          <span className="text-[9px] leading-tight">Encrypted</span>
        </div>
      );
    }
    return (
      <div className="flex max-w-[280px] items-center gap-2.5 rounded-xl border border-[#CBE0D3] bg-[#EEF6F1] px-3.5 py-3 text-xs text-[#3C5B49] dark:border-[#21372B] dark:bg-black/25 dark:text-[#98B7A5]">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/80 text-[#118746] dark:bg-[#172B20] dark:text-[#25D366]">
          <Lock className="h-4 w-4" />
        </div>
        <span className="leading-snug">
          Encrypted photo — open on phone or re-link device to view
        </span>
      </div>
    );
  }

  if (status === 'error' || !resolvedUrl) {
    if (compact) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#EAF2ED] text-[#6B8576] dark:bg-[#14231B] dark:text-[#789685]">
          <ImageOff className="h-4 w-4" />
        </div>
      );
    }
    return (
      <div className="flex max-w-[260px] items-center gap-2.5 rounded-xl border border-[#DCE6E0] bg-[#F2F6F4] px-3.5 py-3 text-xs text-[#547060] dark:border-[#21372B] dark:bg-black/25 dark:text-[#8DAA99]">
        <ImageOff className="h-4 w-4 shrink-0" />
        <span>Unable to load image</span>
      </div>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onOpenImage?.(resolvedUrl, caption, cleanFileName)}
        className="relative h-full w-full overflow-hidden"
      >
        <img
          src={resolvedUrl}
          alt={cleanFileName}
          referrerPolicy="no-referrer"
          className={`h-full w-full ${variant === 'sticker' ? 'object-contain' : 'object-cover'}`}
        />
        {variant === 'gif' && (
          <span className="pointer-events-none absolute top-1 left-1 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-white">
            GIF
          </span>
        )}
      </button>
    );
  }

  if (variant === 'sticker') {
    return (
      <img
        src={resolvedUrl}
        alt={cleanFileName}
        referrerPolicy="no-referrer"
        className="h-36 w-36 max-w-[180px] object-contain drop-shadow-xs sm:h-44 sm:w-44"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenImage?.(resolvedUrl, caption, cleanFileName)}
      className="relative block overflow-hidden rounded-xl"
    >
      <img
        src={resolvedUrl}
        alt={cleanFileName}
        referrerPolicy="no-referrer"
        className="max-h-80 w-full rounded-xl object-cover transition-transform duration-200 hover:scale-[1.01]"
      />
      {variant === 'gif' && (
        <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white backdrop-blur-xs">
          GIF
        </span>
      )}
    </button>
  );
};
