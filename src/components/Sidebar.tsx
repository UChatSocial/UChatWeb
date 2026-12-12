import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  PinOff,
  Plus,
  Radio,
  Search,
  Settings,
  Sun,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  CallRecord,
  CallType,
  Channel,
  ChatFilter,
  ChatPref,
  Conversation,
  Profile,
  SessionUser,
  SidebarTab,
} from '../types/uchat';
import {
  formatConversationListTime,
  formatDuration,
  getConversationAvatar,
  getConversationDisplayName,
  getLastMessagePreview,
  getPeerUid,
  isOfficialRestrictedAccount,
  isServiceAccount,
  isTypingActive,
  isVerifiedAccount,
} from '../lib/utils';
import type { ThemeMode } from '../hooks/useTheme';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAControls';
import { UChatLogo } from './UChatLogo';
import { VerifiedBadge } from './VerifiedBadge';

interface SidebarProps {
  sessionUser: SessionUser;
  myProfile: Profile | null;
  activeTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  conversations: Conversation[];
  chatPrefsById: Record<string, ChatPref>;
  unreadCountByConv: Record<string, number>;
  totalUnread: number;
  profilesById: Record<string, Profile>;
  selectedConversationId: string | null;
  onSelectConversation: (convId: string) => void;
  onToggleConversationPref: (convId: string, field: 'pinned' | 'muted' | 'archived') => void;
  onDeleteConversation: (convId: string) => void;
  onMarkConversationRead: (convId: string) => void;
  channels: Channel[];
  followedChannelIds: Set<string>;
  selectedChannelId: string | null;
  onSelectChannel: (channelId: string) => void;
  onToggleFollowChannel: (channel: Channel) => void;
  calls: CallRecord[];
  onStartCall: (peerId: string, callType: CallType) => void;
  onOpenNewChat: () => void;
  onOpenCreateChannel: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
  realtimeConnected: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const CHAT_FILTERS: Array<{ id: ChatFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'groups', label: 'Groups' },
  { id: 'pinned', label: 'Pinned' },
  { id: 'archived', label: 'Archived' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  sessionUser,
  myProfile,
  activeTab,
  onChangeTab,
  conversations,
  chatPrefsById,
  unreadCountByConv,
  totalUnread,
  profilesById,
  selectedConversationId,
  onSelectConversation,
  onToggleConversationPref,
  onDeleteConversation,
  onMarkConversationRead,
  channels,
  followedChannelIds,
  selectedChannelId,
  onSelectChannel,
  onToggleFollowChannel,
  calls,
  onStartCall,
  onOpenNewChat,
  onOpenCreateChannel,
  onOpenSettings,
  onSignOut,
  realtimeConnected,
  theme,
  onToggleTheme,
}) => {
  const [search, setSearch] = useState('');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [actionConvId, setActionConvId] = useState<string | null>(null);
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPosRef.current = null;
  };

  useEffect(() => {
    return () => {
      cancelLongPress();
    };
  }, []);

  useEffect(() => {
    if (!actionConvId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActionConvId(null);
        setConfirmDeleteConvId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actionConvId]);

  const startChatLongPress = (convId: string, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-profile-picture="true"]')) return;

    cancelLongPress();
    longPressTriggeredRef.current = false;
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      try {
        navigator.vibrate?.(18);
      } catch {
        // ignore vibration unsupported
      }
      setConfirmDeleteConvId(null);
      setActionConvId(convId);
    }, 450);
  };

  const handleChatPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressStartPosRef.current || longPressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
    const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      cancelLongPress();
    }
  };

  const actionConv = useMemo(
    () => (actionConvId ? conversations.find((c) => c.id === actionConvId) ?? null : null),
    [actionConvId, conversations]
  );

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations
      .filter((conv) => {
        const pref = chatPrefsById[conv.id];
        if (pref?.hidden) return false;
        const isArchived = Boolean(pref?.archived);
        const unread = unreadCountByConv[conv.id] ?? 0;

        if (chatFilter === 'archived') {
          if (!isArchived) return false;
        } else {
          if (isArchived) return false;
          if (chatFilter === 'unread' && unread <= 0) return false;
          if (chatFilter === 'groups' && conv.kind !== 'group') return false;
          if (chatFilter === 'pinned' && !pref?.pinned) return false;
        }

        if (!q) return true;
        const name = getConversationDisplayName(conv, sessionUser.user_id, profilesById).toLowerCase();
        const preview = getLastMessagePreview(conv).toLowerCase();
        const peerUid = getPeerUid(conv, sessionUser.user_id);
        const peerUsername = peerUid ? (profilesById[peerUid]?.username_lower ?? '') : '';
        return name.includes(q) || preview.includes(q) || peerUsername.includes(q);
      })
      .sort((a, b) => {
        const pinA = chatPrefsById[a.id]?.pinned ? 1 : 0;
        const pinB = chatPrefsById[b.id]?.pinned ? 1 : 0;
        if (pinA !== pinB) return pinB - pinA;
        const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
        const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
        return tb - ta;
      });
  }, [chatFilter, chatPrefsById, conversations, profilesById, search, sessionUser.user_id, unreadCountByConv]);

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description && c.description.toLowerCase().includes(q))
    );
  }, [channels, search]);

  const followedChannels = useMemo(
    () =>
      filteredChannels.filter(
        (c) => followedChannelIds.has(c.id) || c.owner_id === sessionUser.user_id
      ),
    [filteredChannels, followedChannelIds, sessionUser.user_id]
  );

  const discoverChannels = useMemo(
    () =>
      filteredChannels.filter(
        (c) => !followedChannelIds.has(c.id) && c.owner_id !== sessionUser.user_id
      ),
    [filteredChannels, followedChannelIds, sessionUser.user_id]
  );

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return calls;
    return calls.filter((c) => {
      const peerId = c.caller_id === sessionUser.user_id ? c.callee_id : c.caller_id;
      const p = profilesById[peerId];
      const name = (p?.display_name || p?.username || '').toLowerCase();
      return name.includes(q);
    });
  }, [calls, profilesById, search, sessionUser.user_id]);

  return (
    <div className="flex h-full w-full shrink-0 overflow-hidden border-r border-[#DCE6E0] bg-white md:w-[320px] lg:w-[360px] xl:w-[390px] dark:border-[#192A21] dark:bg-[#0B140F]">
      {/* Left Narrow Navigation Rail */}
      <nav
        aria-label="Primary sections"
        className="flex w-14 shrink-0 flex-col items-center justify-between border-r border-[#E2EBE5] bg-[#F5F9F6] py-3.5 dark:border-[#17261E] dark:bg-[#09110D]"
      >
        <div className="flex flex-col items-center gap-2">
          {/* Brand Emblem */}
          <div
            title={realtimeConnected ? 'UChat Web (Realtime connected)' : 'UChat Web (Reconnecting…)'}
            className="mb-2 flex h-10 w-10 items-center justify-center"
          >
            <UChatLogo className="h-10 w-10" />
          </div>

          <button
            type="button"
            onClick={() => onChangeTab('chats')}
            title="Chats"
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'chats'
                ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#143020] dark:text-[#25D366]'
                : 'text-[#5A7566] hover:bg-[#E8F1EC] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#14231B] dark:hover:text-white'
            }`}
          >
            <MessageSquare className="h-5 w-5" />
            {totalUnread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex min-w-4.5 items-center justify-center rounded-full bg-[#25D366] px-1 font-mono text-[10px] font-bold text-[#061A0E] tabular-nums">
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('channels')}
            title="Channels"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'channels'
                ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#143020] dark:text-[#25D366]'
                : 'text-[#5A7566] hover:bg-[#E8F1EC] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#14231B] dark:hover:text-white'
            }`}
          >
            <Radio className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('calls')}
            title="Calls"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'calls'
                ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#143020] dark:text-[#25D366]'
                : 'text-[#5A7566] hover:bg-[#E8F1EC] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#14231B] dark:hover:text-white'
            }`}
          >
            <Phone className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5A7566] transition-colors hover:bg-[#E8F1EC] hover:text-[#0E7A3E] dark:text-[#84A190] dark:hover:bg-[#14231B] dark:hover:text-[#25D366]"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Profile & Settings"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5A7566] transition-colors hover:bg-[#E8F1EC] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#14231B] dark:hover:text-white"
          >
            <Settings className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onSignOut}
            title="Log out"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5A7566] transition-colors hover:bg-red-50 hover:text-red-600 dark:text-[#84A190] dark:hover:bg-red-950/50 dark:hover:text-red-400"
          >
            <LogOut className="h-4.5 w-4.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={myProfile?.display_name || sessionUser.display_name}
            className="relative mt-1 rounded-full ring-2 ring-transparent transition-all hover:ring-[#25D366]/60"
          >
            <Avatar
              src={myProfile?.avatar_url ?? sessionUser.avatar_url}
              name={myProfile?.display_name || sessionUser.display_name || sessionUser.username}
              seed={sessionUser.user_id}
              size="sm"
              isServiceAccount={isServiceAccount(myProfile, sessionUser.user_id)}
            />
            {isVerifiedAccount(
              myProfile,
              sessionUser.user_id,
              myProfile?.display_name || sessionUser.display_name,
              myProfile?.username || sessionUser.username
            ) && (
              <span className="absolute -right-0.5 -bottom-0.5 rounded-full bg-white p-[1px] dark:bg-[#09110D]">
                <VerifiedBadge className="h-3.5 w-3.5" />
              </span>
            )}
          </button>
        </div>
      </nav>

      {/* Main List Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex h-16 shrink-0 items-center justify-between px-4">
          <h1 className="text-lg font-bold tracking-tight text-[#0D2016] dark:text-white">
            {activeTab === 'chats' ? 'Chats' : activeTab === 'channels' ? 'Channels' : 'Calls'}
          </h1>

          <div className="flex items-center gap-1">
            {activeTab === 'chats' && (
              <button
                type="button"
                onClick={onOpenNewChat}
                title="New chat or group"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#4E6B5A] transition-colors hover:bg-[#E9F5EE] hover:text-[#0E7A3E] dark:text-[#9AB5A4] dark:hover:bg-[#16281E] dark:hover:text-[#25D366]"
              >
                <MessageSquarePlus className="h-5 w-5" />
              </button>
            )}
            {activeTab === 'channels' && (
              <button
                type="button"
                onClick={onOpenCreateChannel}
                title="Create channel"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#4E6B5A] transition-colors hover:bg-[#E9F5EE] hover:text-[#0E7A3E] dark:text-[#9AB5A4] dark:hover:bg-[#16281E] dark:hover:text-[#25D366]"
              >
                <Plus className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="px-3.5 pb-2.5">
          <div className="flex items-center gap-2.5 rounded-xl border border-[#DCE6E0] bg-[#F4F8F5] px-3 py-2 focus-within:border-[#118746]/60 focus-within:bg-white dark:border-[#1B2E23] dark:bg-[#101C15] dark:focus-within:border-[#25D366]/55 dark:focus-within:bg-[#101C15]">
            <Search className="h-4 w-4 shrink-0 text-[#688574]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'chats'
                  ? 'Search chats or @username'
                  : activeTab === 'channels'
                  ? 'Search channels'
                  : 'Search call history'
              }
              className="flex-1 bg-transparent text-xs text-[#0D2016] placeholder-[#6B8576] focus:outline-none dark:text-white dark:placeholder-[#5F7C6B]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-[#6E8B7A] hover:text-[#0D2016] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Interactive Filter Tabs (Chats Only) */}
        {activeTab === 'chats' && (
          <div className="flex items-center gap-1 overflow-x-auto px-3.5 pb-2.5">
            {CHAT_FILTERS.map((f) => {
              const active = chatFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setChatFilter(f.id)}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#133321] dark:text-[#25D366]'
                      : 'bg-[#F2F6F4] text-[#4E6B5A] hover:bg-[#E7F0EB] hover:text-[#0D2016] dark:bg-[#101B15] dark:text-[#8AA796] dark:hover:bg-[#16261D] dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Items */}
        <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-4">
          {activeTab === 'chats' && (
            <>
              {filteredConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <MessageSquare className="h-8 w-8 text-[#118746]/50 dark:text-[#25D366]/45" />
                  <p className="mt-3 text-sm font-medium text-[#1E3628] dark:text-[#CFE2D6]">
                    {search || chatFilter !== 'all' ? 'No matching chats' : 'No conversations yet'}
                  </p>
                  <p className="mt-1 text-xs text-[#5B7566] dark:text-[#6F8B7A]">
                    Start a new conversation by searching for any @username on UChat.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenNewChat}
                    className="mt-4 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-semibold text-[#061A0E] hover:bg-[#20BD5A]"
                  >
                    New Chat
                  </button>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredConversations.map((conv) => {
                    const selected = conv.id === selectedConversationId;
                    const pref = chatPrefsById[conv.id];
                    const name = getConversationDisplayName(conv, sessionUser.user_id, profilesById);
                    const avatar = getConversationAvatar(conv, sessionUser.user_id, profilesById);
                    const peerUid = getPeerUid(conv, sessionUser.user_id);
                    const peerProfile = peerUid ? profilesById[peerUid] : undefined;
                    const peerUsernameFallback = peerUid ? conv.member_usernames?.[peerUid] : null;
                    const isPeerService =
                      conv.kind === 'direct' && isServiceAccount(peerProfile, peerUid, name);
                    const isPeerVerified =
                      conv.kind === 'direct' &&
                      isVerifiedAccount(peerProfile, peerUid, name, peerUsernameFallback);
                    const isOfficialPeer =
                      conv.kind === 'direct' &&
                      isOfficialRestrictedAccount(peerProfile, peerUid, name, peerUsernameFallback);
                    const peerOnline =
                      conv.kind === 'direct' && peerUid && !isOfficialPeer
                        ? Boolean(peerProfile?.online)
                        : false;
                    const typing = !isOfficialPeer && isTypingActive(conv, sessionUser.user_id);
                    const unread = unreadCountByConv[conv.id] ?? 0;
                    const lastFromMe = conv.last_message_sender_id === sessionUser.user_id;

                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onPointerDown={(e) => startChatLongPress(conv.id, e)}
                        onPointerMove={handleChatPointerMove}
                        onPointerUp={cancelLongPress}
                        onPointerCancel={cancelLongPress}
                        onPointerLeave={cancelLongPress}
                        onContextMenu={(e) => {
                          const target = e.target as HTMLElement | null;
                          if (target?.closest('[data-profile-picture="true"]')) return;
                          e.preventDefault();
                          e.stopPropagation();
                          cancelLongPress();
                          setConfirmDeleteConvId(null);
                          setActionConvId(conv.id);
                        }}
                        onClick={() => {
                          if (longPressTriggeredRef.current) {
                            longPressTriggeredRef.current = false;
                            return;
                          }
                          onSelectConversation(conv.id);
                        }}
                        className={`flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-xl px-3 py-2.5 text-left transition-colors ${
                          actionConvId === conv.id
                            ? 'bg-[#DCF5E5] ring-1 ring-[#118746]/45 dark:bg-[#163323] dark:ring-[#25D366]/50'
                            : selected
                            ? 'bg-[#E6F5EC] dark:bg-[#142B1E]'
                            : 'hover:bg-[#F3F8F5] dark:hover:bg-[#111E17]'
                        }`}
                      >
                        <Avatar
                          src={avatar}
                          name={name}
                          seed={conv.id}
                          size="md"
                          isServiceAccount={isPeerService}
                          online={conv.kind === 'direct' && !isOfficialPeer ? peerOnline : undefined}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1">
                              <span className="truncate text-sm font-semibold text-[#0D2016] dark:text-white">
                                {name}
                              </span>
                              {isPeerVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
                            </div>
                            <span
                              className={`shrink-0 font-mono text-[11px] tabular-nums ${
                                unread > 0
                                  ? 'font-semibold text-[#118746] dark:text-[#25D366]'
                                  : 'text-[#5E7A6A] dark:text-[#73907E]'
                              }`}
                            >
                              {formatConversationListTime(conv.last_message_at)}
                            </span>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1 text-xs">
                              {typing ? (
                                <span className="truncate font-medium text-[#118746] dark:text-[#25D366]">
                                  typing…
                                </span>
                              ) : (
                                <>
                                  {lastFromMe && (
                                    <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#5B7C68] dark:text-[#7EA08C]" />
                                  )}
                                  <span
                                    className={`truncate ${
                                      unread > 0
                                        ? 'font-medium text-[#183324] dark:text-[#D5EAE0]'
                                        : 'text-[#547060] dark:text-[#8AA796]'
                                    }`}
                                  >
                                    {getLastMessagePreview(conv)}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {pref?.muted && <BellOff className="h-3.5 w-3.5 text-[#698675]" />}
                              {pref?.pinned && (
                                <Pin className="h-3.5 w-3.5 text-[#118746]/80 dark:text-[#25D366]/80" />
                              )}
                              {unread > 0 && (
                                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#25D366] px-1.5 font-mono text-[11px] font-bold text-[#061A0E] tabular-nums">
                                  {unread > 99 ? '99+' : unread}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeTab === 'channels' && (
            <div className="space-y-5 px-1">
              <div>
                <div className="mb-1.5 px-2 text-xs font-medium text-[#547060] dark:text-[#799684]">Following</div>
                {followedChannels.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-[#64806F] dark:text-[#607B6A]">
                    You aren’t following any channels yet.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {followedChannels.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => onSelectChannel(ch.id)}
                        className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors ${
                          selectedChannelId === ch.id
                            ? 'bg-[#E6F5EC] dark:bg-[#142B1E]'
                            : 'hover:bg-[#F3F8F5] dark:hover:bg-[#111E17]'
                        }`}
                      >
                        <Avatar src={ch.avatar_url} name={ch.name} seed={ch.id} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-[#0D2016] dark:text-white">{ch.name}</div>
                          <div className="truncate text-xs text-[#547060] dark:text-[#85A291]">
                            {ch.description || 'Broadcast channel'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 px-2 text-xs font-medium text-[#547060] dark:text-[#799684]">Discover</div>
                {discoverChannels.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-[#64806F] dark:text-[#607B6A]">No other channels found.</p>
                ) : (
                  <div className="space-y-1">
                    {discoverChannels.map((ch) => (
                      <div
                        key={ch.id}
                        className={`flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
                          selectedChannelId === ch.id
                            ? 'bg-[#E6F5EC] dark:bg-[#142B1E]'
                            : 'hover:bg-[#F3F8F5] dark:hover:bg-[#111E17]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <Avatar src={ch.avatar_url} name={ch.name} seed={ch.id} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-[#0D2016] dark:text-white">{ch.name}</div>
                            <div className="truncate text-xs text-[#547060] dark:text-[#7D9A89]">
                              {ch.description || 'Public channel'}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFollowChannel(ch)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#118746]/35 bg-[#E6F6EC] px-2.5 py-1 text-xs font-semibold text-[#0E7A3E] hover:bg-[#D4EEDF] dark:border-[#25D366]/40 dark:bg-[#0F2A1B] dark:text-[#25D366] dark:hover:bg-[#163B26]"
                        >
                          {followedChannelIds.has(ch.id) ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Joined</span>
                            </>
                          ) : (
                            <span>Follow</span>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'calls' && (
            <>
              {filteredCalls.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <Phone className="h-8 w-8 text-[#118746]/50 dark:text-[#25D366]/45" />
                  <p className="mt-3 text-sm font-medium text-[#1E3628] dark:text-[#CFE2D6]">No recent calls</p>
                  <p className="mt-1 text-xs text-[#5B7566] dark:text-[#6F8B7A]">
                    Start a WebRTC audio or video call from any direct conversation.
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredCalls.map((call) => {
                    const isOutgoing = call.caller_id === sessionUser.user_id;
                    const peerId = isOutgoing ? call.callee_id : call.caller_id;
                    const peer = profilesById[peerId];
                    const name = peer?.display_name || (peer?.username ? `@${peer.username}` : peerId.slice(0, 8));
                    const isPeerService = isServiceAccount(peer, peerId, name);
                    const isPeerVerified = isVerifiedAccount(peer, peerId, name);
                    const isOfficialPeer = isOfficialRestrictedAccount(peer, peerId, name);
                    const isMissed =
                      !isOutgoing && (call.status === 'rejected' || call.status === 'cancelled' || (call.status === 'ended' && !call.duration_sec));

                    return (
                      <div
                        key={call.id}
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 hover:bg-[#F3F8F5] dark:hover:bg-[#111E17]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar
                            src={peer?.avatar_url}
                            name={name}
                            seed={peerId}
                            size="md"
                            isServiceAccount={isPeerService}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span
                                className={`truncate text-sm font-semibold ${
                                  isMissed ? 'text-red-600 dark:text-red-400' : 'text-[#0D2016] dark:text-white'
                                }`}
                              >
                                {name}
                              </span>
                              {isPeerVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#547060] dark:text-[#82A08E]">
                              {isMissed ? (
                                <PhoneMissed className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                              ) : isOutgoing ? (
                                <PhoneOutgoing className="h-3.5 w-3.5 text-[#118746] dark:text-[#25D366]" />
                              ) : (
                                <PhoneIncoming className="h-3.5 w-3.5 text-[#118746] dark:text-[#25D366]" />
                              )}
                              <span>
                                {call.call_type === 'video' ? 'Video' : 'Voice'}
                                {call.duration_sec ? ` · ${formatDuration(call.duration_sec)}` : ''}
                              </span>
                              <span>·</span>
                              <span className="font-mono text-[11px] tabular-nums">
                                {formatConversationListTime(call.created_at)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {!isOfficialPeer && (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onStartCall(peerId, 'audio')}
                              title="Voice call"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#E6F5EC] hover:text-[#0E7A3E] dark:text-[#8AA796] dark:hover:bg-[#192D22] dark:hover:text-[#25D366]"
                            >
                              <Phone className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartCall(peerId, 'video')}
                              title="Video call"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#E6F5EC] hover:text-[#0E7A3E] dark:text-[#8AA796] dark:hover:bg-[#192D22] dark:hover:text-[#25D366]"
                            >
                              <Video className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* App-like Long-Press Chat Action Sheet (Pin, Mute, Archive, Delete) */}
      {actionConv && (() => {
        const pref = chatPrefsById[actionConv.id];
        const name = getConversationDisplayName(actionConv, sessionUser.user_id, profilesById);
        const avatar = getConversationAvatar(actionConv, sessionUser.user_id, profilesById);
        const peerUid = getPeerUid(actionConv, sessionUser.user_id);
        const peerProfile = peerUid ? profilesById[peerUid] : undefined;
        const peerUsernameFallback = peerUid ? actionConv.member_usernames?.[peerUid] : null;
        const isPeerService =
          actionConv.kind === 'direct' && isServiceAccount(peerProfile, peerUid, name);
        const isPeerVerified =
          actionConv.kind === 'direct' &&
          isVerifiedAccount(peerProfile, peerUid, name, peerUsernameFallback);
        const peerUsername = (peerProfile?.username || peerUsernameFallback || '')
          .trim()
          .replace(/^@+/, '');
        const unread = unreadCountByConv[actionConv.id] ?? 0;
        const confirmingDelete = confirmDeleteConvId === actionConv.id;

        const closeMenu = () => {
          setActionConvId(null);
          setConfirmDeleteConvId(null);
        };

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Chat options for ${name}`}
            onClick={closeMenu}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs overflow-hidden rounded-2xl border border-[#D4E2DA] bg-white shadow-2xl dark:border-[#1E3327] dark:bg-[#0D1812]"
            >
              {/* Chat Header Summary */}
              <div className="flex items-center justify-between gap-3 border-b border-[#E6EFEA] px-4 py-3.5 dark:border-[#192B21]">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    src={avatar}
                    name={name}
                    seed={actionConv.id}
                    size="sm"
                    isServiceAccount={isPeerService}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-sm font-semibold text-[#0D2016] dark:text-white">
                        {name}
                      </span>
                      {isPeerVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
                    </div>
                    <p className="truncate text-[11px] text-[#547060] dark:text-[#84A190]">
                      {isPeerService
                        ? 'Official UChat notification'
                        : actionConv.kind === 'group'
                        ? `${actionConv.member_uids?.length ?? 0} members`
                        : peerUsername
                        ? `@${peerUsername}`
                        : 'Direct chat'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeMenu}
                  aria-label="Close chat options"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#17281F] dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {confirmingDelete ? (
                <div className="p-4">
                  <p className="text-sm font-semibold text-[#0D2016] dark:text-white">
                    Delete this chat?
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#547060] dark:text-[#8AA796]">
                    This removes <span className="font-semibold text-[#0D2016] dark:text-white">{name}</span> and its locally cached messages from your chat list.
                  </p>
                  <div className="mt-4 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteConvId(null)}
                      className="rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2 text-xs font-semibold text-[#294334] hover:bg-[#EAF2ED] dark:border-[#21382B] dark:bg-[#132219] dark:text-[#CBE0D3] dark:hover:bg-[#1B2F24]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteConversation(actionConv.id);
                        closeMenu();
                      }}
                      className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Delete chat
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-2">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleConversationPref(actionConv.id, 'pinned');
                      closeMenu();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#0D2016] transition-colors hover:bg-[#EFF7F2] dark:text-[#E5F2EA] dark:hover:bg-[#14261C]"
                  >
                    {pref?.pinned ? (
                      <PinOff className="h-4.5 w-4.5 text-[#118746] dark:text-[#25D366]" />
                    ) : (
                      <Pin className="h-4.5 w-4.5 text-[#118746] dark:text-[#25D366]" />
                    )}
                    <span>{pref?.pinned ? 'Unpin chat' : 'Pin chat'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleConversationPref(actionConv.id, 'muted');
                      closeMenu();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#0D2016] transition-colors hover:bg-[#EFF7F2] dark:text-[#E5F2EA] dark:hover:bg-[#14261C]"
                  >
                    {pref?.muted ? (
                      <Bell className="h-4.5 w-4.5 text-[#547060] dark:text-[#8DAA99]" />
                    ) : (
                      <BellOff className="h-4.5 w-4.5 text-[#547060] dark:text-[#8DAA99]" />
                    )}
                    <span>{pref?.muted ? 'Unmute notifications' : 'Mute notifications'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleConversationPref(actionConv.id, 'archived');
                      closeMenu();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#0D2016] transition-colors hover:bg-[#EFF7F2] dark:text-[#E5F2EA] dark:hover:bg-[#14261C]"
                  >
                    <Archive className="h-4.5 w-4.5 text-[#547060] dark:text-[#8DAA99]" />
                    <span>{pref?.archived ? 'Unarchive chat' : 'Archive chat'}</span>
                  </button>

                  {unread > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkConversationRead(actionConv.id);
                        closeMenu();
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#0D2016] transition-colors hover:bg-[#EFF7F2] dark:text-[#E5F2EA] dark:hover:bg-[#14261C]"
                    >
                      <CheckCheck className="h-4.5 w-4.5 text-[#118746] dark:text-[#25D366]" />
                      <span>Mark as read</span>
                    </button>
                  )}

                  <div className="my-1.5 border-t border-[#E6EFEA] dark:border-[#192B21]" />

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteConvId(actionConv.id)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-4.5 w-4.5" />
                    <span>Delete chat</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
