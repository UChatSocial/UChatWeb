import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowLeft,
  Bell,
  BellOff,
  Download,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  Mic,
  Phone,
  Pin,
  Search,
  Send,
  Smile,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  CallType,
  ChatPref,
  Conversation,
  Message,
  MessageType,
  Profile,
} from '../types/uchat';
import {
  formatDateDivider,
  formatLastSeen,
  getConversationAvatar,
  getConversationDisplayName,
  getPeerUid,
  isAdminAccount,
  isAffiliateAccount,
  isOfficialRestrictedAccount,
  isSafeImageDataUrl,
  isSafeMediaUrl,
  isServiceAccount,
  isTypingActive,
  isVerifiedAccount,
} from '../lib/utils';
import { stripRichFormatting } from '../lib/richText';
import {
  getFileBadgeLabel,
  isEncryptedTextEnvelope,
  triggerObjectUrlDownload,
} from '../lib/e2eeMedia';
import { Avatar } from './Avatar';
import { DecryptedImage } from './DecryptedImage';
import { MessageBubble } from './MessageBubble';
import { RichText } from './RichText';
import { VerifiedBadge } from './VerifiedBadge';
import { VoiceRecorderBar } from './VoiceRecorderBar';

const COMPOSER_EMOJIS = [
  '😀', '😂', '🥰', '😎', '🤔', '🙌', '🔥', '✨',
  '👍', '❤️', '🎉', '🙏', '💯', '🚀', '⚡', '🌿',
  '👏', '🤝', '😅', '😢', '😮', '🤩', '🫶', '✅',
];

const VIDEO_FILE_EXTENSIONS = new Set([
  'mp4',
  'mov',
  'avi',
  'mkv',
  'webm',
  'm4v',
  '3gp',
  'wmv',
  'flv',
  'mpeg',
  'mpg',
  'ogv',
]);

function isVideoFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('video/')) return true;
  const parts = file.name.toLowerCase().split('.');
  if (parts.length > 1 && VIDEO_FILE_EXTENSIONS.has(parts[parts.length - 1])) {
    return true;
  }
  return false;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface PendingAttachment {
  file: File;
  type: 'image' | 'document';
  previewUrl?: string;
}

interface ChatPaneProps {
  conversation: Conversation;
  messages: Message[];
  loadingMessages: boolean;
  myUserId: string;
  profilesById: Record<string, Profile>;
  chatPref?: ChatPref;
  syncedE2eeKey?: string | null;
  onBackMobile: () => void;
  onSendText: (text: string, replyTo: Message | null) => Promise<void>;
  onSendMedia: (
    file: Blob,
    messageType: Extract<MessageType, 'image' | 'document' | 'voice'>,
    meta: {
      fileName?: string;
      caption?: string;
      durationSec?: number;
      waveform?: number[];
      onProgress?: (percent: number) => void;
    },
    replyTo: Message | null
  ) => Promise<void>;
  onEditMessage: (msg: Message, newText: string) => Promise<void>;
  onDeleteMessage: (msg: Message) => Promise<void>;
  onReactMessage: (msg: Message, emoji: string) => Promise<void>;
  onStarMessage: (msg: Message) => Promise<void>;
  onForwardMessage: (msg: Message) => void;
  onTypingActivity: () => void;
  onTogglePref: (field: 'pinned' | 'muted' | 'archived') => void;
  onDeleteConversation?: () => void;
  onStartCall: (peerId: string, callType: CallType) => void;
}

export const ChatPane: React.FC<ChatPaneProps> = ({
  conversation,
  messages,
  loadingMessages,
  myUserId,
  profilesById,
  chatPref,
  syncedE2eeKey,
  onBackMobile,
  onSendText,
  onSendMedia,
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  onStarMessage,
  onForwardMessage,
  onTypingActivity,
  onTogglePref,
  onDeleteConversation,
  onStartCall,
}) => {
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showEmojiMenu, setShowEmojiMenu] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const [lightbox, setLightbox] = useState<{
    url: string;
    caption?: string | null;
    fileName?: string;
    isProfilePicture?: boolean;
  } | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const prevConvIdRef = useRef<string>(conversation.id);
  const prevMsgCountRef = useRef<number>(messages.length);

  const displayName = getConversationDisplayName(conversation, myUserId, profilesById);
  const avatarUrl = getConversationAvatar(conversation, myUserId, profilesById);
  const peerUid = getPeerUid(conversation, myUserId);
  const peerProfile = peerUid ? profilesById[peerUid] : undefined;
  const peerUsernameFallback = peerUid ? conversation.member_usernames?.[peerUid] : null;
  const isDirectPeer = conversation.kind === 'direct' && Boolean(peerUid) && peerUid !== myUserId;
  const isPeerService =
    conversation.kind === 'direct' && isServiceAccount(peerProfile, peerUid, displayName);
  const isPeerAdmin =
    conversation.kind === 'direct' && isAdminAccount(peerProfile, peerUsernameFallback);
  const isPeerAffiliate = conversation.kind === 'direct' && isAffiliateAccount(peerProfile);
  const isPeerVerified =
    conversation.kind === 'direct' &&
    isVerifiedAccount(peerProfile, peerUid, displayName, peerUsernameFallback);
  const isOfficialChat =
    isDirectPeer &&
    isOfficialRestrictedAccount(peerProfile, peerUid, displayName, peerUsernameFallback);
  const peerUsername = (peerProfile?.username || peerUsernameFallback || '').trim().replace(/^@+/, '');
  const typing = !isOfficialChat && isTypingActive(conversation, myUserId);

  const subtitle = useMemo(() => {
    if (isPeerService) {
      return 'Official UChat notification';
    }
    if (isPeerAdmin || isPeerAffiliate) {
      return peerUsername ? `@${peerUsername}` : 'Official account';
    }
    if (typing) {
      if (conversation.kind === 'group' && conversation.typing_uid) {
        const typerName =
          profilesById[conversation.typing_uid]?.display_name ||
          conversation.member_names?.[conversation.typing_uid] ||
          'Someone';
        return `${typerName} is typing…`;
      }
      return 'typing…';
    }
    if (conversation.kind === 'group') {
      const count = conversation.member_uids?.length ?? 0;
      return `${count} ${count === 1 ? 'member' : 'members'}`;
    }
    return formatLastSeen(peerProfile?.online, peerProfile?.last_seen);
  }, [conversation, isPeerAdmin, isPeerAffiliate, isPeerService, peerProfile, peerUsername, profilesById, typing]);

  // Cleanup preview object URL on change/unmount
  useEffect(() => {
    return () => {
      if (pendingAttachment?.previewUrl) {
        URL.revokeObjectURL(pendingAttachment.previewUrl);
      }
    };
  }, [pendingAttachment]);

  // Reset composer state on conversation switch
  useEffect(() => {
    if (prevConvIdRef.current !== conversation.id) {
      prevConvIdRef.current = conversation.id;
      setDraft('');
      setReplyTo(null);
      setEditingMsg(null);
      setRecordingVoice(false);
      setPendingAttachment(null);
      setUploadError(null);
      setShowSearchBar(false);
      setSearchQuery('');
      setShowEmojiMenu(false);
      setConfirmDeleteChat(false);
      window.setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'auto' });
      }, 30);
    }
  }, [conversation.id]);

  // Auto-scroll when new messages arrive if user is near bottom
  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      const el = listRef.current;
      if (!el || el.scrollHeight - el.scrollTop - el.clientHeight < 220) {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(dist > 280);
  };

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        (m.text && stripRichFormatting(m.text).toLowerCase().includes(q)) ||
        (m.media_name && m.media_name.toLowerCase().includes(q))
    );
  }, [messages, searchQuery]);

  const sharedMedia = useMemo(
    () =>
      messages.filter(
        (m) =>
          !m.deleted &&
          (isSafeImageDataUrl(m.media_url) ||
            ((m.message_type === 'image' || m.message_type === 'video') &&
              isSafeMediaUrl(m.media_url)))
      ),
    [messages]
  );

  const starredMessages = useMemo(
    () =>
      messages.filter(
        (m) => !m.deleted && Array.isArray(m.starred_by) && m.starred_by.includes(myUserId)
      ),
    [messages, myUserId]
  );

  const handleSubmit = async () => {
    if (isOfficialChat || uploadingMedia) return;
    const trimmed = draft.trim();

    if (pendingAttachment) {
      const attachment = pendingAttachment;
      const replyTarget = replyTo;
      setUploadError(null);
      setUploadingMedia(true);
      setUploadProgress(0);
      setShowEmojiMenu(false);
      try {
        await onSendMedia(
          attachment.file,
          attachment.type,
          {
            fileName: attachment.file.name,
            caption: trimmed || undefined,
            onProgress: (pct) => setUploadProgress(pct),
          },
          replyTarget
        );
        setPendingAttachment(null);
        setDraft('');
        setReplyTo(null);
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Failed to upload attachment. Please try again.';
        setUploadError(message);
      } finally {
        setUploadingMedia(false);
        setUploadProgress(null);
      }
      return;
    }

    if (!trimmed) return;

    if (editingMsg) {
      const target = editingMsg;
      setEditingMsg(null);
      setDraft('');
      await onEditMessage(target, trimmed);
      return;
    }

    const replyTarget = replyTo;
    setDraft('');
    setReplyTo(null);
    setShowEmojiMenu(false);
    await onSendText(trimmed, replyTarget);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'image' | 'document'
  ) => {
    if (isOfficialChat || uploadingMedia) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (isVideoFile(file)) {
      setUploadError('Sending videos is not supported on UChat Web.');
      return;
    }

    if (type === 'image' && file.type && !file.type.toLowerCase().startsWith('image/')) {
      setUploadError('Please select a valid image file.');
      return;
    }

    setUploadError(null);
    setEditingMsg(null);

    const previewUrl = type === 'image' ? URL.createObjectURL(file) : undefined;
    setPendingAttachment({ file, type, previewUrl });
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
  };

  const handleJumpToMessage = (messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-[#25D366]/70', 'rounded-2xl');
      window.setTimeout(() => {
        el.classList.remove('ring-2', 'ring-[#25D366]/70', 'rounded-2xl');
      }, 1400);
    }
  };

  const startEditing = (msg: Message) => {
    setReplyTo(null);
    setEditingMsg(msg);
    setDraft(msg.text ?? '');
    inputRef.current?.focus();
  };

  return (
    <div className="relative flex h-full w-full min-w-0 flex-1 overflow-hidden">
      {/* Main Conversation Column */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {/* Chat Header */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-[#DCE6E0] bg-white px-4 dark:border-[#192A21] dark:bg-[#0D1612]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back to chats"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#4E6B5A] hover:bg-[#EBF4EE] hover:text-[#0D2016] md:hidden dark:text-[#9AB5A4] dark:hover:bg-[#17281F] dark:hover:text-white"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setShowInfoDrawer((v) => !v)}
              className="flex min-w-0 items-center gap-3 text-left"
            >
              <Avatar
                src={avatarUrl}
                name={displayName}
                seed={conversation.id}
                size="md"
                isServiceAccount={isPeerService}
                online={
                  conversation.kind === 'direct' && !isOfficialChat
                    ? Boolean(peerProfile?.online)
                    : undefined
                }
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-sm font-semibold text-[#0D2016] dark:text-white">
                    {displayName}
                  </h2>
                  {isPeerVerified && <VerifiedBadge className="h-4 w-4" />}
                </div>
                <p
                  className={`truncate text-xs ${
                    typing
                      ? 'font-medium text-[#118746] dark:text-[#25D366]'
                      : isPeerAdmin || isPeerAffiliate
                      ? 'font-mono text-[#118746] dark:text-[#25D366]'
                      : 'text-[#547060] dark:text-[#84A190]'
                  }`}
                >
                  {subtitle}
                </p>
              </div>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {conversation.kind === 'direct' && peerUid && peerUid !== myUserId && !isOfficialChat && (
              <>
                <button
                  type="button"
                  onClick={() => onStartCall(peerUid, 'audio')}
                  title="Audio call"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4E6B5A] transition-colors hover:bg-[#E9F5EE] hover:text-[#0E7A3E] dark:text-[#9AB5A4] dark:hover:bg-[#16271E] dark:hover:text-[#25D366]"
                >
                  <Phone className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall(peerUid, 'video')}
                  title="Video call"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4E6B5A] transition-colors hover:bg-[#E9F5EE] hover:text-[#0E7A3E] dark:text-[#9AB5A4] dark:hover:bg-[#16271E] dark:hover:text-[#25D366]"
                >
                  <Video className="h-4.5 w-4.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setShowSearchBar((v) => !v);
                setSearchQuery('');
              }}
              title="Search in conversation"
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                showSearchBar
                  ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#172B20] dark:text-[#25D366]'
                  : 'text-[#4E6B5A] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#16271E] dark:hover:text-white'
              }`}
            >
              <Search className="h-4.5 w-4.5" />
            </button>

            <button
              type="button"
              onClick={() => setShowInfoDrawer((v) => !v)}
              title="Conversation info"
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                showInfoDrawer
                  ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#172B20] dark:text-[#25D366]'
                  : 'text-[#4E6B5A] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#9AB5A4] dark:hover:bg-[#16271E] dark:hover:text-white'
              }`}
            >
              <Info className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>

        {/* Search In Chat Bar */}
        {showSearchBar && (
          <div className="flex items-center gap-2 border-b border-[#DCE6E0] bg-[#F6FAF7] px-4 py-2 dark:border-[#192A21] dark:bg-[#0B140F]">
            <Search className="h-4 w-4 text-[#5C7968] dark:text-[#6D8B79]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages in this chat…"
              className="flex-1 bg-transparent text-xs text-[#0D2016] placeholder-[#6B8576] focus:outline-none dark:text-white dark:placeholder-[#627E6D]"
            />
            {searchQuery && (
              <span className="font-mono text-[11px] text-[#547060] tabular-nums dark:text-[#84A190]">
                {visibleMessages.length} found
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setShowSearchBar(false);
                setSearchQuery('');
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#547060] hover:bg-[#E7F0EB] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#16271E] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Messages Timeline (Fixed Viewport Scroll Container — Strictly Vertical Only) */}
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="uchat-canvas-bg h-full w-full overflow-y-auto overflow-x-hidden px-3 py-4 sm:px-6"
          >
            {loadingMessages && messages.length === 0 ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-[#118746] dark:text-[#25D366]" />
              </div>
            ) : visibleMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <div className="rounded-xl border border-[#D4E2DA] bg-white/95 px-5 py-4 text-xs text-[#4E6B5A] shadow-2xs dark:border-[#1A2D22] dark:bg-[#0E1813]/90 dark:text-[#8BA796]">
                  {searchQuery
                    ? 'No messages match your search.'
                    : 'No messages yet. Say hello to start syncing in real time.'}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-2.5">
                {visibleMessages.map((msg, idx) => {
                  const prev = visibleMessages[idx - 1];
                  const currDate = formatDateDivider(msg.created_at);
                  const prevDate = prev ? formatDateDivider(prev.created_at) : null;
                  const showDate = currDate !== prevDate;

                  return (
                    <React.Fragment key={msg.id}>
                      {showDate && (
                        <div className="my-2 flex justify-center">
                          <span className="rounded-lg border border-[#D4E2DA] bg-white/95 px-3 py-1 text-[11px] font-medium text-[#4E6B5A] shadow-2xs dark:border-[#1B2D22] dark:bg-[#0D1712]/90 dark:text-[#8DAA99]">
                            {currDate}
                          </span>
                        </div>
                      )}
                      <MessageBubble
                        message={msg}
                        isOwn={msg.sender_id === myUserId}
                        isGroup={conversation.kind === 'group'}
                        convKind={conversation.kind}
                        conversationMemberUids={conversation.member_uids || []}
                        syncedE2eeKey={syncedE2eeKey}
                        myUserId={myUserId}
                        senderProfile={profilesById[msg.sender_id]}
                        repliesDisabled={isOfficialChat}
                        onReply={(m) => {
                          if (isOfficialChat) return;
                          setEditingMsg(null);
                          setReplyTo(m);
                          inputRef.current?.focus();
                        }}
                        onReact={onReactMessage}
                        onStar={onStarMessage}
                        onEdit={startEditing}
                        onDelete={onDeleteMessage}
                        onForward={onForwardMessage}
                        onOpenImage={(url, caption, fileName) =>
                          setLightbox({ url, caption, fileName })
                        }
                        onJumpToMessage={handleJumpToMessage}
                      />
                    </React.Fragment>
                  );
                })}

                {typing && (
                  <div className="flex justify-start pt-1">
                    <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-[#DCE6E0] bg-white px-4 py-2.5 shadow-2xs dark:border-[#1B2B22] dark:bg-[#131F19]">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#118746] [animation-delay:-0.2s] dark:bg-[#25D366]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#118746] [animation-delay:-0.1s] dark:bg-[#25D366]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#118746] dark:bg-[#25D366]" />
                    </div>
                  </div>
                )}

                <div ref={bottomRef} />
              </div>
            )}
          </div>

          {showScrollBottom && (
            <button
              type="button"
              onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}
              aria-label="Scroll to latest message"
              className="absolute right-5 bottom-4 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-[#D4E2DA] bg-white text-[#118746] shadow-lg hover:bg-[#EEF8F2] dark:border-[#233A2D] dark:bg-[#0E1A14] dark:text-[#25D366] dark:shadow-xl dark:hover:bg-[#16291F]"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Composer Area */}
        <footer className="relative shrink-0 min-w-0 border-t border-[#DCE6E0] bg-white px-3 py-2.5 sm:px-4 dark:border-[#192A21] dark:bg-[#0D1612]">
          {isOfficialChat ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 rounded-xl border border-[#D4E2DA] bg-[#F4F8F5] px-4 py-2.5 text-center text-xs font-medium text-[#4A6757] dark:border-[#1D3126] dark:bg-[#101C15] dark:text-[#96B3A2]"
            >
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#5C7A69] dark:text-[#7B9987]" />
              <span>
                {isPeerService
                  ? 'Official UChat notification — replies are disabled'
                  : 'Replies are disabled for this official account'}
              </span>
            </div>
          ) : (
            <>
              {/* Upload Error Banner */}
              {uploadError && (
                <div
                  role="alert"
                  className="mb-2.5 flex items-center justify-between gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span className="truncate">{uploadError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    aria-label="Dismiss error"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-red-100 dark:hover:bg-red-900/50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Pending Attachment Preview Chip */}
              {pendingAttachment && (
                <div className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-[#CBE4D5] bg-[#F2FAF5] px-3 py-2 dark:border-[#22392B] dark:bg-[#101E16]">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {pendingAttachment.type === 'image' && pendingAttachment.previewUrl ? (
                      <img
                        src={pendingAttachment.previewUrl}
                        alt={pendingAttachment.file.name}
                        className="h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-[#DFF4E7] text-[#0E7A3E] dark:bg-[#193224] dark:text-[#25D366]">
                        <FileText className="h-4 w-4" />
                        <span className="mt-0.5 font-mono text-[8.5px] font-bold">
                          {getFileBadgeLabel(pendingAttachment.file.name)}
                        </span>
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#0D2016] dark:text-white">
                        {pendingAttachment.file.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#4E6B5A] dark:text-[#8DAA99]">
                        <span>{formatFileSize(pendingAttachment.file.size)}</span>
                        {uploadingMedia && (
                          <span className="font-mono font-semibold text-[#118746] tabular-nums dark:text-[#25D366]">
                            · Uploading {uploadProgress ?? 0}%
                          </span>
                        )}
                      </div>
                      {uploadingMedia && (
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#DCECE2] dark:bg-[#1A2F23]">
                          <div
                            className="h-full rounded-full bg-[#25D366] transition-all duration-150"
                            style={{ width: `${Math.max(6, uploadProgress ?? 0)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => {
                      setPendingAttachment(null);
                      setUploadError(null);
                    }}
                    title="Remove attachment"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#547060] hover:bg-[#E4EFE8] hover:text-[#0D2016] disabled:opacity-40 dark:text-[#84A190] dark:hover:bg-[#1B2E24] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Reply or Edit Preview Strip */}
              {(replyTo || editingMsg) && (
                <div className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-[#D4E2DA] bg-[#F4F9F6] px-3.5 py-2 dark:border-[#22392B] dark:bg-[#111E17]">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#118746] dark:text-[#25D366]">
                      {editingMsg
                        ? 'Editing message'
                        : `Replying to ${replyTo?.sender_id === myUserId ? 'yourself' : replyTo?.sender_name || displayName}`}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-[#4E6B5A] dark:text-[#9BB7A6]">
                      {editingMsg
                        ? stripRichFormatting(editingMsg.text)
                        : replyTo?.text && !isEncryptedTextEnvelope(replyTo.text)
                        ? stripRichFormatting(replyTo.text)
                        : replyTo?.media_name ||
                          (replyTo?.text && isEncryptedTextEnvelope(replyTo.text)
                            ? 'Encrypted message'
                            : replyTo?.message_type)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo(null);
                      setEditingMsg(null);
                      if (editingMsg) setDraft('');
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#547060] hover:bg-[#E4EFE8] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#1B2E24] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Emoji Popover */}
              {showEmojiMenu && (
                <div className="absolute bottom-18 left-4 z-30 grid w-64 grid-cols-8 gap-1 rounded-xl border border-[#DCE6E0] bg-white p-2.5 shadow-xl dark:border-[#22392B] dark:bg-[#0F1B15] dark:shadow-2xl">
                  {COMPOSER_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setDraft((prev) => prev + emoji);
                        inputRef.current?.focus();
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-base hover:bg-[#EAF4EE] dark:hover:bg-[#1A2F23]"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {/* Hidden File Inputs (Images & Documents only — Videos disabled) */}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'image')}
              />
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.json,.zip,.rar,.7z,application/pdf"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'document')}
              />

              <div className="flex min-w-0 items-end gap-1.5">
                {recordingVoice ? (
                  <VoiceRecorderBar
                    onCancel={() => setRecordingVoice(false)}
                    onSendVoice={async (blob, durationSec, waveform) => {
                      setUploadError(null);
                      try {
                        await onSendMedia(
                          blob,
                          'voice',
                          {
                            fileName: blob.type.includes('mp4') ? 'voice.m4a' : 'voice.webm',
                            durationSec,
                            waveform,
                          },
                          replyTo
                        );
                        setReplyTo(null);
                        setRecordingVoice(false);
                        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                      } catch (err) {
                        setRecordingVoice(false);
                        setUploadError(
                          err instanceof Error && err.message
                            ? err.message
                            : 'Failed to send voice note.'
                        );
                      }
                    }}
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => setShowEmojiMenu((v) => !v)}
                      title="Emoji"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#547060] transition-colors hover:bg-[#EEF4F0] hover:text-[#0D2016] disabled:opacity-50 dark:text-[#8DAA99] dark:hover:bg-[#16271E] dark:hover:text-white"
                    >
                      <Smile className="h-5 w-5" />
                    </button>

                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => {
                        setShowEmojiMenu(false);
                        imageInputRef.current?.click();
                      }}
                      title="Send image"
                      aria-label="Send image"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#547060] transition-colors hover:bg-[#EEF4F0] hover:text-[#118746] disabled:opacity-50 dark:text-[#8DAA99] dark:hover:bg-[#16271E] dark:hover:text-[#25D366]"
                    >
                      <ImageIcon className="h-5 w-5" />
                    </button>

                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => {
                        setShowEmojiMenu(false);
                        docInputRef.current?.click();
                      }}
                      title="Send document / PDF"
                      aria-label="Send document"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#547060] transition-colors hover:bg-[#EEF4F0] hover:text-[#118746] disabled:opacity-50 dark:text-[#8DAA99] dark:hover:bg-[#16271E] dark:hover:text-[#25D366]"
                    >
                      <FileText className="h-5 w-5" />
                    </button>

                    <div className="flex min-w-0 flex-1 items-center rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2 focus-within:border-[#118746]/60 focus-within:bg-white dark:border-[#1E3226] dark:bg-[#121F18] dark:focus-within:border-[#25D366]/60 dark:focus-within:bg-[#121F18]">
                      <textarea
                        ref={inputRef}
                        rows={1}
                        disabled={uploadingMedia}
                        value={draft}
                        onChange={(e) => {
                          setDraft(e.target.value);
                          onTypingActivity();
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder={
                          pendingAttachment
                            ? 'Add a caption (optional)…'
                            : editingMsg
                            ? 'Update message…'
                            : 'Type a message'
                        }
                        className="max-h-32 w-full resize-none bg-transparent text-sm leading-6 text-[#0D2016] placeholder-[#6B8576] focus:outline-none disabled:opacity-60 dark:text-white dark:placeholder-[#648170]"
                      />
                    </div>

                    {draft.trim().length > 0 || pendingAttachment ? (
                      <button
                        type="button"
                        disabled={uploadingMedia}
                        onClick={() => void handleSubmit()}
                        title={
                          uploadingMedia
                            ? `Uploading (${uploadProgress ?? 0}%)`
                            : pendingAttachment
                            ? 'Send attachment'
                            : editingMsg
                            ? 'Save edit'
                            : 'Send message'
                        }
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-[#061A0E] transition-colors hover:bg-[#20BD5A] disabled:opacity-65"
                      >
                        {uploadingMedia ? (
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                        ) : (
                          <Send className="h-4.5 w-4.5" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRecordingVoice(true)}
                        title="Record voice note"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F6EC] text-[#0E7A3E] transition-colors hover:bg-[#D4EEDF] dark:bg-[#15281E] dark:text-[#25D366] dark:hover:bg-[#1B3527]"
                      >
                        <Mic className="h-5 w-5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </footer>
      </div>

      {/* Collapsible Chat Info Drawer */}
      {showInfoDrawer && (
        <aside className="flex h-full w-72 shrink-0 flex-col overflow-hidden border-l border-[#DCE6E0] bg-white lg:w-80 dark:border-[#192A21] dark:bg-[#0B140F]">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#DCE6E0] px-4 dark:border-[#192A21]">
            <h3 className="text-sm font-semibold text-[#0D2016] dark:text-white">
              {conversation.kind === 'group' ? 'Group info' : 'Contact info'}
            </h3>
            <button
              type="button"
              onClick={() => setShowInfoDrawer(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#88A594] dark:hover:bg-[#16271E] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <div className="flex flex-col items-center text-center">
              <div
                onClick={() => {
                  if (avatarUrl && !isPeerService) {
                    setLightbox({
                      url: avatarUrl,
                      fileName: `${displayName}.jpg`,
                      isProfilePicture: true,
                    });
                  }
                }}
                className={avatarUrl && !isPeerService ? 'cursor-pointer' : undefined}
              >
                <Avatar
                  src={avatarUrl}
                  name={displayName}
                  seed={conversation.id}
                  size="xl"
                  isServiceAccount={isPeerService}
                  online={
                    conversation.kind === 'direct' && !isOfficialChat
                      ? Boolean(peerProfile?.online)
                      : undefined
                  }
                />
              </div>
              <div className="mt-3.5 flex items-center justify-center gap-1.5">
                <h4 className="text-base font-bold text-[#0D2016] dark:text-white">{displayName}</h4>
                {isPeerVerified && <VerifiedBadge className="h-4 w-4" />}
              </div>
              {conversation.kind === 'direct' && !isPeerService && peerUsername && (
                <p className="mt-0.5 font-mono text-xs text-[#118746] dark:text-[#25D366]">@{peerUsername}</p>
              )}
              {!(isPeerAdmin || isPeerAffiliate) && (
                <p className="mt-1.5 text-xs text-[#547060] dark:text-[#88A594]">{subtitle}</p>
              )}
            </div>

            {(peerProfile?.about || conversation.description) && (
              <div className="mt-6 border-t border-[#E4ECE7] pt-4 dark:border-[#182920]">
                <div className="text-xs font-medium text-[#547060] dark:text-[#7C9A88]">About</div>
                <p className="mt-1 text-sm text-[#1D3527] dark:text-[#D6E6DC]">
                  {conversation.kind === 'group' ? conversation.description : peerProfile?.about}
                </p>
              </div>
            )}

            {/* Chat Preferences */}
            <div className="mt-6 space-y-1.5 border-t border-[#E4ECE7] pt-4 dark:border-[#182920]">
              <button
                type="button"
                onClick={() => onTogglePref('pinned')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#1D3527] hover:bg-[#F2F7F4] dark:text-[#CFE2D6] dark:hover:bg-[#14231B]"
              >
                <span className="flex items-center gap-2.5">
                  <Pin className="h-4 w-4 text-[#118746] dark:text-[#25D366]" />
                  {chatPref?.pinned ? 'Unpin conversation' : 'Pin conversation'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onTogglePref('muted')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#1D3527] hover:bg-[#F2F7F4] dark:text-[#CFE2D6] dark:hover:bg-[#14231B]"
              >
                <span className="flex items-center gap-2.5">
                  {chatPref?.muted ? (
                    <Bell className="h-4 w-4 text-[#118746] dark:text-[#25D366]" />
                  ) : (
                    <BellOff className="h-4 w-4 text-[#547060] dark:text-[#8DAA99]" />
                  )}
                  {chatPref?.muted ? 'Unmute notifications' : 'Mute notifications'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onTogglePref('archived')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#1D3527] hover:bg-[#F2F7F4] dark:text-[#CFE2D6] dark:hover:bg-[#14231B]"
              >
                <span className="flex items-center gap-2.5">
                  <Archive className="h-4 w-4 text-[#547060] dark:text-[#8DAA99]" />
                  {chatPref?.archived ? 'Unarchive chat' : 'Archive chat'}
                </span>
              </button>
              {onDeleteConversation && (
                confirmDeleteChat ? (
                  <div className="rounded-lg border border-red-200 bg-red-50/80 p-2.5 dark:border-red-900/50 dark:bg-red-950/30">
                    <p className="text-[11px] font-medium text-red-700 dark:text-red-300">
                      Delete this chat from your list?
                    </p>
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteChat(false)}
                        className="rounded-md border border-[#D4E2DA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#294334] hover:bg-[#F2F7F4] dark:border-[#21382B] dark:bg-[#101C15] dark:text-[#CBE0D3]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteChat(false);
                          onDeleteConversation();
                        }}
                        className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteChat(true)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/35"
                  >
                    <span className="flex items-center gap-2.5">
                      <Trash2 className="h-4 w-4" />
                      Delete chat
                    </span>
                  </button>
                )
              )}
            </div>

            {/* Group Members */}
            {conversation.kind === 'group' && (
              <div className="mt-6 border-t border-[#E4ECE7] pt-4 dark:border-[#182920]">
                <div className="mb-2.5 text-xs font-medium text-[#547060] dark:text-[#7C9A88]">
                  Members · {conversation.member_uids.length}
                </div>
                <div className="space-y-2">
                  {conversation.member_uids.map((uid) => {
                    const p = profilesById[uid];
                    const name =
                      uid === myUserId
                        ? 'You'
                        : p?.display_name || conversation.member_names?.[uid] || uid.slice(0, 8);
                    const memberIsService = isServiceAccount(p, uid, name);
                    const memberIsVerified = isVerifiedAccount(
                      p,
                      uid,
                      name,
                      conversation.member_usernames?.[uid]
                    );
                    const isAdmin = conversation.admin_uids?.includes(uid);
                    return (
                      <div key={uid} className="flex items-center justify-between gap-2.5 py-1">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar
                            src={p?.avatar_url}
                            name={name}
                            seed={uid}
                            size="xs"
                            isServiceAccount={memberIsService}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="truncate text-xs font-medium text-[#0D2016] dark:text-white">
                                {name}
                              </span>
                              {memberIsVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
                            </div>
                            {p?.username && !memberIsService && (
                              <div className="truncate font-mono text-[11px] text-[#547060] dark:text-[#7D9A89]">
                                @{p.username}
                              </div>
                            )}
                          </div>
                        </div>
                        {isAdmin && (
                          <span className="text-[11px] font-medium text-[#118746] dark:text-[#25D366]">Admin</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Shared Media */}
            <div className="mt-6 border-t border-[#E4ECE7] pt-4 dark:border-[#182920]">
              <div className="mb-2.5 text-xs font-medium text-[#547060] dark:text-[#7C9A88]">
                Shared media · {sharedMedia.length}
              </div>
              {sharedMedia.length === 0 ? (
                <p className="text-xs text-[#64806F] dark:text-[#607C6B]">No photos or videos shared yet.</p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {sharedMedia.slice(-9).reverse().map((m) => {
                    const isImageItem =
                      m.message_type === 'image' || isSafeImageDataUrl(m.media_url);
                    return (
                      <div
                        key={m.id}
                        className="aspect-square overflow-hidden rounded-lg bg-[#EAF2ED] dark:bg-[#14231B]"
                      >
                        {isImageItem && m.media_url ? (
                          <DecryptedImage
                            messageId={m.id}
                            mediaUrl={m.media_url}
                            mediaName={m.media_name}
                            caption={m.text}
                            conversationId={m.conversation_id}
                            memberUids={conversation.member_uids || m.member_uids || []}
                            convKind={conversation.kind}
                            syncedKeyB64={syncedE2eeKey}
                            compact
                            onOpenImage={(url, caption, fileName) =>
                              setLightbox({ url, caption, fileName })
                            }
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#118746] dark:text-[#25D366]">
                            <Video className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Starred Messages */}
            {starredMessages.length > 0 && (
              <div className="mt-6 border-t border-[#E4ECE7] pt-4 dark:border-[#182920]">
                <div className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-[#547060] dark:text-[#7C9A88]">
                  <Star className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                  <span>Starred · {starredMessages.length}</span>
                </div>
                <div className="space-y-2">
                  {starredMessages.slice(-5).reverse().map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleJumpToMessage(m.id)}
                      className="block w-full rounded-lg bg-[#F2F7F4] px-3 py-2 text-left text-xs text-[#1D3527] hover:bg-[#E6F1EB] dark:bg-[#121F18] dark:text-[#CBE0D3] dark:hover:bg-[#192B21]"
                    >
                      <div className="truncate">
                        {m.text && !isEncryptedTextEnvelope(m.text)
                          ? stripRichFormatting(m.text)
                          : m.media_name ||
                            (m.text && isEncryptedTextEnvelope(m.text)
                              ? 'Encrypted message'
                              : m.message_type)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Image Lightbox Modal */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-6 backdrop-blur-xs"
          onClick={() => setLightbox(null)}
        >
          <div className="absolute top-5 right-5 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerObjectUrlDownload(
                  lightbox.url,
                  lightbox.fileName || 'uchat-image.jpg'
                );
              }}
              className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-xs font-medium text-white transition-colors hover:bg-white/20"
              aria-label="Download image"
            >
              <Download className="h-4 w-4" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label="Close image preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={lightbox.url}
            alt={lightbox.fileName || 'Full size preview'}
            data-profile-picture={lightbox.isProfilePicture ? 'true' : undefined}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className={`${
              lightbox.isProfilePicture ? 'allow-profile-media ' : ''
            }max-h-[82vh] max-w-[92vw] rounded-xl object-contain shadow-2xl`}
          />
          {lightbox.caption && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-3 max-w-xl text-center text-sm text-[#D6E6DC]"
            >
              <RichText text={lightbox.caption} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
