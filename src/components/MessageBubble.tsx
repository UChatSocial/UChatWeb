import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FileText,
  Forward,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Reply,
  ShieldAlert,
  SmilePlus,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { Message, Profile } from '../types/uchat';
import {
  formatMessageTime,
  isGifMessage,
  isGifVideoSource,
  isPrivateViewMessage,
  isPrivateViewOpened,
  isSafeImageDataUrl,
  isSafeMediaUrl,
  isServiceAccount,
  isStickerMessage,
  isVerifiedAccount,
  normalizeReactions,
} from '../lib/utils';
import { stripRichFormatting } from '../lib/richText';
import {
  decryptTextEnvelope,
  downloadOrOpenAttachment,
  getCachedDecryptedText,
  getCleanDownloadFileName,
  getFileBadgeLabel,
  isEncryptedTextEnvelope,
  isLikelyEncryptedUrl,
  resolveDecryptedMedia,
} from '../lib/e2eeMedia';
import { RichText } from './RichText';
import { DecryptedImage } from './DecryptedImage';
import { VerifiedBadge } from './VerifiedBadge';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  isGroup: boolean;
  convKind: 'direct' | 'group';
  conversationMemberUids: string[];
  syncedE2eeKey?: string | null;
  myUserId: string;
  senderProfile?: Profile;
  repliesDisabled?: boolean;
  onReply: (msg: Message) => void;
  onReact: (msg: Message, emoji: string) => void;
  onStar: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onDelete: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onOpenImage: (url: string, caption?: string | null, fileName?: string) => void;
  onJumpToMessage?: (messageId: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isOwn,
  isGroup,
  convKind,
  conversationMemberUids,
  syncedE2eeKey,
  myUserId,
  senderProfile,
  repliesDisabled = false,
  onReply,
  onReact,
  onStar,
  onEdit,
  onDelete,
  onForward,
  onOpenImage,
  onJumpToMessage,
}) => {
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [docActionBusy, setDocActionBusy] = useState<'open' | 'download' | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const bubbleWrapperRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);

  const cancelBubbleLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  useEffect(() => {
    return () => cancelBubbleLongPress();
  }, []);

  useEffect(() => {
    if (!actionsOpen && !showEmojiPicker) return;
    const handleOutside = (e: PointerEvent) => {
      if (bubbleWrapperRef.current && !bubbleWrapperRef.current.contains(e.target as Node)) {
        setActionsOpen(false);
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [actionsOpen, showEmojiPicker]);

  const memberUids =
    conversationMemberUids.length > 0 ? conversationMemberUids : message.member_uids || [];
  const memberUidsKey = memberUids.join(',');

  // Automatic decryption for Android e2ee:v1 / e2ee:v2 text & reply quotes (never shows raw ciphertext)
  const rawTextIsEncrypted = isEncryptedTextEnvelope(message.text);
  const cachedPlainText = rawTextIsEncrypted
    ? getCachedDecryptedText(message.text, message.conversation_id)
    : null;

  const [resolvedText, setResolvedText] = useState<string | null>(
    rawTextIsEncrypted ? cachedPlainText : message.text
  );
  const [textEncryptedUnavailable, setTextEncryptedUnavailable] = useState<boolean>(false);

  const rawReplyIsEncrypted = isEncryptedTextEnvelope(message.reply_to_text);
  const cachedReplyPlain = rawReplyIsEncrypted
    ? getCachedDecryptedText(message.reply_to_text, message.conversation_id)
    : null;
  const [resolvedReplyText, setResolvedReplyText] = useState<string | null>(
    rawReplyIsEncrypted ? cachedReplyPlain : message.reply_to_text
  );

  useEffect(() => {
    if (!rawTextIsEncrypted) {
      setResolvedText(message.text);
      setTextEncryptedUnavailable(false);
      return;
    }

    const cached = getCachedDecryptedText(message.text, message.conversation_id);
    if (cached !== null) {
      setResolvedText(cached);
      setTextEncryptedUnavailable(false);
      return;
    }

    let cancelled = false;
    setTextEncryptedUnavailable(false);
    decryptTextEnvelope(message.text, {
      conversationId: message.conversation_id,
      memberUids,
      convKind,
      syncedKeyB64: syncedE2eeKey,
    }).then((res) => {
      if (cancelled) return;
      if (!res.failed) {
        setResolvedText(res.text);
        setTextEncryptedUnavailable(false);
      } else {
        setResolvedText(null);
        setTextEncryptedUnavailable(true);
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.text, message.conversation_id, rawTextIsEncrypted, memberUidsKey, convKind, syncedE2eeKey]);

  useEffect(() => {
    if (!rawReplyIsEncrypted) {
      setResolvedReplyText(message.reply_to_text);
      return;
    }

    const cached = getCachedDecryptedText(message.reply_to_text, message.conversation_id);
    if (cached !== null) {
      setResolvedReplyText(cached);
      return;
    }

    let cancelled = false;
    decryptTextEnvelope(message.reply_to_text, {
      conversationId: message.conversation_id,
      memberUids,
      convKind,
      syncedKeyB64: syncedE2eeKey,
    }).then((res) => {
      if (cancelled) return;
      if (!res.failed) {
        setResolvedReplyText(res.text);
      } else {
        setResolvedReplyText('Encrypted message');
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.reply_to_text, message.conversation_id, rawReplyIsEncrypted, memberUidsKey, convKind, syncedE2eeKey]);

  const isPrivateView = isPrivateViewMessage(message);
  const privateViewOpened = isPrivateView && isPrivateViewOpened(message, myUserId);
  const isSticker = !isPrivateView && isStickerMessage(message);
  const isGif = !isPrivateView && !isSticker && isGifMessage(message);
  const isVideoGif = isGif && isGifVideoSource(message.media_url, message.media_name);
  const needsVideoResolve =
    !isPrivateView &&
    isSafeMediaUrl(message.media_url) &&
    (message.message_type === 'video' || isVideoGif);

  const [resolvedVideoUrl, setResolvedVideoUrl] = useState<string | null>(
    needsVideoResolve && !isLikelyEncryptedUrl(message.media_url)
      ? message.media_url
      : null
  );
  const [videoLocked, setVideoLocked] = useState(false);

  // Decrypt `.enc` incoming videos / video-encoded GIFs if present
  useEffect(() => {
    if (!needsVideoResolve || !message.media_url) {
      return;
    }
    if (!isLikelyEncryptedUrl(message.media_url)) {
      setResolvedVideoUrl(message.media_url);
      setVideoLocked(false);
      return;
    }

    let cancelled = false;
    resolveDecryptedMedia({
      messageId: message.id,
      mediaUrl: message.media_url,
      mediaName: message.media_name,
      conversationId: message.conversation_id,
      memberUids,
      convKind,
      syncedKeyB64: syncedE2eeKey,
      fallbackMime: 'video/mp4',
    }).then((res) => {
      if (cancelled) return;
      if (res.status === 'ready' && res.url) {
        setResolvedVideoUrl(res.url);
        setVideoLocked(false);
      } else if (res.status === 'encrypted_unavailable') {
        setVideoLocked(true);
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, message.message_type, message.media_url, message.media_name, message.conversation_id, memberUidsKey, convKind, syncedE2eeKey, needsVideoResolve]);

  const isStarred = Array.isArray(message.starred_by) && message.starred_by.includes(myUserId);
  const reactions = normalizeReactions(message.reactions);

  const otherDelivered = (message.delivered_to || []).some((uid) => uid !== myUserId);
  const otherRead = (message.read_by || []).some((uid) => uid !== myUserId);
  const hasInlineDataImage = isSafeImageDataUrl(message.media_url);
  const showImagePreview =
    !isPrivateView &&
    !isSticker &&
    !isVideoGif &&
    (hasInlineDataImage ||
      ((message.message_type === 'image' || isGif) && isSafeMediaUrl(message.media_url)));
  const isDocumentMessage =
    !isPrivateView &&
    !isSticker &&
    !isGif &&
    !hasInlineDataImage &&
    (message.message_type === 'document' || message.message_type === 'file');

  const isSenderService = isServiceAccount(senderProfile, message.sender_id, message.sender_name);
  const isSenderVerified = isVerifiedAccount(senderProfile, message.sender_id, message.sender_name);
  const resolvedSenderName =
    senderProfile?.display_name ||
    message.sender_name ||
    (isSenderService ? 'Service Notification' : senderProfile?.username ? `@${senderProfile.username}` : null);
  const showSenderHeader = !isOwn && Boolean(resolvedSenderName) && (isGroup || isSenderVerified);

  const displayText =
    !isPrivateView && resolvedText && !isEncryptedTextEnvelope(resolvedText) ? resolvedText : null;

  const docDisplayName = getCleanDownloadFileName(message.media_name, 'Document');
  const docBadgeLabel = getFileBadgeLabel(message.media_name);

  // Suppress redundant caption under document card if Android stored the filename as encrypted text
  const isRedundantDocCaption =
    isDocumentMessage &&
    Boolean(displayText) &&
    displayText!.trim().toLowerCase() === docDisplayName.trim().toLowerCase();

  // Suppress redundant "sticker"/"gif" placeholder text from Android
  const isRedundantMediaLabel =
    (isSticker &&
      Boolean(displayText) &&
      ['sticker', '[sticker]'].includes(displayText!.trim().toLowerCase())) ||
    (isGif &&
      Boolean(displayText) &&
      ['gif', '[gif]'].includes(displayText!.trim().toLowerCase()));

  const shouldRenderTextBody =
    !isPrivateView &&
    !isSticker &&
    !isRedundantMediaLabel &&
    message.message_type !== 'location' &&
    message.message_type !== 'contact' &&
    !isRedundantDocCaption &&
    (Boolean(displayText) || (rawTextIsEncrypted && !isDocumentMessage));

  const handleCopy = () => {
    if (displayText) {
      navigator.clipboard?.writeText(stripRichFormatting(displayText)).catch(() => {});
    }
  };

  const handleDocumentAction = async (mode: 'open' | 'download') => {
    if (!message.media_url || docActionBusy) return;
    setDocError(null);
    setDocActionBusy(mode);
    try {
      const res = await downloadOrOpenAttachment(
        {
          messageId: message.id,
          mediaUrl: message.media_url,
          mediaName: message.media_name,
          conversationId: message.conversation_id,
          memberUids,
          convKind,
          syncedKeyB64: syncedE2eeKey,
          fallbackMime: 'application/octet-stream',
        },
        mode,
        'document.pdf'
      );
      if (!res.ok) {
        setDocError(
          res.reason === 'encrypted_unavailable'
            ? 'Encrypted document — open on phone or re-link device to view'
            : 'Unable to open or download this document'
        );
      }
    } finally {
      setDocActionBusy(null);
    }
  };

  const replyPreviewText =
    resolvedReplyText && !isEncryptedTextEnvelope(resolvedReplyText)
      ? stripRichFormatting(resolvedReplyText).trim()
      : rawReplyIsEncrypted
      ? 'Encrypted message'
      : '';

  return (
    <div
      id={`msg-${message.id}`}
      className={`group relative flex w-full min-w-0 ${isOwn ? 'justify-end' : 'justify-start'}`}
    >
      <div
        ref={bubbleWrapperRef}
        className={`relative flex min-w-0 max-w-[85%] flex-col sm:max-w-[75%] lg:max-w-[65%] ${
          isOwn ? 'items-end' : 'items-start'
        }`}
      >
        {/* Hover / Long-Press Action Toolbar */}
        {!message.deleted && (
          <div
            className={`absolute -top-8 z-20 flex items-center gap-0.5 rounded-lg border border-[#DCE6E0] bg-white/95 p-1 shadow-md backdrop-blur-xs transition-opacity dark:border-[#22372B] dark:bg-[#0E1913]/95 dark:shadow-lg ${
              actionsOpen
                ? 'pointer-events-auto opacity-100'
                : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'
            } ${isOwn ? 'right-0' : 'left-0'}`}
          >
            <button
              type="button"
              onClick={() => {
                setShowEmojiPicker((v) => !v);
                setActionsOpen(false);
              }}
              title="React"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
            >
              <SmilePlus className="h-3.5 w-3.5" />
            </button>
            {!repliesDisabled && (
              <button
                type="button"
                onClick={() => {
                  onReply(message);
                  setActionsOpen(false);
                }}
                title="Reply"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Reply className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onStar(message);
                setActionsOpen(false);
              }}
              title={isStarred ? 'Unstar' : 'Star'}
              className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#EAF4EE] dark:hover:bg-[#192D22] ${
                isStarred ? 'text-amber-500 dark:text-amber-400' : 'text-[#547060] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:text-white'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} />
            </button>
            {!isPrivateView && (
              <button
                type="button"
                onClick={() => {
                  onForward(message);
                  setActionsOpen(false);
                }}
                title="Forward"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Forward className="h-3.5 w-3.5" />
              </button>
            )}
            {!isPrivateView && displayText && (
              <button
                type="button"
                onClick={() => {
                  handleCopy();
                  setActionsOpen(false);
                }}
                title="Copy text"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
            {isOwn && !isPrivateView && message.message_type === 'text' && displayText && (
              <button
                type="button"
                onClick={() => {
                  onEdit({ ...message, text: displayText });
                  setActionsOpen(false);
                }}
                title="Edit"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {isOwn && (
              <button
                type="button"
                onClick={() => {
                  onDelete(message);
                  setActionsOpen(false);
                }}
                title="Delete"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-red-50 hover:text-red-600 dark:text-[#9AB5A4] dark:hover:bg-red-950/60 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Quick Emoji Picker Popover */}
        {showEmojiPicker && !message.deleted && (
          <div
            className={`absolute -top-11 z-30 flex items-center gap-1 rounded-xl border border-[#DCE6E0] bg-white px-2 py-1 shadow-lg dark:border-[#243C2E] dark:bg-[#0F1B14] dark:shadow-xl ${
              isOwn ? 'right-0' : 'left-0'
            }`}
          >
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onReact(message, emoji);
                  setShowEmojiPicker(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-transform hover:scale-120 hover:bg-[#EAF4EE] dark:hover:bg-[#1B3124]"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Main Message Bubble */}
        <div
          onPointerDown={(e) => {
            if (message.deleted) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            cancelBubbleLongPress();
            pressStartRef.current = { x: e.clientX, y: e.clientY };
            longPressTimerRef.current = window.setTimeout(() => {
              longPressTimerRef.current = null;
              try {
                navigator.vibrate?.(15);
              } catch {
                // ignore
              }
              setActionsOpen(true);
            }, 450);
          }}
          onPointerMove={(e) => {
            if (!pressStartRef.current || longPressTimerRef.current === null) return;
            if (
              Math.abs(e.clientX - pressStartRef.current.x) > 10 ||
              Math.abs(e.clientY - pressStartRef.current.y) > 10
            ) {
              cancelBubbleLongPress();
            }
          }}
          onPointerUp={cancelBubbleLongPress}
          onPointerCancel={cancelBubbleLongPress}
          onPointerLeave={cancelBubbleLongPress}
          onContextMenu={(e) => {
            if (message.deleted) return;
            e.preventDefault();
            e.stopPropagation();
            cancelBubbleLongPress();
            setActionsOpen((v) => !v);
          }}
          className={`relative max-w-full min-w-0 overflow-hidden ${
            isSticker && !message.deleted
              ? 'bg-transparent p-1 shadow-none'
              : `rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-[1.48] shadow-xs ${
                  isOwn
                    ? 'rounded-br-sm border border-[#BCE8CC] bg-[#D9F7E4] text-[#0B2416] dark:border-transparent dark:bg-[#0B3D25] dark:text-[#ECF8F0]'
                    : 'rounded-bl-sm border border-[#DCE6E0] bg-white text-[#0D2016] dark:border-[#1B2B22] dark:bg-[#131F19] dark:text-[#E6F1EA]'
                }`
          } ${message._failed ? 'ring-1 ring-red-500/60' : ''}`}
        >
          {/* Sender Name (Groups & Verified Official Accounts) */}
          {showSenderHeader && (
            <div
              className={`mb-1 flex min-w-0 items-center gap-1 text-xs font-semibold text-[#0E7A3E] dark:text-[#4EE284] ${
                isSticker && !message.deleted
                  ? 'w-fit rounded-full bg-white/90 px-2.5 py-0.5 shadow-2xs dark:bg-[#131F19]/90'
                  : ''
              }`}
            >
              <span className="truncate">{resolvedSenderName}</span>
              {isSenderVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
            </div>
          )}

          {/* Forwarded Tag */}
          {message.forwarded && !message.deleted && !isPrivateView && (
            <div className="mb-1 flex items-center gap-1 text-[11px] italic text-[#4D6B59] dark:text-[#95B5A2]">
              <Forward className="h-3 w-3" />
              <span>Forwarded</span>
            </div>
          )}

          {/* Reply Quote */}
          {message.reply_to_id && !message.deleted && (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(message.reply_to_id!)}
              className={`mb-2 block w-full min-w-0 overflow-hidden rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                isOwn
                  ? 'bg-[#C4EED4]/85 hover:bg-[#B8E8CA] dark:bg-[#072918]/80 dark:hover:bg-[#072918]'
                  : 'bg-[#F2F6F4] hover:bg-[#E8F0EC] dark:bg-[#0C1510]/90 dark:hover:bg-[#0C1510]'
              }`}
            >
              <div className="truncate font-semibold text-[#0E7A3E] dark:text-[#25D366]">
                {message.reply_to_sender || 'Replied message'}
              </div>
              <div className="mt-0.5 truncate text-[#385745] dark:text-[#9CB8A7]">
                {replyPreviewText || 'Media attachment'}
              </div>
            </button>
          )}

          {/* Content Body */}
          {message.deleted ? (
            <p className="italic text-[#5B7566] dark:text-[#88A393]">This message was deleted</p>
          ) : isPrivateView ? (
            <div
              className={`flex min-w-[210px] max-w-[290px] items-center gap-3 rounded-xl px-3 py-2.5 ${
                privateViewOpened
                  ? isOwn
                    ? 'bg-[#C6EED6]/65 dark:bg-black/20'
                    : 'bg-[#F2F6F4] dark:bg-black/25'
                  : isOwn
                  ? 'bg-[#BCE9CD]/75 dark:bg-[#072918]/75'
                  : 'bg-[#ECF7F0] dark:bg-[#0E2418]'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-dashed ${
                  privateViewOpened
                    ? 'border-[#8AA494] text-[#5B7566] dark:border-[#496354] dark:text-[#88A393]'
                    : 'border-[#118746] text-[#118746] dark:border-[#25D366] dark:text-[#25D366]'
                }`}
              >
                {privateViewOpened ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <span className="font-mono text-xs font-bold leading-none">1</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className={`text-sm font-semibold leading-snug ${
                    privateViewOpened
                      ? 'italic text-[#4D6858] dark:text-[#8DAA99]'
                      : 'text-[#0B2416] dark:text-[#ECF8F0]'
                  }`}
                >
                  {privateViewOpened ? 'Opened' : 'Open Private View on UChat App'}
                </div>
                {!privateViewOpened && (
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#3F634E] dark:text-[#8DB39D]">
                    <ShieldAlert className="h-3 w-3 shrink-0" />
                    <span className="truncate">Protected from screenshots</span>
                  </div>
                )}
              </div>
            </div>
          ) : isSticker && message.media_url ? (
            <div className="flex flex-col items-end">
              <DecryptedImage
                messageId={message.id}
                mediaUrl={message.media_url}
                mediaName={message.media_name}
                conversationId={message.conversation_id}
                memberUids={memberUids}
                convKind={convKind}
                syncedKeyB64={syncedE2eeKey}
                variant="sticker"
              />
            </div>
          ) : (
            <div className="min-w-0 max-w-full space-y-1.5">
              {showImagePreview && message.media_url && (
                <DecryptedImage
                  messageId={message.id}
                  mediaUrl={message.media_url}
                  mediaName={message.media_name}
                  caption={displayText}
                  conversationId={message.conversation_id}
                  memberUids={memberUids}
                  convKind={convKind}
                  syncedKeyB64={syncedE2eeKey}
                  variant={isGif ? 'gif' : 'photo'}
                  onOpenImage={onOpenImage}
                />
              )}

              {!hasInlineDataImage && isVideoGif && isSafeMediaUrl(message.media_url) && (
                videoLocked ? (
                  <div className="flex max-w-[280px] items-center gap-2.5 rounded-xl border border-[#CBE0D3] bg-[#EEF6F1] px-3.5 py-3 text-xs text-[#3C5B49] dark:border-[#21372B] dark:bg-black/25 dark:text-[#98B7A5]">
                    <Lock className="h-4 w-4 shrink-0 text-[#118746] dark:text-[#25D366]" />
                    <span>Encrypted GIF — open on phone or re-link device to view</span>
                  </div>
                ) : resolvedVideoUrl ? (
                  <div className="relative overflow-hidden rounded-xl">
                    <video
                      src={resolvedVideoUrl}
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="max-h-72 w-full rounded-xl bg-black/5 object-cover"
                    />
                    <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white backdrop-blur-xs">
                      GIF
                    </span>
                  </div>
                ) : (
                  <div className="flex h-36 w-56 items-center justify-center gap-2 rounded-xl bg-black/5 text-xs text-[#4E6B5A] dark:bg-black/25 dark:text-[#8DAA99]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />
                    <span>Loading GIF…</span>
                  </div>
                )
              )}

              {!hasInlineDataImage && !isVideoGif && message.message_type === 'video' && isSafeMediaUrl(message.media_url) && (
                videoLocked ? (
                  <div className="flex max-w-[280px] items-center gap-2.5 rounded-xl border border-[#CBE0D3] bg-[#EEF6F1] px-3.5 py-3 text-xs text-[#3C5B49] dark:border-[#21372B] dark:bg-black/25 dark:text-[#98B7A5]">
                    <Lock className="h-4 w-4 shrink-0 text-[#118746] dark:text-[#25D366]" />
                    <span>Encrypted video — open on phone or re-link device to view</span>
                  </div>
                ) : resolvedVideoUrl ? (
                  <video
                    src={resolvedVideoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-80 w-full rounded-xl bg-black"
                  />
                ) : (
                  <div className="flex h-36 w-56 items-center justify-center gap-2 rounded-xl bg-black/5 text-xs text-[#4E6B5A] dark:bg-black/25 dark:text-[#8DAA99]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />
                    <span>Decrypting video…</span>
                  </div>
                )
              )}

              {!hasInlineDataImage && (message.message_type === 'voice' || message.message_type === 'audio') && (
                <VoiceMessagePlayer
                  messageId={message.id}
                  src={message.media_url}
                  mediaName={message.media_name}
                  durationSec={message.media_duration_sec}
                  waveform={message.waveform}
                  isOwn={isOwn}
                  conversationId={message.conversation_id}
                  memberUids={memberUids}
                  convKind={convKind}
                  syncedKeyB64={syncedE2eeKey}
                />
              )}

              {isDocumentMessage && (
                <div className="min-w-0 max-w-full space-y-1.5">
                  <div
                    className={`flex w-full min-w-0 max-w-[340px] flex-wrap items-center gap-2.5 rounded-xl p-2.5 sm:flex-nowrap ${
                      isOwn ? 'bg-[#C4EED4]/75 dark:bg-black/25' : 'bg-[#F2F6F4] dark:bg-black/25'
                    }`}
                  >
                    <div className="relative flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-[#E6F6EC] text-[#0E7A3E] dark:bg-[#1C3628] dark:text-[#25D366]">
                      <FileText className="h-4 w-4" />
                      <span className="mt-0.5 font-mono text-[8px] font-bold tracking-tight">
                        {docBadgeLabel}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-sm font-medium text-[#0D2016] dark:text-white"
                        title={docDisplayName}
                      >
                        {docDisplayName}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#547060] dark:text-[#8DAA99]">
                        <span className="font-mono font-semibold text-[#118746] dark:text-[#4EE284]">
                          {docBadgeLabel}
                        </span>
                        <span>·</span>
                        <span className="truncate">
                          {isLikelyEncryptedUrl(message.media_url)
                            ? 'Encrypted document'
                            : 'Document'}
                        </span>
                      </div>
                    </div>

                    {isSafeMediaUrl(message.media_url) && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDocumentAction('open')}
                          disabled={docActionBusy !== null}
                          title={`Open ${docDisplayName}`}
                          className="flex h-8 items-center gap-1 rounded-lg bg-white px-2 text-xs font-medium text-[#1E3B2B] transition-colors hover:bg-[#E4F4EA] hover:text-[#0B6633] disabled:opacity-60 dark:bg-[#1A3325] dark:text-[#C8DFD1] dark:hover:bg-[#224231] dark:hover:text-white"
                        >
                          {docActionBusy === 'open' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ExternalLink className="h-3.5 w-3.5" />
                          )}
                          <span>Open</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDocumentAction('download')}
                          disabled={docActionBusy !== null}
                          title={`Download ${docDisplayName}`}
                          aria-label={`Download ${docDisplayName}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#1E3B2B] transition-colors hover:bg-[#25D366] hover:text-[#071A0F] disabled:opacity-60 dark:bg-[#1A3325] dark:text-[#C8DFD1] dark:hover:bg-[#25D366] dark:hover:text-[#071A0F]"
                        >
                          {docActionBusy === 'download' ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {docError && (
                    <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      <span>{docError}</span>
                    </div>
                  )}
                </div>
              )}

              {message.message_type === 'location' && (
                <div
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 ${
                    isOwn ? 'bg-[#C4EED4]/70 dark:bg-black/20' : 'bg-[#F2F6F4] dark:bg-black/20'
                  }`}
                >
                  <MapPin className="h-5 w-5 shrink-0 text-[#118746] dark:text-[#25D366]" />
                  <div className="min-w-0 break-words text-sm text-[#0D2016] dark:text-[#D8EAE0]">
                    {stripRichFormatting(displayText) || 'Shared location'}
                  </div>
                </div>
              )}

              {message.message_type === 'contact' && (
                <div
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 ${
                    isOwn ? 'bg-[#C4EED4]/70 dark:bg-black/20' : 'bg-[#F2F6F4] dark:bg-black/20'
                  }`}
                >
                  <UserRound className="h-5 w-5 shrink-0 text-[#118746] dark:text-[#25D366]" />
                  <div className="min-w-0 break-words text-sm text-[#0D2016] dark:text-[#D8EAE0]">
                    {stripRichFormatting(displayText) || 'Shared contact'}
                  </div>
                </div>
              )}

              {shouldRenderTextBody && (
                displayText ? (
                  <div className="min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
                    <RichText text={displayText} />
                  </div>
                ) : textEncryptedUnavailable ? (
                  <div className="flex items-center gap-1.5 text-xs italic text-[#547060] dark:text-[#8DAA99]">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>Encrypted message — open on phone to view</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs text-[#547060] dark:text-[#8DAA99]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Decrypting message…</span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Footer Timestamp, Star, Edited & Delivery/Read Ticks */}
          <div
            className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] ${
              isSticker && !message.deleted
                ? 'ml-auto w-fit rounded-full bg-white/90 px-2 py-0.5 text-[#3B5B48] shadow-2xs dark:bg-[#131F19]/90 dark:text-[#9FC0AC]'
                : isOwn
                ? 'text-[#2F6346] dark:text-[#90B39E]'
                : 'text-[#5B7566] dark:text-[#90B39E]'
            }`}
          >
            {isStarred && <Star className="h-3 w-3 fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400" />}
            {message.edited && !message.deleted && <span>Edited</span>}
            <span className="font-mono tabular-nums">{formatMessageTime(message.created_at)}</span>
            {isOwn && !message.deleted && (
              <span className="inline-flex items-center" title={otherRead ? 'Read' : otherDelivered ? 'Delivered' : 'Sent'}>
                {message._pending ? (
                  <Clock className="h-3.5 w-3.5 text-[#3B6D51] dark:text-[#85A692]" />
                ) : otherRead ? (
                  <CheckCheck className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#53E2FF]" />
                ) : otherDelivered ? (
                  <CheckCheck className="h-3.5 w-3.5 text-[#3B6D51] dark:text-[#97B8A5]" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-[#3B6D51] dark:text-[#97B8A5]" />
                )}
              </span>
            )}
          </div>
        </div>

        {/* Reactions Strip */}
        {reactions.length > 0 && !message.deleted && (
          <div
            className={`mt-1 flex flex-wrap gap-1 ${isOwn ? 'justify-end' : 'justify-start'}`}
          >
            {reactions.map(({ emoji, userIds }) => {
              const mine = userIds.includes(myUserId);
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onReact(message, emoji)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors ${
                    mine
                      ? 'border-[#118746]/50 bg-[#DCF5E5] text-[#0B2416] dark:border-[#25D366]/60 dark:bg-[#0D2E1C] dark:text-white'
                      : 'border-[#D4E2DA] bg-white text-[#294334] hover:border-[#118746]/40 dark:border-[#1E3126] dark:bg-[#111C16] dark:text-[#C6DACD] dark:hover:border-[#2E4C3B]'
                  }`}
                >
                  <span>{emoji}</span>
                  {userIds.length > 1 && (
                    <span className="font-mono text-[11px] tabular-nums">{userIds.length}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
