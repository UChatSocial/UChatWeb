import React, { useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Forward,
  MapPin,
  Pencil,
  Reply,
  SmilePlus,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { Message, Profile } from '../types/uchat';
import {
  formatMessageTime,
  getMediaDownloadUrl,
  isSafeExternalUrl,
  isSafeImageDataUrl,
  isSafeMediaUrl,
  isServiceAccount,
  isVerifiedAccount,
  normalizeReactions,
} from '../lib/utils';
import { VerifiedBadge } from './VerifiedBadge';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const URL_SPLIT_REGEX = /(https?:\/\/[^\s<]+)/g;

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  isGroup: boolean;
  myUserId: string;
  senderProfile?: Profile;
  repliesDisabled?: boolean;
  onReply: (msg: Message) => void;
  onReact: (msg: Message, emoji: string) => void;
  onStar: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onDelete: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onOpenImage: (url: string, caption?: string | null) => void;
  onJumpToMessage?: (messageId: string) => void;
}

function renderSafeTextWithLinks(text: string): React.ReactNode {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, idx) => {
    if (part.startsWith('http://') || part.startsWith('https://')) {
      if (isSafeExternalUrl(part)) {
        return (
          <a
            key={idx}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[#118746]/60 underline-offset-2 hover:text-[#0B6633] dark:decoration-[#25D366]/60 dark:hover:text-[#6FF2A0]"
          >
            {part}
          </a>
        );
      }
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isOwn,
  isGroup,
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

  const isStarred = Array.isArray(message.starred_by) && message.starred_by.includes(myUserId);
  const reactions = normalizeReactions(message.reactions);

  const otherDelivered = (message.delivered_to || []).some((uid) => uid !== myUserId);
  const otherRead = (message.read_by || []).some((uid) => uid !== myUserId);
  const hasInlineDataImage = isSafeImageDataUrl(message.media_url);
  const showImagePreview =
    hasInlineDataImage || (message.message_type === 'image' && isSafeMediaUrl(message.media_url));
  const isSenderService = isServiceAccount(senderProfile, message.sender_id, message.sender_name);
  const isSenderVerified = isVerifiedAccount(senderProfile, message.sender_id, message.sender_name);
  const resolvedSenderName =
    senderProfile?.display_name ||
    message.sender_name ||
    (isSenderService ? 'Service Notification' : senderProfile?.username ? `@${senderProfile.username}` : null);
  const showSenderHeader = !isOwn && Boolean(resolvedSenderName) && (isGroup || isSenderVerified);

  const handleCopy = () => {
    if (message.text) {
      navigator.clipboard?.writeText(message.text).catch(() => {});
    }
  };

  return (
    <div
      id={`msg-${message.id}`}
      className={`group relative flex w-full ${isOwn ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`relative max-w-[82%] sm:max-w-[70%] lg:max-w-[60%] ${
          isOwn ? 'items-end' : 'items-start'
        } flex flex-col`}
      >
        {/* Hover Action Toolbar */}
        {!message.deleted && (
          <div
            className={`pointer-events-none absolute -top-8 z-20 flex items-center gap-0.5 rounded-lg border border-[#DCE6E0] bg-white/95 p-1 opacity-0 shadow-md backdrop-blur-xs transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 dark:border-[#22372B] dark:bg-[#0E1913]/95 dark:shadow-lg ${
              isOwn ? 'right-0' : 'left-0'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowEmojiPicker((v) => !v)}
              title="React"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
            >
              <SmilePlus className="h-3.5 w-3.5" />
            </button>
            {!repliesDisabled && (
              <button
                type="button"
                onClick={() => onReply(message)}
                title="Reply"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Reply className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onStar(message)}
              title={isStarred ? 'Unstar' : 'Star'}
              className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#EAF4EE] dark:hover:bg-[#192D22] ${
                isStarred ? 'text-amber-500 dark:text-amber-400' : 'text-[#547060] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:text-white'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onForward(message)}
              title="Forward"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
            >
              <Forward className="h-3.5 w-3.5" />
            </button>
            {message.text && (
              <button
                type="button"
                onClick={handleCopy}
                title="Copy text"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
            {isOwn && message.message_type === 'text' && (
              <button
                type="button"
                onClick={() => onEdit(message)}
                title="Edit"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#EAF4EE] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#192D22] dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {isOwn && (
              <button
                type="button"
                onClick={() => onDelete(message)}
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
          className={`relative rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-[1.48] shadow-xs ${
            isOwn
              ? 'rounded-br-sm border border-[#BCE8CC] bg-[#D9F7E4] text-[#0B2416] dark:border-transparent dark:bg-[#0B3D25] dark:text-[#ECF8F0]'
              : 'rounded-bl-sm border border-[#DCE6E0] bg-white text-[#0D2016] dark:border-[#1B2B22] dark:bg-[#131F19] dark:text-[#E6F1EA]'
          } ${message._failed ? 'ring-1 ring-red-500/60' : ''}`}
        >
          {/* Sender Name (Groups & Verified Official Accounts) */}
          {showSenderHeader && (
            <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-[#0E7A3E] dark:text-[#4EE284]">
              <span className="truncate">{resolvedSenderName}</span>
              {isSenderVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
            </div>
          )}

          {/* Forwarded Tag */}
          {message.forwarded && !message.deleted && (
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
              className={`mb-2 block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                isOwn
                  ? 'bg-[#C4EED4]/85 hover:bg-[#B8E8CA] dark:bg-[#072918]/80 dark:hover:bg-[#072918]'
                  : 'bg-[#F2F6F4] hover:bg-[#E8F0EC] dark:bg-[#0C1510]/90 dark:hover:bg-[#0C1510]'
              }`}
            >
              <div className="font-semibold text-[#0E7A3E] dark:text-[#25D366]">
                {message.reply_to_sender || 'Replied message'}
              </div>
              <div className="mt-0.5 truncate text-[#385745] dark:text-[#9CB8A7]">
                {message.reply_to_text || 'Media attachment'}
              </div>
            </button>
          )}

          {/* Content Body */}
          {message.deleted ? (
            <p className="italic text-[#5B7566] dark:text-[#88A393]">This message was deleted</p>
          ) : (
            <div className="space-y-1.5">
              {showImagePreview && message.media_url && (
                <button
                  type="button"
                  onClick={() => onOpenImage(message.media_url!, message.text)}
                  className="block overflow-hidden rounded-xl"
                >
                  <img
                    src={message.media_url}
                    alt={message.media_name || 'Image attachment'}
                    referrerPolicy="no-referrer"
                    className="max-h-80 w-full rounded-xl object-cover transition-transform duration-200 hover:scale-[1.01]"
                  />
                </button>
              )}

              {!hasInlineDataImage && message.message_type === 'video' && isSafeMediaUrl(message.media_url) && (
                <video
                  src={message.media_url!}
                  controls
                  playsInline
                  preload="metadata"
                  className="max-h-80 w-full rounded-xl bg-black"
                />
              )}

              {!hasInlineDataImage && (message.message_type === 'voice' || message.message_type === 'audio') && (
                <VoiceMessagePlayer
                  src={message.media_url}
                  durationSec={message.media_duration_sec}
                  waveform={message.waveform}
                  isOwn={isOwn}
                />
              )}

              {!hasInlineDataImage && message.message_type === 'document' && (
                <div
                  className={`flex items-center gap-3 rounded-xl p-2.5 ${
                    isOwn ? 'bg-[#C4EED4]/70 dark:bg-black/20' : 'bg-[#F2F6F4] dark:bg-black/20'
                  }`}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E6F6EC] text-[#0E7A3E] dark:bg-[#1C3628] dark:text-[#25D366]">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[#0D2016] dark:text-white">
                      {message.media_name || 'Document'}
                    </div>
                    <div className="text-[11px] text-[#547060] dark:text-[#8DAA99]">Attachment</div>
                  </div>
                  {(() => {
                    const downloadHref = getMediaDownloadUrl(message.media_url, message.media_name);
                    if (!downloadHref) return null;
                    return (
                      <a
                        href={downloadHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={message.media_name || 'document'}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#1E3B2B] hover:bg-[#25D366] hover:text-[#071A0F] dark:bg-[#1A3325] dark:text-[#C8DFD1] dark:hover:bg-[#25D366] dark:hover:text-[#071A0F]"
                        title="Download document"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                    );
                  })()}
                </div>
              )}

              {message.message_type === 'location' && (
                <div
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 ${
                    isOwn ? 'bg-[#C4EED4]/70 dark:bg-black/20' : 'bg-[#F2F6F4] dark:bg-black/20'
                  }`}
                >
                  <MapPin className="h-5 w-5 shrink-0 text-[#118746] dark:text-[#25D366]" />
                  <div className="text-sm text-[#0D2016] dark:text-[#D8EAE0]">{message.text || 'Shared location'}</div>
                </div>
              )}

              {message.message_type === 'contact' && (
                <div
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 ${
                    isOwn ? 'bg-[#C4EED4]/70 dark:bg-black/20' : 'bg-[#F2F6F4] dark:bg-black/20'
                  }`}
                >
                  <UserRound className="h-5 w-5 shrink-0 text-[#118746] dark:text-[#25D366]" />
                  <div className="text-sm text-[#0D2016] dark:text-[#D8EAE0]">{message.text || 'Shared contact'}</div>
                </div>
              )}

              {message.text &&
                message.message_type !== 'location' &&
                message.message_type !== 'contact' && (
                  <p className="whitespace-pre-wrap break-words">
                    {renderSafeTextWithLinks(message.text)}
                  </p>
                )}
            </div>
          )}

          {/* Footer Timestamp, Star, Edited & Delivery/Read Ticks */}
          <div
            className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] ${
              isOwn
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
