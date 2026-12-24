import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import type {
  Channel,
  ChannelPost,
  ChatPref,
  Conversation,
  HistorySyncBatchPayload,
  IncomingMessageSummary,
  Message,
  MessageType,
  Profile,
  SessionUser,
  SidebarTab,
} from '../types/uchat';
import * as api from '../lib/supabaseApi';
import { localDb } from '../lib/localDb';
import { uchatRealtime } from '../lib/realtime';
import {
  generateUuid,
  getConversationDisplayName,
  getPeerUid,
  isGifMessage,
  isOfficialRestrictedAccount,
  isPrivateViewMessage,
  isPrivateViewOpened,
  isStickerMessage,
  PRIVATE_VIEW_UNOPENED_TEXT,
  toggleReactionMap,
} from '../lib/utils';
import { stripRichFormatting } from '../lib/richText';
import {
  decryptTextEnvelope,
  encryptBytesV2,
  evictDecryptedMediaCache,
  inferMimeType,
  isDirectTwoPartyChat,
  isEncryptedTextEnvelope,
  primeDecryptedMediaCache,
} from '../lib/e2eeMedia';
import type { ThemeMode } from '../hooks/useTheme';
import { Sidebar } from './Sidebar';
import { ChatPane } from './ChatPane';
import { ChannelPane } from './ChannelPane';
import { UChatLogo } from './UChatLogo';
import {
  CreateChannelModal,
  ForwardModal,
  NewChatModal,
  SettingsModal,
} from './Modals';

interface WorkspaceProps {
  sessionUser: SessionUser;
  onSessionEnded: (reason?: string) => void;
  theme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  onToggleTheme: () => void;
}

const MESSAGES_FETCH_LIMIT = 150;

function isMessageGloballyDeleted(
  msg: Pick<Message, 'deleted' | 'is_deleted' | 'deleted_at'> | IncomingMessageSummary
): boolean {
  return Boolean(msg.deleted || msg.is_deleted || msg.deleted_at);
}

function isMessageHiddenForUser(
  msg: Pick<
    Message,
    'deleted_for' | 'hidden_for' | 'deleted_for_uids' | 'created_at'
  > | IncomingMessageSummary,
  myUid: string,
  clearedAt?: string | null
): boolean {
  if (Array.isArray(msg.deleted_for) && msg.deleted_for.includes(myUid)) return true;
  if (Array.isArray(msg.hidden_for) && msg.hidden_for.includes(myUid)) return true;
  if (Array.isArray(msg.deleted_for_uids) && msg.deleted_for_uids.includes(myUid)) return true;
  if (clearedAt) {
    const clearedMs = new Date(clearedAt).getTime();
    const msgMs = new Date(msg.created_at).getTime();
    if (Number.isFinite(clearedMs) && Number.isFinite(msgMs) && msgMs <= clearedMs) {
      return true;
    }
  }
  return false;
}

function sanitizeDeletedMessage(msg: Message): Message {
  if (!isMessageGloballyDeleted(msg)) return msg;
  evictDecryptedMediaCache(msg.id, msg.media_url);
  return {
    ...msg,
    deleted: true,
    text: null,
    media_url: null,
    media_name: null,
    reactions: null,
  };
}

export const Workspace: React.FC<WorkspaceProps> = ({
  sessionUser,
  onSessionEnded,
  theme,
  onSetTheme,
  onToggleTheme,
}) => {
  const myUid = sessionUser.user_id;

  const [activeTab, setActiveTab] = useState<SidebarTab>('chats');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [chatPrefsById, setChatPrefsById] = useState<Record<string, ChatPref>>({});
  const [profilesById, setProfilesById] = useState<Record<string, Profile>>({});
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>({});
  const [e2eeKeysByConv, setE2eeKeysByConv] = useState<Record<string, string>>({});
  const [incomingByConv, setIncomingByConv] = useState<
    Record<string, Record<string, IncomingMessageSummary>>
  >({});
  const [locallyReadMsgIds, setLocallyReadMsgIds] = useState<Set<string>>(() => new Set());
  const [loadingMessagesFor, setLoadingMessagesFor] = useState<string | null>(null);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);

  const [channels, setChannels] = useState<Channel[]>([]);
  const [followedChannelIds, setFollowedChannelIds] = useState<Set<string>>(new Set());
  const [channelPostsById, setChannelPostsById] = useState<Record<string, ChannelPost[]>>({});
  const [loadingChannelPosts, setLoadingChannelPosts] = useState(false);

  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [historySyncBanner, setHistorySyncBanner] = useState<{
    active: boolean;
    batchIndex?: number;
    totalBatches?: number;
  }>({ active: false });

  // Modals
  const [showNewChat, setShowNewChat] = useState(false);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [forwardingMsg, setForwardingMsg] = useState<Message | null>(null);

  const selectedConvRef = useRef<string | null>(null);
  const selectedChannelRef = useRef<string | null>(null);
  const profilesRef = useRef<Record<string, Profile>>({});
  const prefsRef = useRef<Record<string, ChatPref>>({});
  const conversationsRef = useRef<Conversation[]>([]);
  const messagesByConvRef = useRef<Record<string, Message[]>>({});
  const e2eeKeysRef = useRef<Record<string, string>>({});
  const incomingByConvRef = useRef<Record<string, Record<string, IncomingMessageSummary>>>({});
  const knownIncomingMsgIdsRef = useRef<Set<string>>(new Set());
  const notifiedMsgIdsRef = useRef<Set<string>>(new Set());
  const initialUnreadSeededRef = useRef<boolean>(false);
  const notifPromptRequestedRef = useRef<boolean>(false);
  const lastTypingSentRef = useRef<number>(0);
  const clearTypingTimerRef = useRef<number | null>(null);
  const historySyncInFlightRef = useRef<boolean>(false);
  const historySyncPendingRef = useRef<boolean>(false);
  const historyBannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    selectedConvRef.current = selectedConversationId;
  }, [selectedConversationId]);
  useEffect(() => {
    selectedChannelRef.current = selectedChannelId;
  }, [selectedChannelId]);
  useEffect(() => {
    profilesRef.current = profilesById;
  }, [profilesById]);
  useEffect(() => {
    prefsRef.current = chatPrefsById;
  }, [chatPrefsById]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  useEffect(() => {
    messagesByConvRef.current = messagesByConv;
  }, [messagesByConv]);
  useEffect(() => {
    e2eeKeysRef.current = e2eeKeysByConv;
  }, [e2eeKeysByConv]);
  useEffect(() => {
    incomingByConvRef.current = incomingByConv;
  }, [incomingByConv]);

  const decryptConversationList = useCallback(
    async (list: Conversation[], keysOverride?: Record<string, string>): Promise<Conversation[]> => {
      const keys = keysOverride ?? e2eeKeysRef.current;
      return Promise.all(
        list.map(async (conv) => {
          if (!isEncryptedTextEnvelope(conv.last_message_text)) return conv;
          const res = await decryptTextEnvelope(conv.last_message_text, {
            conversationId: conv.id,
            memberUids: conv.member_uids || [],
            convKind: conv.kind,
            syncedKeyB64: keys[conv.id] ?? null,
          });
          if (!res.failed && res.wasEncrypted) {
            return { ...conv, last_message_text: res.text };
          }
          return conv;
        })
      );
    },
    []
  );

  const decryptMessageList = useCallback(
    async (
      list: Message[],
      convLookup?: Map<string, Conversation>,
      keysOverride?: Record<string, string>
    ): Promise<Message[]> => {
      const keys = keysOverride ?? e2eeKeysRef.current;
      return Promise.all(
        list.map(async (msg) => {
          const textEnc = isEncryptedTextEnvelope(msg.text);
          const replyEnc = isEncryptedTextEnvelope(msg.reply_to_text);
          if (!textEnc && !replyEnc) return msg;

          const conv =
            convLookup?.get(msg.conversation_id) ??
            conversationsRef.current.find((c) => c.id === msg.conversation_id);
          const memberUids =
            conv?.member_uids && conv.member_uids.length > 0
              ? conv.member_uids
              : msg.member_uids || [];
          const opts = {
            conversationId: msg.conversation_id,
            memberUids,
            convKind: conv?.kind,
            syncedKeyB64: keys[msg.conversation_id] ?? null,
          };

          let nextText = msg.text;
          let nextReply = msg.reply_to_text;
          let changed = false;

          if (textEnc) {
            const res = await decryptTextEnvelope(msg.text, opts);
            if (!res.failed && res.wasEncrypted) {
              nextText = res.text;
              changed = true;
            }
          }
          if (replyEnc) {
            const res = await decryptTextEnvelope(msg.reply_to_text, opts);
            if (!res.failed && res.wasEncrypted) {
              nextReply = res.text;
              changed = true;
            }
          }

          return changed ? { ...msg, text: nextText, reply_to_text: nextReply } : msg;
        })
      );
    },
    []
  );

  const myProfile = profilesById[myUid] ?? null;

  const ensureProfilesLoaded = useCallback(
    async (uids: string[], forceRefresh = false) => {
      const uniqueIds = Array.from(new Set(uids.filter(Boolean)));
      const targets = forceRefresh
        ? uniqueIds
        : uniqueIds.filter((id) => !profilesRef.current[id]);
      if (!targets.length) return;

      const collected: Profile[] = [];
      try {
        const fetched = await api.fetchProfilesByIds(targets);
        if (fetched.length) {
          collected.push(...fetched);
        }
      } catch {
        // ignore transient batch errors and still try fallback for logged-in user
      }

      // Fallback fetch for the logged-in user so avatar_url & flags always load
      const includesMe = targets.includes(myUid);
      const foundMe = collected.some((p) => p.id === myUid);
      if (includesMe && !foundMe) {
        try {
          const selfProfile = await api.fetchMyProfile(myUid);
          if (selfProfile) {
            collected.push(selfProfile);
          }
        } catch {
          // ignore transient errors
        }
      }

      if (collected.length) {
        await localDb.putProfiles(collected);
        setProfilesById((prev) => {
          const next = { ...prev };
          for (const p of collected) next[p.id] = p;
          return next;
        });
      }
    },
    [myUid]
  );

  const refreshConversationsAndPrefs = useCallback(async (): Promise<Conversation[]> => {
    try {
      const [remoteConvs, remotePrefs] = await Promise.all([
        api.fetchConversations(myUid),
        api.fetchChatPrefs(myUid),
      ]);

      const decryptedRemoteConvs = await decryptConversationList(remoteConvs);
      const sortedConvs = [...decryptedRemoteConvs].sort((a, b) => {
        const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
        const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
        return tb - ta;
      });

      const validConvIds = new Set(sortedConvs.map((c) => c.id));
      const validPrefConvIds = new Set(remotePrefs.map((p) => p.conversation_id));

      const [removedConvIds] = await Promise.all([
        localDb.pruneConversationsNotIn(myUid, validConvIds),
        localDb.putConversations(sortedConvs),
        localDb.putChatPrefs(remotePrefs),
        localDb.pruneChatPrefsNotIn(myUid, validPrefConvIds),
      ]);

      // Replace with authoritative server list so chats deleted on Android disappear immediately
      setConversations(sortedConvs);

      const nextPrefsMap: Record<string, ChatPref> = {};
      for (const p of remotePrefs) nextPrefsMap[p.conversation_id] = p;
      setChatPrefsById(nextPrefsMap);

      if (removedConvIds.length > 0) {
        const removedSet = new Set(removedConvIds);
        setMessagesByConv((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const id of removedSet) {
            if (id in next) {
              for (const m of next[id] ?? []) {
                evictDecryptedMediaCache(m.id, m.media_url);
              }
              delete next[id];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
        setIncomingByConv((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const id of removedSet) {
            if (id in next) {
              delete next[id];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }

      // If the currently open conversation was deleted or hidden on Android, close it cleanly
      const activeConvId = selectedConvRef.current;
      if (
        activeConvId &&
        (!validConvIds.has(activeConvId) || Boolean(nextPrefsMap[activeConvId]?.hidden))
      ) {
        setSelectedConversationId(null);
      }

      const allMemberUids = sortedConvs.flatMap((c) => c.member_uids || []);
      void ensureProfilesLoaded([myUid, ...allMemberUids], true);
      return sortedConvs;
    } catch {
      // Offline / transient network error -> local IndexedDB cache stays active
      return conversationsRef.current;
    }
  }, [decryptConversationList, ensureProfilesLoaded, myUid]);

  const refreshChannels = useCallback(async () => {
    try {
      const [remoteChannels, followed] = await Promise.all([
        api.fetchChannels(),
        api.fetchFollowedChannels(myUid),
      ]);
      const validIds = new Set(remoteChannels.map((c) => c.id));
      await Promise.all([
        localDb.putChannels(remoteChannels),
        localDb.pruneChannelsNotIn(validIds),
      ]);
      setChannels(remoteChannels);
      setFollowedChannelIds(new Set(followed.map((f) => f.channel_id)));
      if (selectedChannelRef.current && !validIds.has(selectedChannelRef.current)) {
        setSelectedChannelId(null);
      }
    } catch {
      // Keep local cache
    }
  }, [myUid]);

  const markConversationReadAndDelivered = useCallback(
    async (convId: string, list: Array<Message | IncomingMessageSummary> = []) => {
      const readReceiptsEnabled = profilesRef.current[myUid]?.read_receipts ?? true;

      // Combine passed messages, loaded messages, and tracked incoming summaries for this chat
      const combinedById = new Map<string, Message | IncomingMessageSummary>();
      for (const summary of Object.values(incomingByConvRef.current[convId] ?? {})) {
        combinedById.set(summary.id, summary);
      }
      for (const m of messagesByConvRef.current[convId] ?? []) {
        combinedById.set(m.id, m);
      }
      for (const m of list) {
        combinedById.set(m.id, m);
      }

      const incomingCandidates = Array.from(combinedById.values()).filter(
        (m) => m.sender_id !== myUid && !m.deleted
      );

      const unreadLocalIds = incomingCandidates
        .filter((m) => !(m.read_by || []).includes(myUid))
        .map((m) => m.id);

      if (unreadLocalIds.length > 0) {
        setLocallyReadMsgIds((prev) => {
          const next = new Set(prev);
          for (const id of unreadLocalIds) next.add(id);
          return next;
        });

        // Optimistically update read_by & delivered_to in incomingByConv and messagesByConv
        setIncomingByConv((prev) => {
          const convMap = prev[convId];
          if (!convMap) return prev;
          let changed = false;
          const nextConvMap = { ...convMap };
          for (const id of unreadLocalIds) {
            const item = nextConvMap[id];
            if (item) {
              changed = true;
              nextConvMap[id] = {
                ...item,
                delivered_to: Array.from(new Set([...(item.delivered_to || []), myUid])),
                read_by: Array.from(new Set([...(item.read_by || []), myUid])),
              };
            }
          }
          return changed ? { ...prev, [convId]: nextConvMap } : prev;
        });

        setMessagesByConv((prev) => {
          const existing = prev[convId];
          if (!existing || existing.length === 0) return prev;
          const idSet = new Set(unreadLocalIds);
          const updatedFull: Message[] = [];
          const nextList = existing.map((m) => {
            if (!idSet.has(m.id)) return m;
            const patched: Message = {
              ...m,
              delivered_to: Array.from(new Set([...(m.delivered_to || []), myUid])),
              read_by: readReceiptsEnabled
                ? Array.from(new Set([...(m.read_by || []), myUid]))
                : m.read_by || [],
            };
            updatedFull.push(patched);
            return patched;
          });
          if (updatedFull.length > 0) {
            localDb.putMessages(updatedFull).catch(() => {});
          }
          return { ...prev, [convId]: nextList };
        });
      }

      const toUpdate = incomingCandidates.filter((m) => {
        const needsDelivered = !(m.delivered_to || []).includes(myUid);
        const needsRead = readReceiptsEnabled && !(m.read_by || []).includes(myUid);
        return needsDelivered || needsRead;
      });

      if (toUpdate.length > 0) {
        await Promise.all(
          toUpdate.slice(-40).map((m) => {
            const nextDelivered = Array.from(new Set([...(m.delivered_to || []), myUid]));
            const nextRead = readReceiptsEnabled
              ? Array.from(new Set([...(m.read_by || []), myUid]))
              : m.read_by || [];
            return api
              .updateMessage(m.id, { delivered_to: nextDelivered, read_by: nextRead })
              .catch(() => {});
          })
        );
        uchatRealtime.broadcastTableChanged('messages', { conversation_id: convId });
      }

      const pref = prefsRef.current[convId];
      if (!pref || pref.unread_count > 0) {
        const nextPref: ChatPref = {
          owner_id: myUid,
          conversation_id: convId,
          pinned: pref?.pinned ?? false,
          archived: pref?.archived ?? false,
          muted: pref?.muted ?? false,
          hidden: pref?.hidden ?? false,
          unread_count: 0,
        };
        setChatPrefsById((prev) => ({ ...prev, [convId]: nextPref }));
        localDb.putChatPrefs([nextPref]).catch(() => {});
        api.upsertChatPref(nextPref).catch(() => {});
        uchatRealtime.broadcastTableChanged('chat_prefs', { conversation_id: convId });
      }
    },
    [myUid]
  );

  const loadMessagesForConversation = useCallback(
    async (convId: string, showSpinner = false) => {
      const clearedAt = prefsRef.current[convId]?.cleared_at ?? null;

      // 1. Instant local-first read from IndexedDB (only show before first paint of this chat)
      const rawCached = await localDb.getMessages(convId);
      const cached = (await decryptMessageList(rawCached))
        .filter((m) => !isMessageHiddenForUser(m, myUid, clearedAt))
        .map(sanitizeDeletedMessage);

      if (cached.length > 0) {
        setMessagesByConv((prev) => {
          if ((prev[convId]?.length ?? 0) > 0) return prev;
          return { ...prev, [convId]: cached };
        });
      }

      if (showSpinner && cached.length === 0) {
        setLoadingMessagesFor(convId);
      }

      // 2. Reconcile strictly with Supabase so any message/document deleted on Android is purged
      try {
        const rawRemote = await api.fetchMessages(convId, MESSAGES_FETCH_LIMIT);
        const decryptedRemote = await decryptMessageList(rawRemote);
        const remoteIds = new Set(rawRemote.map((m) => m.id));
        const visibleRemote = decryptedRemote
          .filter((m) => !isMessageHiddenForUser(m, myUid, clearedAt))
          .map(sanitizeDeletedMessage);
        const visibleRemoteIds = new Set(visibleRemote.map((m) => m.id));

        const oldestRemoteMs =
          rawRemote.length > 0
            ? Math.min(...rawRemote.map((m) => new Date(m.created_at).getTime()))
            : Infinity;

        // Preserve older phone-synced history ONLY if it sits strictly before a full server page
        const existingLocal = new Map<string, Message>();
        for (const m of cached) existingLocal.set(m.id, m);
        for (const m of messagesByConvRef.current[convId] ?? []) existingLocal.set(m.id, m);

        const staleIds: string[] = [];
        const keptLocalOlder: Message[] = [];
        const keptPending: Message[] = [];

        for (const m of existingLocal.values()) {
          if (m._pending) {
            if (!remoteIds.has(m.id)) keptPending.push(m);
            continue;
          }
          if (remoteIds.has(m.id)) {
            if (!visibleRemoteIds.has(m.id)) {
              staleIds.push(m.id);
              evictDecryptedMediaCache(m.id, m.media_url);
            }
            continue;
          }

          const msgMs = new Date(m.created_at).getTime();
          const isStrictlyOlderHistory =
            Boolean(m._historySynced) &&
            rawRemote.length >= MESSAGES_FETCH_LIMIT &&
            Number.isFinite(msgMs) &&
            msgMs < oldestRemoteMs &&
            !isMessageHiddenForUser(m, myUid, clearedAt);

          if (isStrictlyOlderHistory) {
            keptLocalOlder.push(sanitizeDeletedMessage(m));
          } else {
            // Deleted on Android / Supabase -> purge from IndexedDB & UI immediately
            staleIds.push(m.id);
            evictDecryptedMediaCache(m.id, m.media_url);
          }
        }

        // Also purge any remote rows hidden for this user
        for (const m of decryptedRemote) {
          if (!visibleRemoteIds.has(m.id)) {
            staleIds.push(m.id);
            evictDecryptedMediaCache(m.id, m.media_url);
          }
        }

        await Promise.all([
          staleIds.length > 0 ? localDb.deleteMessages(staleIds) : Promise.resolve(),
          visibleRemote.length > 0 ? localDb.putMessages(visibleRemote) : Promise.resolve(),
        ]);

        const senderIds = visibleRemote.map((m) => m.sender_id).filter(Boolean);
        if (senderIds.length > 0) {
          void ensureProfilesLoaded(senderIds);
        }

        const reconciledMap = new Map<string, Message>();
        for (const m of keptLocalOlder) reconciledMap.set(m.id, m);
        for (const m of visibleRemote) reconciledMap.set(m.id, m);
        for (const m of keptPending) reconciledMap.set(m.id, m);

        const finalReconciled = Array.from(reconciledMap.values()).sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );

        setMessagesByConv((prev) => ({
          ...prev,
          [convId]: finalReconciled,
        }));

        // Reconcile unread incoming tracking so deleted messages never stay counted
        setIncomingByConv((prev) => {
          const nextConvMap: Record<string, IncomingMessageSummary> = {};
          for (const m of finalReconciled) {
            if (m.sender_id !== myUid && !isMessageGloballyDeleted(m)) {
              nextConvMap[m.id] = m;
            }
          }
          return { ...prev, [convId]: nextConvMap };
        });

        if (selectedConvRef.current === convId && !document.hidden) {
          void markConversationReadAndDelivered(convId, visibleRemote);
        }
      } catch {
        // Offline -> cached messages remain cleanly displayed
      } finally {
        setLoadingMessagesFor((curr) => (curr === convId ? null : curr));
      }
    },
    [decryptMessageList, ensureProfilesLoaded, markConversationReadAndDelivered, myUid]
  );

  const loadPostsForChannel = useCallback(async (channelId: string) => {
    const cached = await localDb.getChannelPosts(channelId);
    if (cached.length > 0) {
      setChannelPostsById((prev) => ({ ...prev, [channelId]: cached }));
    } else {
      setLoadingChannelPosts(true);
    }

    try {
      const remote = await api.fetchChannelPosts(channelId);
      const validIds = new Set(remote.map((p) => p.id));
      await Promise.all([
        localDb.putChannelPosts(remote),
        localDb.pruneChannelPostsNotIn(channelId, validIds),
      ]);
      setChannelPostsById((prev) => ({
        ...prev,
        [channelId]: [...remote].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        ),
      }));
    } catch {
      // Keep local cache
    } finally {
      setLoadingChannelPosts(false);
    }
  }, []);

  // Desktop Notification helper (deduplicated per message ID)
  const notifyNewMessage = useCallback(
    (msg: Message | IncomingMessageSummary) => {
      if (msg.sender_id === myUid || msg.deleted) return;
      if (notifiedMsgIdsRef.current.has(msg.id)) return;
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      if (!document.hidden && selectedConvRef.current === msg.conversation_id) return;
      if (prefsRef.current[msg.conversation_id]?.muted) return;

      notifiedMsgIdsRef.current.add(msg.id);

      const conv = conversationsRef.current.find((c) => c.id === msg.conversation_id);
      const senderProfile = profilesRef.current[msg.sender_id];
      const title = conv
        ? getConversationDisplayName(conv, myUid, profilesRef.current)
        : senderProfile?.display_name || msg.sender_name || 'New UChat message';

      void (async () => {
        const isPrivate = isPrivateViewMessage(msg);
        let body = '';
        if (isPrivate) {
          body = isPrivateViewOpened(msg, myUid) ? 'Opened' : PRIVATE_VIEW_UNOPENED_TEXT;
        } else if (isStickerMessage(msg)) {
          body = 'Sticker';
        } else if (isGifMessage(msg)) {
          body = 'GIF';
        } else {
          let resolvedMsgText = msg.text;
          if (isEncryptedTextEnvelope(msg.text)) {
            const dec = await decryptTextEnvelope(msg.text, {
              conversationId: msg.conversation_id,
              memberUids: conv?.member_uids || [],
              convKind: conv?.kind,
              syncedKeyB64: e2eeKeysRef.current[msg.conversation_id] ?? null,
            });
            resolvedMsgText = !dec.failed ? dec.text : '';
          }

          const strippedText = stripRichFormatting(resolvedMsgText).trim();
          body =
            strippedText ||
            (msg.message_type === 'image'
              ? '📷 Photo'
              : msg.message_type === 'document' || msg.message_type === 'file'
              ? '📄 Document'
              : msg.message_type === 'voice'
              ? 'Voice message'
              : isEncryptedTextEnvelope(msg.text)
              ? '🔒 Encrypted message'
              : msg.message_type
              ? `Sent a ${msg.message_type}`
              : 'New message');
        }

        try {
          const notif = new Notification(title, {
            body,
            icon: '/pwa-192x192.png',
            tag: `uchat-${msg.conversation_id}`,
          });
          notif.onclick = () => {
            window.focus();
            setActiveTab('chats');
            setSelectedConversationId(msg.conversation_id);
            notif.close();
          };
        } catch {
          // Ignore notification errors in restricted contexts
        }
      })();
    },
    [myUid]
  );

  // Sync incoming messages across all conversations for unread badges & browser notifications
  const syncIncomingUnreadMessages = useCallback(
    async (convIds: string[], notifyNew: boolean) => {
      if (!convIds.length) return;
      try {
        const rows = await api.fetchIncomingMessagesForConversations(convIds, myUid);
        const newlyArrivedUnread: IncomingMessageSummary[] = [];
        const rebuiltByConv: Record<string, Record<string, IncomingMessageSummary>> = {};
        for (const id of convIds) {
          rebuiltByConv[id] = {};
        }

        for (const row of rows) {
          if (!row.id || !row.conversation_id || row.sender_id === myUid) continue;
          const clearedAt = prefsRef.current[row.conversation_id]?.cleared_at ?? null;
          if (isMessageGloballyDeleted(row) || isMessageHiddenForUser(row, myUid, clearedAt)) {
            continue;
          }
          if (!rebuiltByConv[row.conversation_id]) {
            rebuiltByConv[row.conversation_id] = {};
          }
          rebuiltByConv[row.conversation_id][row.id] = row;

          const isNew = !knownIncomingMsgIdsRef.current.has(row.id);
          knownIncomingMsgIdsRef.current.add(row.id);
          const alreadyRead = Array.isArray(row.read_by) && row.read_by.includes(myUid);
          if (notifyNew && initialUnreadSeededRef.current && isNew && !alreadyRead) {
            newlyArrivedUnread.push(row);
          }
        }
        initialUnreadSeededRef.current = true;

        setIncomingByConv((prev) => {
          const next = { ...prev };
          for (const id of convIds) {
            next[id] = rebuiltByConv[id] ?? {};
          }
          return next;
        });

        for (const msg of newlyArrivedUnread) {
          if (!document.hidden && selectedConvRef.current === msg.conversation_id) {
            void markConversationReadAndDelivered(msg.conversation_id, [msg]);
          } else {
            notifyNewMessage(msg);
          }
        }
      } catch {
        // Offline / transient network error
      }
    },
    [markConversationReadAndDelivered, myUid, notifyNewMessage]
  );

  // Pull, merge into IndexedDB + live UI, and ACK phone history sync batches
  const pullHistorySyncBatches = useCallback(async () => {
    if (historySyncInFlightRef.current) {
      historySyncPendingRef.current = true;
      return;
    }

    historySyncInFlightRef.current = true;
    try {
      const batches = await api.pullHistorySyncBatches();
      if (!batches || batches.length === 0) {
        if (historyBannerTimerRef.current === null) {
          setHistorySyncBanner((prev) => (prev.active ? { active: false } : prev));
        }
        return;
      }

      if (historyBannerTimerRef.current !== null) {
        window.clearTimeout(historyBannerTimerRef.current);
        historyBannerTimerRef.current = null;
      }

      const convMap = new Map<string, Conversation>();
      const msgMap = new Map<string, Message>();
      const syncedKeysMap: Record<string, string> = {};
      const batchIds: string[] = [];
      let latestBatchIndex: number | undefined;
      let latestTotalBatches: number | undefined;

      for (const batch of batches) {
        if (!batch || !batch.id) continue;
        batchIds.push(batch.id);

        if (typeof batch.batch_index === 'number') {
          latestBatchIndex =
            latestBatchIndex === undefined
              ? batch.batch_index
              : Math.max(latestBatchIndex, batch.batch_index);
        }
        if (typeof batch.total_batches === 'number') {
          latestTotalBatches =
            latestTotalBatches === undefined
              ? batch.total_batches
              : Math.max(latestTotalBatches, batch.total_batches);
        }

        let payloadObj: HistorySyncBatchPayload | null = null;
        if (typeof batch.payload === 'string') {
          try {
            payloadObj = JSON.parse(batch.payload) as HistorySyncBatchPayload;
          } catch {
            payloadObj = null;
          }
        } else if (batch.payload && typeof batch.payload === 'object') {
          payloadObj = batch.payload;
        }

        if (!payloadObj) continue;

        const rawKeys = payloadObj.e2ee_keys ?? payloadObj.e2eeKeys;
        if (rawKeys && typeof rawKeys === 'object') {
          for (const [convId, keyB64] of Object.entries(rawKeys)) {
            if (typeof convId === 'string' && typeof keyB64 === 'string' && keyB64.trim()) {
              syncedKeysMap[convId] = keyB64.trim();
            }
          }
        }

        if (Array.isArray(payloadObj.conversations)) {
          for (const rawConv of payloadObj.conversations) {
            if (!rawConv || !rawConv.id) continue;
            const memberUids = Array.isArray(rawConv.member_uids)
              ? rawConv.member_uids.includes(myUid)
                ? rawConv.member_uids
                : [...rawConv.member_uids, myUid]
              : [myUid];
            convMap.set(rawConv.id, {
              ...rawConv,
              member_uids: memberUids,
              admin_uids: Array.isArray(rawConv.admin_uids) ? rawConv.admin_uids : [],
            });
          }
        }

        if (Array.isArray(payloadObj.messages)) {
          for (const rawMsg of payloadObj.messages) {
            if (!rawMsg || !rawMsg.id || !rawMsg.conversation_id) continue;
            const clearedAt = prefsRef.current[rawMsg.conversation_id]?.cleared_at ?? null;
            if (isMessageHiddenForUser(rawMsg, myUid, clearedAt)) continue;
            msgMap.set(
              rawMsg.id,
              sanitizeDeletedMessage({
                ...rawMsg,
                member_uids: Array.isArray(rawMsg.member_uids) ? rawMsg.member_uids : [],
                delivered_to: Array.isArray(rawMsg.delivered_to) ? rawMsg.delivered_to : [],
                read_by: Array.isArray(rawMsg.read_by) ? rawMsg.read_by : [],
                starred_by: Array.isArray(rawMsg.starred_by) ? rawMsg.starred_by : [],
                forwarded: Boolean(rawMsg.forwarded),
                edited: Boolean(rawMsg.edited),
                deleted: Boolean(rawMsg.deleted || rawMsg.is_deleted || rawMsg.deleted_at),
                created_at: rawMsg.created_at || new Date().toISOString(),
                _historySynced: true,
              })
            );
          }
        }
      }

      setHistorySyncBanner({
        active: true,
        batchIndex: latestBatchIndex,
        totalBatches: latestTotalBatches,
      });

      const hasSyncedKeys = Object.keys(syncedKeysMap).length > 0;
      const mergedKeysMap = hasSyncedKeys
        ? { ...e2eeKeysRef.current, ...syncedKeysMap }
        : e2eeKeysRef.current;

      if (hasSyncedKeys) {
        e2eeKeysRef.current = mergedKeysMap;
        setE2eeKeysByConv(mergedKeysMap);
      }

      const mergedConvs = await decryptConversationList(
        Array.from(convMap.values()),
        mergedKeysMap
      );
      const convLookup = new Map<string, Conversation>();
      for (const c of conversationsRef.current) convLookup.set(c.id, c);
      for (const c of mergedConvs) convLookup.set(c.id, c);

      const mergedMsgs = await decryptMessageList(
        Array.from(msgMap.values()),
        convLookup,
        mergedKeysMap
      );

      // 1. Save merged conversations, messages & E2EE keys into IndexedDB first
      await Promise.all([
        mergedConvs.length > 0 ? localDb.putConversations(mergedConvs) : Promise.resolve(),
        mergedMsgs.length > 0 ? localDb.putMessages(mergedMsgs) : Promise.resolve(),
        hasSyncedKeys ? localDb.putE2eeKeys(syncedKeysMap) : Promise.resolve(),
      ]);

      // 2. Immediately ACK processed batch IDs so temporary chunks are deleted from Supabase
      if (batchIds.length > 0) {
        await api.ackHistorySyncBatches(batchIds).catch(() => {});
      }

      // 3. Update active chat list state immediately (deduplicated by id, sorted by last_message_at)
      if (mergedConvs.length > 0) {
        setConversations((prev) => {
          const map = new Map<string, Conversation>();
          for (const c of prev) map.set(c.id, c);
          for (const c of mergedConvs) {
            const existing = map.get(c.id);
            if (!existing) {
              map.set(c.id, c);
            } else {
              const existingTs = existing.last_message_at
                ? new Date(existing.last_message_at).getTime()
                : 0;
              const incomingTs = c.last_message_at
                ? new Date(c.last_message_at).getTime()
                : 0;
              map.set(
                c.id,
                incomingTs >= existingTs
                  ? { ...existing, ...c }
                  : { ...c, ...existing }
              );
            }
          }
          return Array.from(map.values()).sort((a, b) => {
            const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
            const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
            return tb - ta;
          });
        });

        const allUids = mergedConvs.flatMap((c) => c.member_uids || []);
        void ensureProfilesLoaded([myUid, ...allUids], true);
      }

      // 4. Update messagesByConv immediately (deduplicated by id, sorted ascending by created_at)
      if (mergedMsgs.length > 0) {
        const grouped = new Map<string, Message[]>();
        for (const msg of mergedMsgs) {
          knownIncomingMsgIdsRef.current.add(msg.id);
          const arr = grouped.get(msg.conversation_id) ?? [];
          arr.push(msg);
          grouped.set(msg.conversation_id, arr);
        }

        setMessagesByConv((prev) => {
          const next = { ...prev };
          for (const [convId, incoming] of grouped.entries()) {
            const byId = new Map<string, Message>();
            for (const existing of prev[convId] ?? []) byId.set(existing.id, existing);
            for (const m of incoming) byId.set(m.id, m);
            next[convId] = Array.from(byId.values()).sort(
              (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
            );
          }
          return next;
        });

        setIncomingByConv((prev) => {
          const next = { ...prev };
          for (const msg of mergedMsgs) {
            if (msg.sender_id === myUid || msg.deleted) continue;
            const convMap = next[msg.conversation_id] ? { ...next[msg.conversation_id] } : {};
            convMap[msg.id] = msg;
            next[msg.conversation_id] = convMap;
          }
          return next;
        });
      }

      const isFinalBatch =
        typeof latestBatchIndex === 'number' &&
        typeof latestTotalBatches === 'number' &&
        latestTotalBatches > 0 &&
        (latestBatchIndex >= latestTotalBatches || latestBatchIndex + 1 >= latestTotalBatches);

      historyBannerTimerRef.current = window.setTimeout(
        () => {
          historyBannerTimerRef.current = null;
          setHistorySyncBanner({ active: false });
        },
        isFinalBatch ? 1600 : 7500
      );
    } catch {
      // Transient error: next 6s tick or Realtime broadcast will retry cleanly
    } finally {
      historySyncInFlightRef.current = false;
      if (historySyncPendingRef.current) {
        historySyncPendingRef.current = false;
        void pullHistorySyncBatches();
      }
    }
  }, [decryptConversationList, decryptMessageList, ensureProfilesLoaded, myUid]);

  // Initial Hydrate: Local-first IndexedDB -> Live Supabase -> Realtime Connect
  useEffect(() => {
    let active = true;

    async function hydrate() {
      const [
        cachedConvs,
        cachedPrefs,
        cachedProfiles,
        cachedChannels,
        cachedAllMsgs,
        cachedE2eeKeys,
      ] = await Promise.all([
        localDb.getConversationsForUser(myUid),
        localDb.getChatPrefs(myUid),
        localDb.getProfiles(),
        localDb.getChannels(),
        localDb.getAllMessages(),
        localDb.getE2eeKeys(),
      ]);

      if (!active) return;
      if (Object.keys(cachedE2eeKeys).length) {
        e2eeKeysRef.current = cachedE2eeKeys;
        setE2eeKeysByConv(cachedE2eeKeys);
      }
      if (cachedConvs.length) {
        const decryptedCachedConvs = await decryptConversationList(cachedConvs, cachedE2eeKeys);
        if (active) setConversations(decryptedCachedConvs);
      }
      if (Object.keys(cachedPrefs).length) setChatPrefsById(cachedPrefs);
      if (Object.keys(cachedProfiles).length) setProfilesById(cachedProfiles);
      if (cachedChannels.length) setChannels(cachedChannels);

      if (cachedAllMsgs.length) {
        const seededIncoming: Record<string, Record<string, IncomingMessageSummary>> = {};
        for (const msg of cachedAllMsgs) {
          if (!msg.id || !msg.conversation_id) continue;
          knownIncomingMsgIdsRef.current.add(msg.id);
          if (msg.sender_id !== myUid && !msg.deleted) {
            if (!seededIncoming[msg.conversation_id]) seededIncoming[msg.conversation_id] = {};
            seededIncoming[msg.conversation_id][msg.id] = msg;
          }
        }
        setIncomingByConv(seededIncoming);
      }

      // Fetch logged-in user's profile explicitly + update online presence
      void ensureProfilesLoaded([myUid], true);
      api
        .updateMyProfile(myUid, { online: true, last_seen: new Date().toISOString() })
        .then((p) => {
          if (p && active) {
            localDb.putProfiles([p]);
            setProfilesById((prev) => ({ ...prev, [p.id]: p }));
          }
        })
        .catch(() => {});

      const [loadedConvs] = await Promise.all([
        refreshConversationsAndPrefs(),
        refreshChannels(),
        pullHistorySyncBatches(),
      ]);

      if (active) {
        const convIds = Array.from(
          new Set([
            ...cachedConvs.map((c) => c.id),
            ...loadedConvs.map((c) => c.id),
          ])
        );
        await syncIncomingUnreadMessages(convIds, false);
      }
    }

    hydrate();

    // Poll history sync batches every 6 seconds while logged in
    const historyPollInterval = window.setInterval(() => {
      void pullHistorySyncBatches();
    }, 6000);

    // Background reconciliation every 10 seconds (keeps deletions, unread badges & chats synced)
    const unreadPollInterval = window.setInterval(() => {
      void refreshConversationsAndPrefs().then((convs) => {
        const convIds = convs.map((c) => c.id);
        if (convIds.length > 0) {
          void syncIncomingUnreadMessages(convIds, true);
        }
      });
      if (selectedConvRef.current) {
        void loadMessagesForConversation(selectedConvRef.current, false);
      }
    }, 10_000);

    // Connect Supabase Realtime WebSocket (`realtime:uchat-sync`)
    uchatRealtime.connect();
    const unsubStatus = uchatRealtime.onStatus(setRealtimeConnected);

    const unsubEvents = uchatRealtime.onEvent((evt) => {
      const t = evt.table;

      // Handle hard DELETE postgres_changes events immediately (messages, conversations, channels)
      if (evt.source === 'postgres_changes' && evt.eventType === 'DELETE') {
        const deletedId = String(evt.oldRecord?.id ?? evt.record?.id ?? '');
        const deletedConvId = String(evt.oldRecord?.conversation_id ?? evt.record?.conversation_id ?? '');

        if (t === 'messages' && deletedId) {
          evictDecryptedMediaCache(deletedId);
          localDb.deleteMessages([deletedId]).catch(() => {});
          setMessagesByConv((prev) => {
            let changed = false;
            const next = { ...prev };
            const targetConvIds = deletedConvId ? [deletedConvId] : Object.keys(prev);
            for (const cid of targetConvIds) {
              const list = prev[cid];
              if (list && list.some((m) => m.id === deletedId)) {
                next[cid] = list.filter((m) => m.id !== deletedId);
                changed = true;
              }
            }
            return changed ? next : prev;
          });
          setIncomingByConv((prev) => {
            let changed = false;
            const next = { ...prev };
            const targetConvIds = deletedConvId ? [deletedConvId] : Object.keys(prev);
            for (const cid of targetConvIds) {
              if (prev[cid] && deletedId in prev[cid]) {
                const copy = { ...prev[cid] };
                delete copy[deletedId];
                next[cid] = copy;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
          void refreshConversationsAndPrefs();
          return;
        }

        if (t === 'conversations' && deletedId) {
          localDb.deleteConversation(deletedId).catch(() => {});
          setConversations((prev) => prev.filter((c) => c.id !== deletedId));
          setMessagesByConv((prev) => {
            if (!(deletedId in prev)) return prev;
            for (const m of prev[deletedId] ?? []) evictDecryptedMediaCache(m.id, m.media_url);
            const next = { ...prev };
            delete next[deletedId];
            return next;
          });
          setIncomingByConv((prev) => {
            if (!(deletedId in prev)) return prev;
            const next = { ...prev };
            delete next[deletedId];
            return next;
          });
          if (selectedConvRef.current === deletedId) {
            setSelectedConversationId(null);
          }
          return;
        }

        if (t === 'channel_posts' && deletedId) {
          localDb.deleteChannelPosts([deletedId]).catch(() => {});
          setChannelPostsById((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [cid, list] of Object.entries(prev)) {
              if (list.some((p) => p.id === deletedId)) {
                next[cid] = list.filter((p) => p.id !== deletedId);
                changed = true;
              }
            }
            return changed ? next : prev;
          });
          return;
        }

        if (t === 'channels' && deletedId) {
          localDb.deleteChannel(deletedId).catch(() => {});
          setChannels((prev) => prev.filter((c) => c.id !== deletedId));
          if (selectedChannelRef.current === deletedId) {
            setSelectedChannelId(null);
          }
          return;
        }
      }

      // Direct idempotent merge if postgres_changes carries the exact message record (INSERT / UPDATE)
      if (evt.source === 'postgres_changes' && t === 'messages' && evt.record) {
        const rawMsg = evt.record as unknown as Message;
        if (rawMsg.id && rawMsg.conversation_id) {
          void (async () => {
            const clearedAt = prefsRef.current[rawMsg.conversation_id]?.cleared_at ?? null;
            if (isMessageHiddenForUser(rawMsg, myUid, clearedAt)) {
              evictDecryptedMediaCache(rawMsg.id, rawMsg.media_url);
              localDb.deleteMessages([rawMsg.id]).catch(() => {});
              setMessagesByConv((prev) => {
                const list = prev[rawMsg.conversation_id];
                if (!list || !list.some((m) => m.id === rawMsg.id)) return prev;
                return {
                  ...prev,
                  [rawMsg.conversation_id]: list.filter((m) => m.id !== rawMsg.id),
                };
              });
              setIncomingByConv((prev) => {
                const convMap = prev[rawMsg.conversation_id];
                if (!convMap || !(rawMsg.id in convMap)) return prev;
                const copy = { ...convMap };
                delete copy[rawMsg.id];
                return { ...prev, [rawMsg.conversation_id]: copy };
              });
              return;
            }

            const [decrypted] = await decryptMessageList([rawMsg]);
            const msg = sanitizeDeletedMessage(decrypted);
            const isDeleted = isMessageGloballyDeleted(msg);
            const isNewIncoming =
              msg.sender_id !== myUid &&
              !isDeleted &&
              !knownIncomingMsgIdsRef.current.has(msg.id);
            knownIncomingMsgIdsRef.current.add(msg.id);

            localDb.putMessages([msg]).catch(() => {});
            setMessagesByConv((prev) => {
              const list = prev[msg.conversation_id] ?? [];
              const exists = list.some((m) => m.id === msg.id);
              const next = exists
                ? list.map((m) => (m.id === msg.id ? msg : m))
                : [...list, msg].sort(
                    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
                  );
              return { ...prev, [msg.conversation_id]: next };
            });

            if (msg.sender_id !== myUid) {
              setIncomingByConv((prev) => {
                const copy = { ...(prev[msg.conversation_id] ?? {}) };
                if (isDeleted) {
                  delete copy[msg.id];
                } else {
                  copy[msg.id] = msg;
                }
                return { ...prev, [msg.conversation_id]: copy };
              });
            }

            // If a new live message arrives in a previously deleted/hidden chat, un-hide it
            if (!isDeleted && evt.eventType === 'INSERT' && prefsRef.current[msg.conversation_id]?.hidden) {
              const prevPref = prefsRef.current[msg.conversation_id];
              const unhidden: ChatPref = {
                owner_id: myUid,
                conversation_id: msg.conversation_id,
                pinned: prevPref?.pinned ?? false,
                archived: prevPref?.archived ?? false,
                muted: prevPref?.muted ?? false,
                hidden: false,
                unread_count: prevPref?.unread_count ?? 0,
              };
              setChatPrefsById((prev) => ({ ...prev, [msg.conversation_id]: unhidden }));
              localDb.putChatPrefs([unhidden]).catch(() => {});
              api.upsertChatPref(unhidden).catch(() => {});
            }

            if (!isDeleted) {
              if (selectedConvRef.current === msg.conversation_id && !document.hidden) {
                void markConversationReadAndDelivered(msg.conversation_id, [msg]);
              } else if (evt.eventType === 'INSERT' || isNewIncoming) {
                notifyNewMessage(msg);
              }
            }
          })();
        }
        void refreshConversationsAndPrefs();
        return;
      }

      if (t === 'messages' || t === 'conversations' || t === 'chat_prefs' || t === 'all') {
        void refreshConversationsAndPrefs().then((convs) => {
          const ids = convs.map((c) => c.id);
          if (ids.length > 0) {
            void syncIncomingUnreadMessages(ids, true);
          }
        });
        if (selectedConvRef.current) {
          void loadMessagesForConversation(selectedConvRef.current, false);
        }
      }

      if (t === 'profiles') {
        const rec = evt.record as unknown as Profile | undefined;
        if (rec?.id) {
          localDb.putProfiles([rec]).catch(() => {});
          setProfilesById((prev) => ({ ...prev, [rec.id]: rec }));
        } else {
          const uids = [myUid, ...conversationsRef.current.flatMap((c) => c.member_uids || [])];
          void ensureProfilesLoaded(uids, true);
        }
      }

      if (t === 'channels' || t === 'followed_channels' || t === 'channel_posts') {
        void refreshChannels();
        if (selectedChannelRef.current) {
          void loadPostsForChannel(selectedChannelRef.current);
        }
      }

      if (t === 'history_sync_batches' || t === 'all') {
        void pullHistorySyncBatches();
      }
    });

    const syncNowOnWake = () => {
      void refreshConversationsAndPrefs();
      if (selectedConvRef.current) {
        void loadMessagesForConversation(selectedConvRef.current, false);
        if (!document.hidden) {
          void markConversationReadAndDelivered(selectedConvRef.current);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        syncNowOnWake();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', syncNowOnWake);

    // Gently request browser notification permission on first user interaction if not yet asked
    const requestNotificationOnGesture = () => {
      if (notifPromptRequestedRef.current) return;
      notifPromptRequestedRef.current = true;
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', requestNotificationOnGesture, { once: true });

    const handleBeforeUnload = () => {
      // Best-effort offline timestamp
      api.updateMyProfile(myUid, { online: false, last_seen: new Date().toISOString() }).catch(() => {});
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      active = false;
      window.clearInterval(historyPollInterval);
      window.clearInterval(unreadPollInterval);
      if (historyBannerTimerRef.current !== null) {
        window.clearTimeout(historyBannerTimerRef.current);
        historyBannerTimerRef.current = null;
      }
      unsubStatus();
      unsubEvents();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', syncNowOnWake);
      window.removeEventListener('pointerdown', requestNotificationOnGesture);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      uchatRealtime.disconnect();
    };
  }, [
    decryptConversationList,
    decryptMessageList,
    ensureProfilesLoaded,
    loadMessagesForConversation,
    loadPostsForChannel,
    markConversationReadAndDelivered,
    myUid,
    notifyNewMessage,
    pullHistorySyncBatches,
    refreshChannels,
    refreshConversationsAndPrefs,
    syncIncomingUnreadMessages,
  ]);

  // Re-decrypt any loaded conversations/messages if phone-synced E2EE keys arrive later
  useEffect(() => {
    if (Object.keys(e2eeKeysByConv).length === 0) return;
    let active = true;

    const redecrypt = async () => {
      const currentConvs = conversationsRef.current;
      const encryptedConvs = currentConvs.filter((c) =>
        isEncryptedTextEnvelope(c.last_message_text)
      );
      if (encryptedConvs.length > 0) {
        const decrypted = await decryptConversationList(encryptedConvs, e2eeKeysByConv);
        if (!active) return;
        const changed = decrypted.filter(
          (c, i) => c.last_message_text !== encryptedConvs[i].last_message_text
        );
        if (changed.length > 0) {
          const byId = new Map(changed.map((c) => [c.id, c]));
          setConversations((prev) => prev.map((c) => byId.get(c.id) ?? c));
          localDb.putConversations(changed).catch(() => {});
        }
      }

      const convLookup = new Map(currentConvs.map((c) => [c.id, c]));
      setMessagesByConv((prev) => {
        const entriesWithCipher = Object.entries(prev).filter(([, list]) =>
          list.some(
            (m) =>
              isEncryptedTextEnvelope(m.text) || isEncryptedTextEnvelope(m.reply_to_text)
          )
        );
        if (entriesWithCipher.length === 0) return prev;

        void (async () => {
          const updates: Record<string, Message[]> = {};
          const changedMsgs: Message[] = [];
          for (const [convId, list] of entriesWithCipher) {
            const decryptedList = await decryptMessageList(list, convLookup, e2eeKeysByConv);
            if (!active) return;
            let convChanged = false;
            for (let i = 0; i < decryptedList.length; i++) {
              if (
                decryptedList[i].text !== list[i].text ||
                decryptedList[i].reply_to_text !== list[i].reply_to_text
              ) {
                convChanged = true;
                changedMsgs.push(decryptedList[i]);
              }
            }
            if (convChanged) updates[convId] = decryptedList;
          }
          if (!active || Object.keys(updates).length === 0) return;
          setMessagesByConv((latest) => ({ ...latest, ...updates }));
          if (changedMsgs.length > 0) {
            localDb.putMessages(changedMsgs).catch(() => {});
          }
        })();
        return prev;
      });
    };

    void redecrypt();
    return () => {
      active = false;
    };
  }, [decryptConversationList, decryptMessageList, e2eeKeysByConv]);

  // Periodic session validation via `uchat_validate_session()` (revocation from Android Linked Devices)
  useEffect(() => {
    let active = true;

    const checkSession = async () => {
      const valid = await api.validateSession();
      if (!valid && active) {
        api.clearSessionToken();
        uchatRealtime.disconnect();
        onSessionEnded('Your web session was revoked from UChat Android Linked Devices.');
      }
    };

    const interval = window.setInterval(checkSession, 25_000);
    const onFocus = () => checkSession();
    window.addEventListener('focus', onFocus);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [onSessionEnded]);

  // Load messages & mark as read immediately when selecting conversation
  useEffect(() => {
    if (selectedConversationId) {
      void markConversationReadAndDelivered(selectedConversationId);
      void loadMessagesForConversation(selectedConversationId, true);
    }
  }, [loadMessagesForConversation, markConversationReadAndDelivered, selectedConversationId]);

  // Load posts when selecting channel
  useEffect(() => {
    if (selectedChannelId) {
      loadPostsForChannel(selectedChannelId);
    }
  }, [loadPostsForChannel, selectedChannelId]);

  // WhatsApp-style unread counts per conversation (combining chat_prefs.unread_count & unread incoming messages)
  const unreadCountByConv = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const conv of conversations) {
      const prefUnread = Math.max(0, chatPrefsById[conv.id]?.unread_count ?? 0);

      const mergedIncoming = new Map<string, Message | IncomingMessageSummary>();
      for (const summary of Object.values(incomingByConv[conv.id] ?? {})) {
        mergedIncoming.set(summary.id, summary);
      }
      for (const m of messagesByConv[conv.id] ?? []) {
        if (m.sender_id !== myUid) {
          mergedIncoming.set(m.id, m);
        }
      }

      let unseenByReadBy = 0;
      for (const m of mergedIncoming.values()) {
        if (m.sender_id === myUid || m.deleted) continue;
        if (locallyReadMsgIds.has(m.id)) continue;
        const readBy = Array.isArray(m.read_by) ? m.read_by : [];
        if (!readBy.includes(myUid)) {
          unseenByReadBy += 1;
        }
      }

      counts[conv.id] = Math.max(prefUnread, unseenByReadBy);
    }
    return counts;
  }, [chatPrefsById, conversations, incomingByConv, locallyReadMsgIds, messagesByConv, myUid]);

  const totalUnread = useMemo(() => {
    let sum = 0;
    for (const conv of conversations) {
      const pref = chatPrefsById[conv.id];
      if (pref?.archived || pref?.hidden) continue;
      sum += unreadCountByConv[conv.id] ?? 0;
    }
    return sum;
  }, [chatPrefsById, conversations, unreadCountByConv]);

  const latestMessageByConv = useMemo(() => {
    const map: Record<string, Message | IncomingMessageSummary> = {};
    for (const conv of conversations) {
      let best: Message | IncomingMessageSummary | undefined;
      let bestTs = -Infinity;

      const list = messagesByConv[conv.id];
      if (list && list.length > 0) {
        const tail = list[list.length - 1];
        const ts = new Date(tail.created_at).getTime();
        best = tail;
        bestTs = Number.isFinite(ts) ? ts : 0;
      }

      const incomingMap = incomingByConv[conv.id];
      if (incomingMap) {
        for (const item of Object.values(incomingMap)) {
          const ts = new Date(item.created_at).getTime();
          if (Number.isFinite(ts) && ts >= bestTs) {
            best = item;
            bestTs = ts;
          }
        }
      }

      if (best) map[conv.id] = best;
    }
    return map;
  }, [conversations, incomingByConv, messagesByConv]);

  // Reflect total unread count in the browser tab title
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) UChat Web` : 'UChat Web';
    return () => {
      document.title = 'UChat Web';
    };
  }, [totalUnread]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId]
  );

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId]
  );

  /* ===========================
     MESSAGE & CONVERSATION ACTIONS
     =========================== */

  const handleTypingActivity = useCallback(() => {
    const convId = selectedConvRef.current;
    if (!convId) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current > 2400) {
      lastTypingSentRef.current = now;
      api
        .updateConversation(convId, {
          typing_uid: myUid,
          typing_at: new Date().toISOString(),
        })
        .then(() => {
          uchatRealtime.broadcastTableChanged('conversations', { conversation_id: convId });
        })
        .catch(() => {});
    }

    if (clearTypingTimerRef.current !== null) {
      window.clearTimeout(clearTypingTimerRef.current);
    }
    clearTypingTimerRef.current = window.setTimeout(() => {
      api
        .updateConversation(convId, { typing_uid: null, typing_at: null })
        .then(() => {
          uchatRealtime.broadcastTableChanged('conversations', { conversation_id: convId });
        })
        .catch(() => {});
    }, 4000);
  }, [myUid]);

  const sendMessageRecord = useCallback(
    async (
      conv: Conversation,
      payload: {
        id?: string;
        message_type: MessageType;
        text: string | null;
        media_url?: string | null;
        media_name?: string | null;
        media_duration_sec?: number | null;
        waveform?: number[] | null;
        replyTo?: Message | null;
        forwarded?: boolean;
        throwOnError?: boolean;
      }
    ) => {
      // Prevent sending messages into read-only official chats (Admin / Affiliate / Service Notification)
      if (conv.kind === 'direct') {
        const peerUid = getPeerUid(conv, myUid);
        if (peerUid && peerUid !== myUid) {
          const peerProfile = profilesRef.current[peerUid];
          const convName = getConversationDisplayName(conv, myUid, profilesRef.current);
          if (
            isOfficialRestrictedAccount(
              peerProfile,
              peerUid,
              convName,
              conv.member_usernames?.[peerUid]
            )
          ) {
            return;
          }
        }
      }

      const nowIso = new Date().toISOString();
      const msgId = payload.id ?? generateUuid();
      const senderName = myProfile?.display_name || sessionUser.display_name || sessionUser.username;
      const normalizedText =
        payload.message_type === 'text' ? payload.text ?? '' : payload.text ?? '';

      const optimistic: Message = {
        id: msgId,
        conversation_id: conv.id,
        sender_id: myUid,
        sender_name: senderName,
        member_uids: conv.member_uids,
        message_type: payload.message_type,
        text: normalizedText,
        media_url: payload.media_url ?? null,
        media_name: payload.media_name ?? null,
        media_duration_sec: payload.media_duration_sec ?? null,
        waveform: payload.waveform ?? null,
        reply_to_id: payload.replyTo?.id ?? null,
        reply_to_text: payload.replyTo
          ? isPrivateViewMessage(payload.replyTo)
            ? isPrivateViewOpened(payload.replyTo, myUid)
              ? 'Opened'
              : PRIVATE_VIEW_UNOPENED_TEXT
            : isStickerMessage(payload.replyTo)
            ? 'Sticker'
            : isGifMessage(payload.replyTo)
            ? 'GIF'
            : stripRichFormatting(payload.replyTo.text).trim() ||
              payload.replyTo.media_name ||
              payload.replyTo.message_type
          : null,
        reply_to_sender: payload.replyTo?.sender_name ?? null,
        forwarded: Boolean(payload.forwarded),
        edited: false,
        deleted: false,
        delivered_to: [myUid],
        read_by: [myUid],
        starred_by: [],
        reactions: {},
        created_at: nowIso,
        updated_at: nowIso,
        _pending: true,
      };

      setMessagesByConv((prev) => ({
        ...prev,
        [conv.id]: [...(prev[conv.id] ?? []), optimistic],
      }));

      try {
        const { _pending, _failed, ...dbRow } = optimistic;
        void _pending;
        void _failed;

        const saved = await api.insertMessage(dbRow);
        await localDb.putMessages([saved]);

        setMessagesByConv((prev) => ({
          ...prev,
          [conv.id]: (prev[conv.id] ?? []).map((m) => (m.id === msgId ? saved : m)),
        }));

        const strippedCaption = stripRichFormatting(payload.text).trim();
        const previewText =
          strippedCaption ||
          (payload.message_type === 'image'
            ? '📷 Photo'
            : payload.message_type === 'document' || payload.message_type === 'file'
            ? `📄 ${payload.media_name || 'Document'}`
            : payload.message_type === 'video'
            ? 'Video'
            : payload.message_type === 'voice' || payload.message_type === 'audio'
            ? 'Voice message'
            : payload.media_name || 'Attachment');

        await api.updateConversation(conv.id, {
          last_message_text: previewText,
          last_message_type: payload.message_type,
          last_message_sender_id: myUid,
          last_message_at: saved.created_at,
          updated_at: saved.created_at,
          typing_uid: null,
          typing_at: null,
        });

        uchatRealtime.broadcastTableChanged('messages', { conversation_id: conv.id, message_id: saved.id });
        uchatRealtime.broadcastTableChanged('conversations', { conversation_id: conv.id });
        refreshConversationsAndPrefs();
      } catch (err) {
        setMessagesByConv((prev) => ({
          ...prev,
          [conv.id]: (prev[conv.id] ?? []).map((m) =>
            m.id === msgId ? { ...m, _pending: false, _failed: true } : m
          ),
        }));
        if (payload.throwOnError) {
          throw err;
        }
      }
    },
    [myProfile?.display_name, myUid, refreshConversationsAndPrefs, sessionUser.display_name, sessionUser.username]
  );

  const handleSendText = async (text: string, replyTo: Message | null) => {
    if (!selectedConversation) return;
    await sendMessageRecord(selectedConversation, {
      message_type: 'text',
      text,
      replyTo,
    });
  };

  const handleSendMedia = async (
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
  ) => {
    if (!selectedConversation) return;

    if (
      (file.type && file.type.toLowerCase().startsWith('video/')) ||
      (meta.fileName && /\.(mp4|mov|avi|mkv|webm|m4v|3gp|wmv|flv|mpeg|mpg|ogv)$/i.test(meta.fileName))
    ) {
      throw new Error('Sending videos is not supported on UChat Web.');
    }

    const folderMap = {
      image: 'images',
      voice: 'audio',
      document: 'documents',
    } as const;

    const shouldEncrypt = isDirectTwoPartyChat(
      selectedConversation.kind,
      selectedConversation.member_uids
    );

    let uploadBlob: Blob = file;
    let uploadOptions: {
      onProgress?: (percent: number) => void;
      ext?: string;
      contentType?: string;
    } = {
      onProgress: meta.onProgress,
      contentType: file.type || inferMimeType(meta.fileName, undefined, 'application/octet-stream'),
    };

    if (shouldEncrypt) {
      const plainBytes = new Uint8Array(await file.arrayBuffer());
      const encryptedBytes = await encryptBytesV2(
        plainBytes,
        selectedConversation.id,
        selectedConversation.member_uids
      );
      if (encryptedBytes) {
        const encryptedCopy = new Uint8Array(encryptedBytes.byteLength);
        encryptedCopy.set(encryptedBytes);
        uploadBlob = new Blob([encryptedCopy], { type: 'application/octet-stream' });
        uploadOptions = {
          onProgress: meta.onProgress,
          ext: 'enc',
          contentType: 'application/octet-stream',
        };
      }
    }

    const { publicUrl } = await api.uploadMedia(
      myUid,
      folderMap[messageType],
      uploadBlob,
      meta.fileName,
      uploadOptions
    );

    const msgId = generateUuid();
    const realMime =
      file.type ||
      inferMimeType(
        meta.fileName,
        undefined,
        messageType === 'image'
          ? 'image/jpeg'
          : messageType === 'voice'
          ? 'audio/mp4'
          : 'application/octet-stream'
      );
    primeDecryptedMediaCache(msgId, publicUrl, file, realMime);

    await sendMessageRecord(selectedConversation, {
      id: msgId,
      message_type: messageType,
      text: meta.caption ?? '',
      media_url: publicUrl,
      media_name: meta.fileName ?? null,
      media_duration_sec: meta.durationSec ?? null,
      waveform: meta.waveform ?? null,
      replyTo,
      throwOnError: true,
    });
  };

  const handleEditMessage = async (msg: Message, newText: string) => {
    const updated: Message = { ...msg, text: newText, edited: true, updated_at: new Date().toISOString() };
    setMessagesByConv((prev) => ({
      ...prev,
      [msg.conversation_id]: (prev[msg.conversation_id] ?? []).map((m) =>
        m.id === msg.id ? updated : m
      ),
    }));
    await localDb.putMessages([updated]);
    await api.updateMessage(msg.id, { text: newText, edited: true });
    uchatRealtime.broadcastTableChanged('messages', { conversation_id: msg.conversation_id });
  };

  const handleDeleteMessage = async (msg: Message) => {
    const oldMediaUrl = msg.media_url;
    evictDecryptedMediaCache(msg.id, oldMediaUrl);
    const updated: Message = {
      ...msg,
      deleted: true,
      text: null,
      media_url: null,
      media_name: null,
      reactions: null,
      updated_at: new Date().toISOString(),
    };
    const convMsgs = messagesByConvRef.current[msg.conversation_id] ?? [];
    const isLatest = convMsgs.length > 0 && convMsgs[convMsgs.length - 1]?.id === msg.id;

    setMessagesByConv((prev) => ({
      ...prev,
      [msg.conversation_id]: (prev[msg.conversation_id] ?? []).map((m) =>
        m.id === msg.id ? updated : m
      ),
    }));
    await localDb.putMessages([updated]);
    await api.updateMessage(msg.id, {
      deleted: true,
      text: null,
      media_url: null,
      media_name: null,
    });
    if (oldMediaUrl) {
      await api.deleteMediaUrl(oldMediaUrl).catch(() => {});
    }
    if (isLatest) {
      await api
        .updateConversation(msg.conversation_id, {
          last_message_text: 'This message was deleted',
          last_message_type: 'text',
        })
        .catch(() => {});
      uchatRealtime.broadcastTableChanged('conversations', {
        conversation_id: msg.conversation_id,
      });
    }
    uchatRealtime.broadcastTableChanged('messages', { conversation_id: msg.conversation_id });
  };

  const handleReactMessage = async (msg: Message, emoji: string) => {
    const nextReactions = toggleReactionMap(msg.reactions, emoji, myUid);
    const updated: Message = { ...msg, reactions: nextReactions };
    setMessagesByConv((prev) => ({
      ...prev,
      [msg.conversation_id]: (prev[msg.conversation_id] ?? []).map((m) =>
        m.id === msg.id ? updated : m
      ),
    }));
    await localDb.putMessages([updated]);
    await api.updateMessage(msg.id, { reactions: nextReactions });
    uchatRealtime.broadcastTableChanged('messages', { conversation_id: msg.conversation_id });
  };

  const handleStarMessage = async (msg: Message) => {
    const current = msg.starred_by || [];
    const nextStarred = current.includes(myUid)
      ? current.filter((id) => id !== myUid)
      : [...current, myUid];
    const updated: Message = { ...msg, starred_by: nextStarred };
    setMessagesByConv((prev) => ({
      ...prev,
      [msg.conversation_id]: (prev[msg.conversation_id] ?? []).map((m) =>
        m.id === msg.id ? updated : m
      ),
    }));
    await localDb.putMessages([updated]);
    await api.updateMessage(msg.id, { starred_by: nextStarred });
    uchatRealtime.broadcastTableChanged('messages', { conversation_id: msg.conversation_id });
  };

  const handleToggleConversationPref = useCallback(
    async (convId: string, field: 'pinned' | 'muted' | 'archived') => {
      const prev = prefsRef.current[convId];
      const next: ChatPref = {
        owner_id: myUid,
        conversation_id: convId,
        pinned: prev?.pinned ?? false,
        archived: prev?.archived ?? false,
        muted: prev?.muted ?? false,
        hidden: prev?.hidden ?? false,
        unread_count: prev?.unread_count ?? 0,
        [field]: !(prev?.[field] ?? false),
      };
      setChatPrefsById((map) => ({ ...map, [convId]: next }));
      await localDb.putChatPrefs([next]);
      await api.upsertChatPref(next).catch(() => {});
      uchatRealtime.broadcastTableChanged('chat_prefs', { conversation_id: convId });
    },
    [myUid]
  );

  const handleTogglePref = async (field: 'pinned' | 'muted' | 'archived') => {
    if (!selectedConversation) return;
    await handleToggleConversationPref(selectedConversation.id, field);
  };

  const handleDeleteConversation = useCallback(
    async (convId: string) => {
      const prev = prefsRef.current[convId];
      const nowIso = new Date().toISOString();
      const nextPref: ChatPref = {
        owner_id: myUid,
        conversation_id: convId,
        pinned: false,
        archived: false,
        muted: prev?.muted ?? false,
        hidden: true,
        unread_count: 0,
        cleared_at: nowIso,
      };

      if (selectedConvRef.current === convId) {
        setSelectedConversationId(null);
      }

      setChatPrefsById((map) => ({ ...map, [convId]: nextPref }));
      setMessagesByConv((prevMsgs) => {
        if (!(convId in prevMsgs)) return prevMsgs;
        for (const m of prevMsgs[convId] ?? []) {
          evictDecryptedMediaCache(m.id, m.media_url);
        }
        const copy = { ...prevMsgs };
        delete copy[convId];
        return copy;
      });
      setIncomingByConv((prevInc) => {
        if (!(convId in prevInc)) return prevInc;
        const copy = { ...prevInc };
        delete copy[convId];
        return copy;
      });

      await Promise.all([
        localDb.deleteMessagesForConversation(convId),
        localDb.putChatPrefs([nextPref]),
      ]);

      try {
        await api.upsertChatPref({
          owner_id: myUid,
          conversation_id: convId,
          pinned: false,
          archived: false,
          muted: prev?.muted ?? false,
          hidden: true,
          unread_count: 0,
        });
        uchatRealtime.broadcastTableChanged('chat_prefs', { conversation_id: convId });
      } catch {
        // Local hide already applied cleanly
      }
    },
    [myUid]
  );

  const handleStartDirectChat = async (peer: Profile) => {
    // Reuse existing direct conversation if one already exists
    const existing = conversations.find(
      (c) =>
        c.kind === 'direct' &&
        c.member_uids.length === 2 &&
        c.member_uids.includes(myUid) &&
        c.member_uids.includes(peer.id)
    );
    if (existing) {
      const existingPref = prefsRef.current[existing.id];
      if (existingPref?.hidden) {
        const unhidden: ChatPref = {
          ...existingPref,
          hidden: false,
        };
        setChatPrefsById((prev) => ({ ...prev, [existing.id]: unhidden }));
        localDb.putChatPrefs([unhidden]).catch(() => {});
        api.upsertChatPref(unhidden).catch(() => {});
      }
      setActiveTab('chats');
      setSelectedConversationId(existing.id);
      return;
    }

    const myName = myProfile?.display_name || sessionUser.display_name || sessionUser.username;
    const myUsername = myProfile?.username || sessionUser.username;

    const created = await api.createConversation({
      kind: 'direct',
      member_uids: [myUid, peer.id],
      admin_uids: [myUid, peer.id],
      member_names: {
        [myUid]: myName,
        [peer.id]: peer.display_name || peer.username || 'UChat User',
      },
      member_usernames: {
        [myUid]: myUsername,
        [peer.id]: peer.username || '',
      },
      created_by: myUid,
    });

    await localDb.putProfiles([peer]);
    await localDb.putConversations([created]);
    setProfilesById((prev) => ({ ...prev, [peer.id]: peer }));
    setConversations((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
    setActiveTab('chats');
    setSelectedConversationId(created.id);
    uchatRealtime.broadcastTableChanged('conversations', { conversation_id: created.id });
  };

  const handleCreateGroup = async (title: string, members: Profile[]) => {
    const myName = myProfile?.display_name || sessionUser.display_name || sessionUser.username;
    const myUsername = myProfile?.username || sessionUser.username;
    const memberUids = Array.from(new Set([myUid, ...members.map((m) => m.id)]));
    const memberNames: Record<string, string> = { [myUid]: myName };
    const memberUsernames: Record<string, string> = { [myUid]: myUsername };
    for (const m of members) {
      memberNames[m.id] = m.display_name || m.username || 'UChat User';
      memberUsernames[m.id] = m.username || '';
    }

    const created = await api.createConversation({
      kind: 'group',
      title,
      member_uids: memberUids,
      admin_uids: [myUid],
      member_names: memberNames,
      member_usernames: memberUsernames,
      created_by: myUid,
    });

    await localDb.putProfiles(members);
    await localDb.putConversations([created]);
    setProfilesById((prev) => {
      const next = { ...prev };
      for (const m of members) next[m.id] = m;
      return next;
    });
    setConversations((prev) => [created, ...prev]);
    setActiveTab('chats');
    setSelectedConversationId(created.id);
    uchatRealtime.broadcastTableChanged('conversations', { conversation_id: created.id });
  };

  const handleToggleFollowChannel = async (channel: Channel) => {
    const isFollowed = followedChannelIds.has(channel.id);
    setFollowedChannelIds((prev) => {
      const next = new Set(prev);
      if (isFollowed) next.delete(channel.id);
      else next.add(channel.id);
      return next;
    });

    if (isFollowed) {
      await api.unfollowChannel(myUid, channel.id);
    } else {
      await api.followChannel(myUid, channel.id);
    }
    uchatRealtime.broadcastTableChanged('followed_channels', { channel_id: channel.id });
  };

  const handleCreateChannel = async (name: string, description: string) => {
    const created = await api.createChannel({
      owner_id: myUid,
      name,
      description: description || null,
    });
    await api.followChannel(myUid, created.id).catch(() => {});
    await localDb.putChannels([created]);
    setChannels((prev) => [created, ...prev]);
    setFollowedChannelIds((prev) => new Set(prev).add(created.id));
    setSelectedChannelId(created.id);
    uchatRealtime.broadcastTableChanged('channels', { channel_id: created.id });
  };

  const handlePublishChannelPost = async (
    channelId: string,
    text: string,
    imageFile?: File | null
  ) => {
    let mediaUrl: string | null = null;
    if (imageFile) {
      const uploaded = await api.uploadMedia(myUid, 'channel_posts', imageFile, imageFile.name);
      mediaUrl = uploaded.publicUrl;
    }
    const post = await api.insertChannelPost({
      channel_id: channelId,
      author_id: myUid,
      text: text || null,
      media_url: mediaUrl,
      media_type: mediaUrl ? 'image' : null,
    });
    await localDb.putChannelPosts([post]);
    setChannelPostsById((prev) => ({
      ...prev,
      [channelId]: [...(prev[channelId] ?? []), post],
    }));
    uchatRealtime.broadcastTableChanged('channel_posts', { channel_id: channelId });
  };

  const handleUpdateProfile = async (
    patch: Partial<Pick<Profile, 'display_name' | 'about' | 'avatar_url' | 'read_receipts' | 'discoverable'>>
  ) => {
    const updated = await api.updateMyProfile(myUid, patch);
    if (updated) {
      await localDb.putProfiles([updated]);
      setProfilesById((prev) => ({ ...prev, [myUid]: updated }));
      uchatRealtime.broadcastTableChanged('profiles', { user_id: myUid });
    }
  };

  const handleSignOut = async () => {
    await api
      .updateMyProfile(myUid, { online: false, last_seen: new Date().toISOString() })
      .catch(() => {});
    uchatRealtime.disconnect();
    await api.signOutSession();
    onSessionEnded();
  };

  const hasOpenRightPane =
    (activeTab === 'chats' && Boolean(selectedConversation)) ||
    (activeTab === 'channels' && Boolean(selectedChannel));

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-[#F4F7F5] dark:bg-[#08100C]">
      {historySyncBanner.active && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-[#CBE7D5] bg-[#E8F6EE] px-4 py-1.5 text-xs font-medium text-[#0E5931] dark:border-[#1A3324] dark:bg-[#0B2416] dark:text-[#CBEAD6]"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#118746] dark:text-[#25D366]" />
          <span>Syncing older chats from your phone...</span>
          {typeof historySyncBanner.totalBatches === 'number' &&
            historySyncBanner.totalBatches > 1 &&
            typeof historySyncBanner.batchIndex === 'number' && (
              <span className="font-mono text-[11px] text-[#177843] tabular-nums dark:text-[#7EC89B]">
                ·{' '}
                {Math.min(
                  historySyncBanner.totalBatches,
                  historySyncBanner.batchIndex === 0 ? 1 : historySyncBanner.batchIndex
                )}
                /{historySyncBanner.totalBatches}
              </span>
            )}
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {/* Left Sidebar (hidden on mobile when a conversation or channel is open) */}
      <div className={`${hasOpenRightPane ? 'hidden md:flex' : 'flex'} h-full w-full min-w-0 shrink-0 overflow-hidden md:w-auto`}>
        <Sidebar
          sessionUser={sessionUser}
          myProfile={myProfile}
          activeTab={activeTab}
          onChangeTab={(tab) => setActiveTab(tab)}
          conversations={conversations}
          chatPrefsById={chatPrefsById}
          unreadCountByConv={unreadCountByConv}
          latestMessageByConv={latestMessageByConv}
          totalUnread={totalUnread}
          profilesById={profilesById}
          selectedConversationId={selectedConversationId}
          onSelectConversation={(id) => {
            setSelectedConversationId(id);
            setActiveTab('chats');
          }}
          onToggleConversationPref={handleToggleConversationPref}
          onDeleteConversation={handleDeleteConversation}
          onMarkConversationRead={(id) => {
            void markConversationReadAndDelivered(id);
          }}
          channels={channels}
          followedChannelIds={followedChannelIds}
          selectedChannelId={selectedChannelId}
          onSelectChannel={(id) => {
            setSelectedChannelId(id);
            setActiveTab('channels');
          }}
          onToggleFollowChannel={handleToggleFollowChannel}
          onOpenNewChat={() => setShowNewChat(true)}
          onOpenCreateChannel={() => setShowCreateChannel(true)}
          onOpenSettings={() => setShowSettings(true)}
          onSignOut={handleSignOut}
          realtimeConnected={realtimeConnected}
          theme={theme}
          onToggleTheme={onToggleTheme}
        />
      </div>

      {/* Right Active Pane */}
      <main
        className={`${
          hasOpenRightPane ? 'flex' : 'hidden md:flex'
        } h-full min-w-0 flex-1 flex-col overflow-hidden`}
      >
        {activeTab === 'channels' && selectedChannel ? (
          <ChannelPane
            channel={selectedChannel}
            posts={channelPostsById[selectedChannel.id] ?? []}
            loading={loadingChannelPosts}
            isFollowed={
              followedChannelIds.has(selectedChannel.id) ||
              selectedChannel.owner_id === myUid
            }
            isOwner={selectedChannel.owner_id === myUid}
            onToggleFollow={handleToggleFollowChannel}
            onPublishPost={handlePublishChannelPost}
            onBackMobile={() => setSelectedChannelId(null)}
          />
        ) : selectedConversation ? (
          <ChatPane
            conversation={selectedConversation}
            messages={messagesByConv[selectedConversation.id] ?? []}
            loadingMessages={loadingMessagesFor === selectedConversation.id}
            myUserId={myUid}
            profilesById={profilesById}
            chatPref={chatPrefsById[selectedConversation.id]}
            syncedE2eeKey={e2eeKeysByConv[selectedConversation.id] ?? null}
            onBackMobile={() => setSelectedConversationId(null)}
            onSendText={handleSendText}
            onSendMedia={handleSendMedia}
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
            onReactMessage={handleReactMessage}
            onStarMessage={handleStarMessage}
            onForwardMessage={(m) => setForwardingMsg(m)}
            onTypingActivity={handleTypingActivity}
            onTogglePref={handleTogglePref}
            onDeleteConversation={() => handleDeleteConversation(selectedConversation.id)}
          />
        ) : (
          /* Desktop Idle Workspace State */
          <div className="uchat-canvas-bg flex h-full flex-1 flex-col items-center justify-center p-8 text-center">
            <UChatLogo className="h-20 w-20 shadow-lg shadow-black/15 dark:shadow-xl dark:shadow-black/40" />
            <h2 className="mt-5 text-2xl font-bold tracking-tight text-[#0D2016] dark:text-white">UChat Web</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#4E6B5A] dark:text-[#8AA796]">
              Select a conversation from the sidebar or start a new chat by searching any
              @username. Messages, media, and channels stay synced with your UChat Android app.
            </p>
            <button
              type="button"
              onClick={() => setShowNewChat(true)}
              className="mt-6 rounded-xl bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-[#061A0E] transition-colors hover:bg-[#20BD5A]"
            >
              Start a new chat
            </button>
            <div className="mt-12 flex items-center gap-2 text-xs text-[#597565] dark:text-[#617E6D]">
              <Lock className="h-3.5 w-3.5" />
              <span>Local-first IndexedDB cache · Encrypted persistent session</span>
            </div>
          </div>
        )}
      </main>
      </div>

      {/* Modals */}
      {showNewChat && (
        <NewChatModal
          myUserId={myUid}
          onClose={() => setShowNewChat(false)}
          onStartDirect={handleStartDirectChat}
          onCreateGroup={handleCreateGroup}
        />
      )}

      {showCreateChannel && (
        <CreateChannelModal
          onClose={() => setShowCreateChannel(false)}
          onCreate={handleCreateChannel}
        />
      )}

      {forwardingMsg && (
        <ForwardModal
          message={forwardingMsg}
          conversations={conversations}
          myUserId={myUid}
          profilesById={profilesById}
          onClose={() => setForwardingMsg(null)}
          onForwardTo={async (targetConv, msg) => {
            if (isPrivateViewMessage(msg)) return;
            await sendMessageRecord(targetConv, {
              message_type: msg.message_type,
              text: msg.text,
              media_url: msg.media_url,
              media_name: msg.media_name,
              media_duration_sec: msg.media_duration_sec,
              waveform: msg.waveform,
              forwarded: true,
            });
            setSelectedConversationId(targetConv.id);
            setActiveTab('chats');
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          sessionUser={sessionUser}
          profile={myProfile}
          theme={theme}
          onSetTheme={onSetTheme}
          onClose={() => setShowSettings(false)}
          onUpdateProfile={handleUpdateProfile}
          onSignOut={handleSignOut}
        />
      )}
    </div>
  );
};
