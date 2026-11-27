import React, { useMemo, useState } from 'react';
import {
  BellOff,
  Check,
  CheckCheck,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  Plus,
  Radio,
  Search,
  Settings,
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
  isTypingActive,
} from '../lib/utils';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAControls';

interface SidebarProps {
  sessionUser: SessionUser;
  myProfile: Profile | null;
  activeTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  conversations: Conversation[];
  chatPrefsById: Record<string, ChatPref>;
  profilesById: Record<string, Profile>;
  selectedConversationId: string | null;
  onSelectConversation: (convId: string) => void;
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
  profilesById,
  selectedConversationId,
  onSelectConversation,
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
}) => {
  const [search, setSearch] = useState('');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');

  const totalUnread = useMemo(() => {
    return Object.values(chatPrefsById).reduce((acc, pref) => {
      if (pref.archived || pref.hidden) return acc;
      return acc + (pref.unread_count || 0);
    }, 0);
  }, [chatPrefsById]);

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations
      .filter((conv) => {
        const pref = chatPrefsById[conv.id];
        if (pref?.hidden) return false;
        const isArchived = Boolean(pref?.archived);

        if (chatFilter === 'archived') {
          if (!isArchived) return false;
        } else {
          if (isArchived) return false;
          if (chatFilter === 'unread' && !(pref && pref.unread_count > 0)) return false;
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
  }, [chatFilter, chatPrefsById, conversations, profilesById, search, sessionUser.user_id]);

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
    <div className="flex h-full w-full shrink-0 border-r border-[#192A21] bg-[#0B140F] md:w-[400px] lg:w-[430px]">
      {/* Left Narrow Navigation Rail */}
      <nav
        aria-label="Primary sections"
        className="flex w-15 shrink-0 flex-col items-center justify-between border-r border-[#17261E] bg-[#09110D] py-3.5"
      >
        <div className="flex flex-col items-center gap-2">
          {/* Brand Emblem */}
          <div
            title={realtimeConnected ? 'UChat Web (Realtime connected)' : 'UChat Web (Reconnecting…)'}
            className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B2416] text-[#25D366] ring-1 ring-[#25D366]/25"
          >
            <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none">
              <path
                d="M16 4C9.4 4 4 9 4 15.2c0 2.4.8 4.7 2.2 6.5L4.8 27.5l5.9-1.5c1.6.9 3.5 1.3 5.3 1.3 6.6 0 12-5 12-11.2S22.6 4 16 4z"
                fill="currentColor"
              />
              <path
                d="M11.8 11.2v5.4c0 2.3 1.9 4.2 4.2 4.2s4.2-1.9 4.2-4.2v-5.4h-2.5v5.4c0 .95-.75 1.7-1.7 1.7s-1.7-.75-1.7-1.7v-5.4h-2.5z"
                fill="#0B2416"
              />
            </svg>
          </div>

          <button
            type="button"
            onClick={() => onChangeTab('chats')}
            title="Chats"
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              activeTab === 'chats'
                ? 'bg-[#143020] text-[#25D366]'
                : 'text-[#84A190] hover:bg-[#14231B] hover:text-white'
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
                ? 'bg-[#143020] text-[#25D366]'
                : 'text-[#84A190] hover:bg-[#14231B] hover:text-white'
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
                ? 'bg-[#143020] text-[#25D366]'
                : 'text-[#84A190] hover:bg-[#14231B] hover:text-white'
            }`}
          >
            <Phone className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={onOpenSettings}
            title="Profile & Settings"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#84A190] transition-colors hover:bg-[#14231B] hover:text-white"
          >
            <Settings className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onSignOut}
            title="Log out"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#84A190] transition-colors hover:bg-red-950/50 hover:text-red-400"
          >
            <LogOut className="h-4.5 w-4.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={myProfile?.display_name || sessionUser.display_name}
            className="mt-1 rounded-full ring-2 ring-transparent transition-all hover:ring-[#25D366]/60"
          >
            <Avatar
              src={myProfile?.avatar_url ?? sessionUser.avatar_url}
              name={myProfile?.display_name || sessionUser.display_name || sessionUser.username}
              seed={sessionUser.user_id}
              size="sm"
            />
          </button>
        </div>
      </nav>

      {/* Main List Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex h-16 shrink-0 items-center justify-between px-4">
          <h1 className="text-lg font-bold tracking-tight text-white">
            {activeTab === 'chats' ? 'Chats' : activeTab === 'channels' ? 'Channels' : 'Calls'}
          </h1>

          <div className="flex items-center gap-1">
            {activeTab === 'chats' && (
              <button
                type="button"
                onClick={onOpenNewChat}
                title="New chat or group"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AB5A4] transition-colors hover:bg-[#16281E] hover:text-[#25D366]"
              >
                <MessageSquarePlus className="h-5 w-5" />
              </button>
            )}
            {activeTab === 'channels' && (
              <button
                type="button"
                onClick={onOpenCreateChannel}
                title="Create channel"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AB5A4] transition-colors hover:bg-[#16281E] hover:text-[#25D366]"
              >
                <Plus className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="px-3.5 pb-2.5">
          <div className="flex items-center gap-2.5 rounded-xl border border-[#1B2E23] bg-[#101C15] px-3 py-2 focus-within:border-[#25D366]/55">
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
              className="flex-1 bg-transparent text-xs text-white placeholder-[#5F7C6B] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-[#6E8B7A] hover:text-white"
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
                      ? 'bg-[#133321] text-[#25D366]'
                      : 'bg-[#101B15] text-[#8AA796] hover:bg-[#16261D] hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Items */}
        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {activeTab === 'chats' && (
            <>
              {filteredConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <MessageSquare className="h-8 w-8 text-[#25D366]/45" />
                  <p className="mt-3 text-sm font-medium text-[#CFE2D6]">
                    {search || chatFilter !== 'all' ? 'No matching chats' : 'No conversations yet'}
                  </p>
                  <p className="mt-1 text-xs text-[#6F8B7A]">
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
                    const peerOnline =
                      conv.kind === 'direct' && peerUid ? Boolean(profilesById[peerUid]?.online) : false;
                    const typing = isTypingActive(conv, sessionUser.user_id);
                    const unread = pref?.unread_count ?? 0;
                    const lastFromMe = conv.last_message_sender_id === sessionUser.user_id;

                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => onSelectConversation(conv.id)}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                          selected
                            ? 'bg-[#142B1E]'
                            : 'hover:bg-[#111E17]'
                        }`}
                      >
                        <Avatar
                          src={avatar}
                          name={name}
                          seed={conv.id}
                          size="md"
                          online={conv.kind === 'direct' ? peerOnline : undefined}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-white">
                              {name}
                            </span>
                            <span
                              className={`shrink-0 font-mono text-[11px] tabular-nums ${
                                unread > 0 ? 'font-semibold text-[#25D366]' : 'text-[#73907E]'
                              }`}
                            >
                              {formatConversationListTime(conv.last_message_at)}
                            </span>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1 text-xs">
                              {typing ? (
                                <span className="truncate font-medium text-[#25D366]">
                                  typing…
                                </span>
                              ) : (
                                <>
                                  {lastFromMe && (
                                    <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#7EA08C]" />
                                  )}
                                  <span className="truncate text-[#8AA796]">
                                    {getLastMessagePreview(conv)}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {pref?.muted && <BellOff className="h-3.5 w-3.5 text-[#698675]" />}
                              {pref?.pinned && <Pin className="h-3.5 w-3.5 text-[#25D366]/80" />}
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
                <div className="mb-1.5 px-2 text-xs font-medium text-[#799684]">Following</div>
                {followedChannels.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-[#607B6A]">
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
                          selectedChannelId === ch.id ? 'bg-[#142B1E]' : 'hover:bg-[#111E17]'
                        }`}
                      >
                        <Avatar src={ch.avatar_url} name={ch.name} seed={ch.id} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-white">{ch.name}</div>
                          <div className="truncate text-xs text-[#85A291]">
                            {ch.description || 'Broadcast channel'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 px-2 text-xs font-medium text-[#799684]">Discover</div>
                {discoverChannels.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-[#607B6A]">No other channels found.</p>
                ) : (
                  <div className="space-y-1">
                    {discoverChannels.map((ch) => (
                      <div
                        key={ch.id}
                        className={`flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
                          selectedChannelId === ch.id ? 'bg-[#142B1E]' : 'hover:bg-[#111E17]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <Avatar src={ch.avatar_url} name={ch.name} seed={ch.id} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-white">{ch.name}</div>
                            <div className="truncate text-xs text-[#7D9A89]">
                              {ch.description || 'Public channel'}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFollowChannel(ch)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#25D366]/40 bg-[#0F2A1B] px-2.5 py-1 text-xs font-semibold text-[#25D366] hover:bg-[#163B26]"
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
                  <Phone className="h-8 w-8 text-[#25D366]/45" />
                  <p className="mt-3 text-sm font-medium text-[#CFE2D6]">No recent calls</p>
                  <p className="mt-1 text-xs text-[#6F8B7A]">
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
                    const isMissed =
                      !isOutgoing && (call.status === 'rejected' || call.status === 'cancelled' || (call.status === 'ended' && !call.duration_sec));

                    return (
                      <div
                        key={call.id}
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 hover:bg-[#111E17]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar src={peer?.avatar_url} name={name} seed={peerId} size="md" />
                          <div className="min-w-0">
                            <div className={`truncate text-sm font-semibold ${isMissed ? 'text-red-400' : 'text-white'}`}>
                              {name}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#82A08E]">
                              {isMissed ? (
                                <PhoneMissed className="h-3.5 w-3.5 text-red-400" />
                              ) : isOutgoing ? (
                                <PhoneOutgoing className="h-3.5 w-3.5 text-[#25D366]" />
                              ) : (
                                <PhoneIncoming className="h-3.5 w-3.5 text-[#25D366]" />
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

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onStartCall(peerId, 'audio')}
                            title="Voice call"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8AA796] hover:bg-[#192D22] hover:text-[#25D366]"
                          >
                            <Phone className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartCall(peerId, 'video')}
                            title="Video call"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8AA796] hover:bg-[#192D22] hover:text-[#25D366]"
                          >
                            <Video className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
