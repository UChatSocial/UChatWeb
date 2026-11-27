import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  Bell,
  BellOff,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  Mic,
  Paperclip,
  Phone,
  Pin,
  Search,
  Send,
  Smile,
  Star,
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
  isSafeImageDataUrl,
  isSafeMediaUrl,
  isTypingActive,
} from '../lib/utils';
import { Avatar } from './Avatar';
import { MessageBubble } from './MessageBubble';
import { VoiceRecorderBar } from './VoiceRecorderBar';

const COMPOSER_EMOJIS = [
  '😀', '😂', '🥰', '😎', '🤔', '🙌', '🔥', '✨',
  '👍', '❤️', '🎉', '🙏', '💯', '🚀', '⚡', '🌿',
  '👏', '🤝', '😅', '😢', '😮', '🤩', '🫶', '✅',
];

interface ChatPaneProps {
  conversation: Conversation;
  messages: Message[];
  loadingMessages: boolean;
  myUserId: string;
  profilesById: Record<string, Profile>;
  chatPref?: ChatPref;
  onBackMobile: () => void;
  onSendText: (text: string, replyTo: Message | null) => Promise<void>;
  onSendMedia: (
    file: Blob,
    messageType: Extract<MessageType, 'image' | 'video' | 'document' | 'voice'>,
    meta: { fileName?: string; caption?: string; durationSec?: number; waveform?: number[] },
    replyTo: Message | null
  ) => Promise<void>;
  onEditMessage: (msg: Message, newText: string) => Promise<void>;
  onDeleteMessage: (msg: Message) => Promise<void>;
  onReactMessage: (msg: Message, emoji: string) => Promise<void>;
  onStarMessage: (msg: Message) => Promise<void>;
  onForwardMessage: (msg: Message) => void;
  onTypingActivity: () => void;
  onTogglePref: (field: 'pinned' | 'muted' | 'archived') => void;
  onStartCall: (peerId: string, callType: CallType) => void;
}

export const ChatPane: React.FC<ChatPaneProps> = ({
  conversation,
  messages,
  loadingMessages,
  myUserId,
  profilesById,
  chatPref,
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
  onStartCall,
}) => {
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEmojiMenu, setShowEmojiMenu] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string | null } | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const prevConvIdRef = useRef<string>(conversation.id);
  const prevMsgCountRef = useRef<number>(messages.length);

  const displayName = getConversationDisplayName(conversation, myUserId, profilesById);
  const avatarUrl = getConversationAvatar(conversation, myUserId, profilesById);
  const peerUid = getPeerUid(conversation, myUserId);
  const peerProfile = peerUid ? profilesById[peerUid] : undefined;
  const typing = isTypingActive(conversation, myUserId);

  const subtitle = useMemo(() => {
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
  }, [conversation, peerProfile, profilesById, typing]);

  // Reset composer state on conversation switch
  useEffect(() => {
    if (prevConvIdRef.current !== conversation.id) {
      prevConvIdRef.current = conversation.id;
      setDraft('');
      setReplyTo(null);
      setEditingMsg(null);
      setRecordingVoice(false);
      setShowSearchBar(false);
      setSearchQuery('');
      setShowAttachMenu(false);
      setShowEmojiMenu(false);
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
        (m.text && m.text.toLowerCase().includes(q)) ||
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
    const trimmed = draft.trim();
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
      handleSubmit();
    }
  };

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'image' | 'video' | 'document'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;

    setUploadingMedia(true);
    try {
      await onSendMedia(file, type, { fileName: file.name, caption: draft.trim() || undefined }, replyTo);
      setDraft('');
      setReplyTo(null);
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    } finally {
      setUploadingMedia(false);
    }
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
    <div className="relative flex h-full min-w-0 flex-1 overflow-hidden">
      {/* Main Conversation Column */}
      <div className="flex h-full min-w-0 flex-1 flex-col">
        {/* Chat Header */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#192A21] bg-[#0D1612] px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back to chats"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9AB5A4] hover:bg-[#17281F] hover:text-white md:hidden"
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
                online={conversation.kind === 'direct' ? Boolean(peerProfile?.online) : undefined}
              />
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-white">{displayName}</h2>
                <p
                  className={`truncate text-xs ${
                    typing ? 'font-medium text-[#25D366]' : 'text-[#84A190]'
                  }`}
                >
                  {subtitle}
                </p>
              </div>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {conversation.kind === 'direct' && peerUid && peerUid !== myUserId && (
              <>
                <button
                  type="button"
                  onClick={() => onStartCall(peerUid, 'audio')}
                  title="Audio call"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9AB5A4] transition-colors hover:bg-[#16271E] hover:text-[#25D366]"
                >
                  <Phone className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall(peerUid, 'video')}
                  title="Video call"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9AB5A4] transition-colors hover:bg-[#16271E] hover:text-[#25D366]"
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
                  ? 'bg-[#172B20] text-[#25D366]'
                  : 'text-[#9AB5A4] hover:bg-[#16271E] hover:text-white'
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
                  ? 'bg-[#172B20] text-[#25D366]'
                  : 'text-[#9AB5A4] hover:bg-[#16271E] hover:text-white'
              }`}
            >
              <Info className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>

        {/* Search In Chat Bar */}
        {showSearchBar && (
          <div className="flex items-center gap-2 border-b border-[#192A21] bg-[#0B140F] px-4 py-2">
            <Search className="h-4 w-4 text-[#6D8B79]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages in this chat…"
              className="flex-1 bg-transparent text-xs text-white placeholder-[#627E6D] focus:outline-none"
            />
            {searchQuery && (
              <span className="font-mono text-[11px] text-[#84A190] tabular-nums">
                {visibleMessages.length} found
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setShowSearchBar(false);
                setSearchQuery('');
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[#84A190] hover:bg-[#16271E] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Messages Timeline */}
        <div
          ref={listRef}
          onScroll={handleScroll}
          className="uchat-canvas-bg relative flex-1 overflow-y-auto px-4 py-5 sm:px-8"
        >
          {loadingMessages && messages.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#25D366]" />
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="rounded-xl border border-[#1A2D22] bg-[#0E1813]/90 px-5 py-4 text-xs text-[#8BA796]">
                {searchQuery
                  ? 'No messages match your search.'
                  : 'No messages yet. Say hello to start syncing in real time.'}
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-4xl flex-col gap-2.5">
              {visibleMessages.map((msg, idx) => {
                const prev = visibleMessages[idx - 1];
                const currDate = formatDateDivider(msg.created_at);
                const prevDate = prev ? formatDateDivider(prev.created_at) : null;
                const showDate = currDate !== prevDate;

                return (
                  <React.Fragment key={msg.id}>
                    {showDate && (
                      <div className="my-2 flex justify-center">
                        <span className="rounded-lg border border-[#1B2D22] bg-[#0D1712]/90 px-3 py-1 text-[11px] font-medium text-[#8DAA99]">
                          {currDate}
                        </span>
                      </div>
                    )}
                    <MessageBubble
                      message={msg}
                      isOwn={msg.sender_id === myUserId}
                      isGroup={conversation.kind === 'group'}
                      myUserId={myUserId}
                      onReply={(m) => {
                        setEditingMsg(null);
                        setReplyTo(m);
                        inputRef.current?.focus();
                      }}
                      onReact={onReactMessage}
                      onStar={onStarMessage}
                      onEdit={startEditing}
                      onDelete={onDeleteMessage}
                      onForward={onForwardMessage}
                      onOpenImage={(url, caption) => setLightbox({ url, caption })}
                      onJumpToMessage={handleJumpToMessage}
                    />
                  </React.Fragment>
                );
              })}

              {typing && (
                <div className="flex justify-start pt-1">
                  <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-[#1B2B22] bg-[#131F19] px-4 py-2.5">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#25D366] [animation-delay:-0.2s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#25D366] [animation-delay:-0.1s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#25D366]" />
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}

          {showScrollBottom && (
            <button
              type="button"
              onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}
              aria-label="Scroll to latest message"
              className="fixed right-8 bottom-24 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-[#233A2D] bg-[#0E1A14] text-[#25D366] shadow-xl hover:bg-[#16291F]"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Composer Area */}
        <footer className="relative shrink-0 border-t border-[#192A21] bg-[#0D1612] px-4 py-3">
          {/* Reply or Edit Preview Strip */}
          {(replyTo || editingMsg) && (
            <div className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-[#22392B] bg-[#111E17] px-3.5 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#25D366]">
                  {editingMsg
                    ? 'Editing message'
                    : `Replying to ${replyTo?.sender_id === myUserId ? 'yourself' : replyTo?.sender_name || displayName}`}
                </div>
                <div className="mt-0.5 truncate text-xs text-[#9BB7A6]">
                  {editingMsg ? editingMsg.text : replyTo?.text || replyTo?.media_name || replyTo?.message_type}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(null);
                  setEditingMsg(null);
                  if (editingMsg) setDraft('');
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#84A190] hover:bg-[#1B2E24] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Emoji Popover */}
          {showEmojiMenu && (
            <div className="absolute bottom-18 left-4 z-30 grid w-64 grid-cols-8 gap-1 rounded-xl border border-[#22392B] bg-[#0F1B15] p-2.5 shadow-2xl">
              {COMPOSER_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setDraft((prev) => prev + emoji);
                    inputRef.current?.focus();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-base hover:bg-[#1A2F23]"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Attachment Menu */}
          {showAttachMenu && (
            <div className="absolute bottom-18 left-14 z-30 w-48 rounded-xl border border-[#22392B] bg-[#0F1B15] p-1.5 shadow-2xl">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#D6E6DC] hover:bg-[#182B20]"
              >
                <ImageIcon className="h-4 w-4 text-[#25D366]" />
                <span>Photo</span>
              </button>
              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#D6E6DC] hover:bg-[#182B20]"
              >
                <Video className="h-4 w-4 text-sky-400" />
                <span>Video</span>
              </button>
              <button
                type="button"
                onClick={() => docInputRef.current?.click()}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#D6E6DC] hover:bg-[#182B20]"
              >
                <FileText className="h-4 w-4 text-amber-400" />
                <span>Document</span>
              </button>
            </div>
          )}

          {/* Hidden File Inputs */}
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'image')}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'video')}
          />
          <input
            ref={docInputRef}
            type="file"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'document')}
          />

          <div className="flex items-end gap-2">
            {recordingVoice ? (
              <VoiceRecorderBar
                onCancel={() => setRecordingVoice(false)}
                onSendVoice={async (blob, durationSec, waveform) => {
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
                }}
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowEmojiMenu((v) => !v);
                    setShowAttachMenu(false);
                  }}
                  title="Emoji"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#8DAA99] transition-colors hover:bg-[#16271E] hover:text-white"
                >
                  <Smile className="h-5 w-5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu((v) => !v);
                    setShowEmojiMenu(false);
                  }}
                  disabled={uploadingMedia}
                  title="Attach photo, video, or document"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#8DAA99] transition-colors hover:bg-[#16271E] hover:text-white disabled:opacity-40"
                >
                  {uploadingMedia ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#25D366]" />
                  ) : (
                    <Paperclip className="h-5 w-5" />
                  )}
                </button>

                <div className="flex flex-1 items-center rounded-xl border border-[#1E3226] bg-[#121F18] px-3.5 py-2 focus-within:border-[#25D366]/60">
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      onTypingActivity();
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={editingMsg ? 'Update message…' : 'Type a message'}
                    className="max-h-32 w-full resize-none bg-transparent text-sm leading-6 text-white placeholder-[#648170] focus:outline-none"
                  />
                </div>

                {draft.trim().length > 0 ? (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    title={editingMsg ? 'Save edit' : 'Send message'}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-[#061A0E] transition-colors hover:bg-[#20BD5A]"
                  >
                    <Send className="h-4.5 w-4.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRecordingVoice(true)}
                    title="Record voice note"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#15281E] text-[#25D366] transition-colors hover:bg-[#1B3527]"
                  >
                    <Mic className="h-5 w-5" />
                  </button>
                )}
              </>
            )}
          </div>
        </footer>
      </div>

      {/* Collapsible Chat Info Drawer */}
      {showInfoDrawer && (
        <aside className="flex h-full w-80 shrink-0 flex-col border-l border-[#192A21] bg-[#0B140F]">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#192A21] px-4">
            <h3 className="text-sm font-semibold text-white">
              {conversation.kind === 'group' ? 'Group info' : 'Contact info'}
            </h3>
            <button
              type="button"
              onClick={() => setShowInfoDrawer(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#88A594] hover:bg-[#16271E] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <div className="flex flex-col items-center text-center">
              <Avatar
                src={avatarUrl}
                name={displayName}
                seed={conversation.id}
                size="xl"
                online={conversation.kind === 'direct' ? Boolean(peerProfile?.online) : undefined}
              />
              <h4 className="mt-3.5 text-base font-bold text-white">{displayName}</h4>
              {conversation.kind === 'direct' && peerProfile?.username && (
                <p className="mt-0.5 font-mono text-xs text-[#25D366]">@{peerProfile.username}</p>
              )}
              <p className="mt-1.5 text-xs text-[#88A594]">{subtitle}</p>
            </div>

            {(peerProfile?.about || conversation.description) && (
              <div className="mt-6 border-t border-[#182920] pt-4">
                <div className="text-xs font-medium text-[#7C9A88]">About</div>
                <p className="mt-1 text-sm text-[#D6E6DC]">
                  {conversation.kind === 'group' ? conversation.description : peerProfile?.about}
                </p>
              </div>
            )}

            {/* Chat Preferences */}
            <div className="mt-6 space-y-1.5 border-t border-[#182920] pt-4">
              <button
                type="button"
                onClick={() => onTogglePref('pinned')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#CFE2D6] hover:bg-[#14231B]"
              >
                <span className="flex items-center gap-2.5">
                  <Pin className="h-4 w-4 text-[#25D366]" />
                  {chatPref?.pinned ? 'Unpin conversation' : 'Pin conversation'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onTogglePref('muted')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#CFE2D6] hover:bg-[#14231B]"
              >
                <span className="flex items-center gap-2.5">
                  {chatPref?.muted ? (
                    <Bell className="h-4 w-4 text-[#25D366]" />
                  ) : (
                    <BellOff className="h-4 w-4 text-[#8DAA99]" />
                  )}
                  {chatPref?.muted ? 'Unmute notifications' : 'Mute notifications'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onTogglePref('archived')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-[#CFE2D6] hover:bg-[#14231B]"
              >
                <span className="flex items-center gap-2.5">
                  <Archive className="h-4 w-4 text-[#8DAA99]" />
                  {chatPref?.archived ? 'Unarchive chat' : 'Archive chat'}
                </span>
              </button>
            </div>

            {/* Group Members */}
            {conversation.kind === 'group' && (
              <div className="mt-6 border-t border-[#182920] pt-4">
                <div className="mb-2.5 text-xs font-medium text-[#7C9A88]">
                  Members · {conversation.member_uids.length}
                </div>
                <div className="space-y-2">
                  {conversation.member_uids.map((uid) => {
                    const p = profilesById[uid];
                    const name =
                      uid === myUserId
                        ? 'You'
                        : p?.display_name || conversation.member_names?.[uid] || uid.slice(0, 8);
                    const isAdmin = conversation.admin_uids?.includes(uid);
                    return (
                      <div key={uid} className="flex items-center justify-between gap-2.5 py-1">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar src={p?.avatar_url} name={name} seed={uid} size="xs" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-white">{name}</div>
                            {p?.username && (
                              <div className="truncate font-mono text-[11px] text-[#7D9A89]">
                                @{p.username}
                              </div>
                            )}
                          </div>
                        </div>
                        {isAdmin && (
                          <span className="text-[11px] font-medium text-[#25D366]">Admin</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Shared Media */}
            <div className="mt-6 border-t border-[#182920] pt-4">
              <div className="mb-2.5 text-xs font-medium text-[#7C9A88]">
                Shared media · {sharedMedia.length}
              </div>
              {sharedMedia.length === 0 ? (
                <p className="text-xs text-[#607C6B]">No photos or videos shared yet.</p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {sharedMedia.slice(-9).reverse().map((m) => {
                    const isImageItem =
                      m.message_type === 'image' || isSafeImageDataUrl(m.media_url);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          isImageItem && setLightbox({ url: m.media_url!, caption: m.text })
                        }
                        className="aspect-square overflow-hidden rounded-lg bg-[#14231B]"
                      >
                        {isImageItem ? (
                          <img
                            src={m.media_url!}
                            alt={m.media_name || 'Shared photo'}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#25D366]">
                            <Video className="h-5 w-5" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Starred Messages */}
            {starredMessages.length > 0 && (
              <div className="mt-6 border-t border-[#182920] pt-4">
                <div className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-[#7C9A88]">
                  <Star className="h-3.5 w-3.5 text-amber-400" />
                  <span>Starred · {starredMessages.length}</span>
                </div>
                <div className="space-y-2">
                  {starredMessages.slice(-5).reverse().map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleJumpToMessage(m.id)}
                      className="block w-full rounded-lg bg-[#121F18] px-3 py-2 text-left text-xs text-[#CBE0D3] hover:bg-[#192B21]"
                    >
                      <div className="truncate">{m.text || m.media_name || m.message_type}</div>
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
          <button
            type="button"
            onClick={() => setLightbox(null)}
            className="absolute top-5 right-5 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Close image preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightbox.url}
            alt={lightbox.caption || 'Full size preview'}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
          />
          {lightbox.caption && (
            <p className="mt-3 max-w-xl text-center text-sm text-[#D6E6DC]">{lightbox.caption}</p>
          )}
        </div>
      )}
    </div>
  );
};
