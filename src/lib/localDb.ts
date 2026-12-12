import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  CallRecord,
  Channel,
  ChannelPost,
  ChatPref,
  Conversation,
  Message,
  Profile,
} from '../types/uchat';

interface UChatDB extends DBSchema {
  conversations: {
    key: string;
    value: Conversation;
    indexes: { 'by-last-at': string };
  };
  messages: {
    key: string;
    value: Message;
    indexes: { 'by-conversation': string };
  };
  profiles: {
    key: string;
    value: Profile;
  };
  chat_prefs: {
    key: [string, string];
    value: ChatPref;
    indexes: { 'by-owner': string };
  };
  channels: {
    key: string;
    value: Channel;
  };
  channel_posts: {
    key: string;
    value: ChannelPost;
    indexes: { 'by-channel': string };
  };
  calls: {
    key: string;
    value: CallRecord;
  };
  e2ee_keys: {
    key: string;
    value: {
      conversation_id: string;
      key_b64: string;
    };
  };
}

const DB_NAME = 'uchat-web-local-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<UChatDB>> | null = null;

function getDb(): Promise<IDBPDatabase<UChatDB>> {
  if (!dbPromise) {
    dbPromise = openDB<UChatDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('conversations')) {
          const store = db.createObjectStore('conversations', { keyPath: 'id' });
          store.createIndex('by-last-at', 'last_message_at');
        }
        if (!db.objectStoreNames.contains('messages')) {
          const store = db.createObjectStore('messages', { keyPath: 'id' });
          store.createIndex('by-conversation', 'conversation_id');
        }
        if (!db.objectStoreNames.contains('profiles')) {
          db.createObjectStore('profiles', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('chat_prefs')) {
          const store = db.createObjectStore('chat_prefs', {
            keyPath: ['owner_id', 'conversation_id'],
          });
          store.createIndex('by-owner', 'owner_id');
        }
        if (!db.objectStoreNames.contains('channels')) {
          db.createObjectStore('channels', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('channel_posts')) {
          const store = db.createObjectStore('channel_posts', { keyPath: 'id' });
          store.createIndex('by-channel', 'channel_id');
        }
        if (!db.objectStoreNames.contains('calls')) {
          db.createObjectStore('calls', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('e2ee_keys')) {
          db.createObjectStore('e2ee_keys', { keyPath: 'conversation_id' });
        }
      },
    });
  }
  return dbPromise;
}

export const localDb = {
  async getConversationsForUser(userId: string): Promise<Conversation[]> {
    try {
      const db = await getDb();
      const all = await db.getAll('conversations');
      return all
        .filter((c) => Array.isArray(c.member_uids) && c.member_uids.includes(userId))
        .sort((a, b) => {
          const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
          const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
          return tb - ta;
        });
    } catch {
      return [];
    }
  },

  async putConversations(conversations: Conversation[]): Promise<void> {
    if (!conversations.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('conversations', 'readwrite');
      for (const conv of conversations) {
        tx.store.put(conv);
      }
      await tx.done;
    } catch {
      // Ignore IndexedDB quota/private-mode errors gracefully
    }
  },

  async getMessages(conversationId: string): Promise<Message[]> {
    try {
      const db = await getDb();
      const list = await db.getAllFromIndex('messages', 'by-conversation', conversationId);
      return list.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
    } catch {
      return [];
    }
  },

  async getAllMessages(): Promise<Message[]> {
    try {
      const db = await getDb();
      return await db.getAll('messages');
    } catch {
      return [];
    }
  },

  async putMessages(messages: Message[]): Promise<void> {
    if (!messages.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('messages', 'readwrite');
      for (const msg of messages) {
        // Strip transient UI flags before caching
        const { _pending, _failed, ...clean } = msg;
        void _pending;
        void _failed;
        tx.store.put(clean);
      }
      await tx.done;
    } catch {
      // Ignore quota errors
    }
  },

  async getProfiles(): Promise<Record<string, Profile>> {
    try {
      const db = await getDb();
      const all = await db.getAll('profiles');
      const map: Record<string, Profile> = {};
      for (const p of all) map[p.id] = p;
      return map;
    } catch {
      return {};
    }
  },

  async putProfiles(profiles: Profile[]): Promise<void> {
    if (!profiles.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('profiles', 'readwrite');
      for (const p of profiles) tx.store.put(p);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async getChatPrefs(ownerId: string): Promise<Record<string, ChatPref>> {
    try {
      const db = await getDb();
      const all = await db.getAllFromIndex('chat_prefs', 'by-owner', ownerId);
      const map: Record<string, ChatPref> = {};
      for (const pref of all) map[pref.conversation_id] = pref;
      return map;
    } catch {
      return {};
    }
  },

  async putChatPrefs(prefs: ChatPref[]): Promise<void> {
    if (!prefs.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('chat_prefs', 'readwrite');
      for (const pref of prefs) tx.store.put(pref);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async getChannels(): Promise<Channel[]> {
    try {
      const db = await getDb();
      return await db.getAll('channels');
    } catch {
      return [];
    }
  },

  async putChannels(channels: Channel[]): Promise<void> {
    if (!channels.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('channels', 'readwrite');
      for (const ch of channels) tx.store.put(ch);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async getChannelPosts(channelId: string): Promise<ChannelPost[]> {
    try {
      const db = await getDb();
      const posts = await db.getAllFromIndex('channel_posts', 'by-channel', channelId);
      return posts.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
    } catch {
      return [];
    }
  },

  async putChannelPosts(posts: ChannelPost[]): Promise<void> {
    if (!posts.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('channel_posts', 'readwrite');
      for (const post of posts) tx.store.put(post);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async getCallsForUser(userId: string): Promise<CallRecord[]> {
    try {
      const db = await getDb();
      const all = await db.getAll('calls');
      return all
        .filter(
          (c) =>
            c.caller_id === userId ||
            c.callee_id === userId ||
            (Array.isArray(c.participant_uids) && c.participant_uids.includes(userId))
        )
        .sort((a, b) => {
          const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
          const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
          return tb - ta;
        });
    } catch {
      return [];
    }
  },

  async putCalls(calls: CallRecord[]): Promise<void> {
    if (!calls.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('calls', 'readwrite');
      for (const call of calls) tx.store.put(call);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async getE2eeKeys(): Promise<Record<string, string>> {
    try {
      const db = await getDb();
      const all = await db.getAll('e2ee_keys');
      const map: Record<string, string> = {};
      for (const entry of all) {
        if (entry?.conversation_id && entry?.key_b64) {
          map[entry.conversation_id] = entry.key_b64;
        }
      }
      return map;
    } catch {
      return {};
    }
  },

  async putE2eeKeys(keys: Record<string, string>): Promise<void> {
    const entries = Object.entries(keys).filter(
      ([convId, keyB64]) =>
        typeof convId === 'string' &&
        convId.trim().length > 0 &&
        typeof keyB64 === 'string' &&
        keyB64.trim().length > 0
    );
    if (!entries.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('e2ee_keys', 'readwrite');
      for (const [conversation_id, key_b64] of entries) {
        tx.store.put({ conversation_id, key_b64: key_b64.trim() });
      }
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async deleteMessages(messageIds: string[]): Promise<void> {
    if (!messageIds.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('messages', 'readwrite');
      for (const id of messageIds) {
        if (id) tx.store.delete(id);
      }
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async deleteMessagesForConversation(conversationId: string): Promise<void> {
    if (!conversationId) return;
    try {
      const db = await getDb();
      const keys = await db.getAllKeysFromIndex('messages', 'by-conversation', conversationId);
      if (!keys.length) return;
      const tx = db.transaction('messages', 'readwrite');
      for (const key of keys) {
        tx.store.delete(key);
      }
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async deleteConversation(conversationId: string): Promise<void> {
    if (!conversationId) return;
    try {
      const db = await getDb();
      await db.delete('conversations', conversationId);
      await this.deleteMessagesForConversation(conversationId);
    } catch {
      // Ignore
    }
  },

  async pruneConversationsNotIn(userId: string, validIds: Set<string>): Promise<string[]> {
    const removed: string[] = [];
    try {
      const db = await getDb();
      const all = await db.getAll('conversations');
      const staleIds = all
        .filter(
          (c) =>
            Array.isArray(c.member_uids) &&
            c.member_uids.includes(userId) &&
            !validIds.has(c.id)
        )
        .map((c) => c.id);

      if (!staleIds.length) return [];

      const tx = db.transaction('conversations', 'readwrite');
      for (const id of staleIds) {
        tx.store.delete(id);
        removed.push(id);
      }
      await tx.done;

      for (const id of staleIds) {
        await this.deleteMessagesForConversation(id);
      }
    } catch {
      // Ignore
    }
    return removed;
  },

  async pruneChatPrefsNotIn(ownerId: string, validConvIds: Set<string>): Promise<void> {
    try {
      const db = await getDb();
      const all = await db.getAllFromIndex('chat_prefs', 'by-owner', ownerId);
      const stale = all.filter((p) => !validConvIds.has(p.conversation_id));
      if (!stale.length) return;
      const tx = db.transaction('chat_prefs', 'readwrite');
      for (const p of stale) {
        tx.store.delete([p.owner_id, p.conversation_id]);
      }
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async deleteChannel(channelId: string): Promise<void> {
    if (!channelId) return;
    try {
      const db = await getDb();
      await db.delete('channels', channelId);
      const postKeys = await db.getAllKeysFromIndex('channel_posts', 'by-channel', channelId);
      if (postKeys.length) {
        const tx = db.transaction('channel_posts', 'readwrite');
        for (const key of postKeys) tx.store.delete(key);
        await tx.done;
      }
    } catch {
      // Ignore
    }
  },

  async pruneChannelsNotIn(validIds: Set<string>): Promise<void> {
    try {
      const db = await getDb();
      const all = await db.getAll('channels');
      const stale = all.filter((c) => !validIds.has(c.id));
      if (!stale.length) return;
      const tx = db.transaction('channels', 'readwrite');
      for (const c of stale) tx.store.delete(c.id);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async deleteChannelPosts(postIds: string[]): Promise<void> {
    if (!postIds.length) return;
    try {
      const db = await getDb();
      const tx = db.transaction('channel_posts', 'readwrite');
      for (const id of postIds) {
        if (id) tx.store.delete(id);
      }
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async pruneChannelPostsNotIn(channelId: string, validIds: Set<string>): Promise<void> {
    try {
      const db = await getDb();
      const all = await db.getAllFromIndex('channel_posts', 'by-channel', channelId);
      const stale = all.filter((p) => !validIds.has(p.id));
      if (!stale.length) return;
      const tx = db.transaction('channel_posts', 'readwrite');
      for (const p of stale) tx.store.delete(p.id);
      await tx.done;
    } catch {
      // Ignore
    }
  },

  async pruneCallsNotIn(userId: string, validIds: Set<string>): Promise<void> {
    try {
      const db = await getDb();
      const all = await db.getAll('calls');
      const stale = all.filter(
        (c) =>
          (c.caller_id === userId ||
            c.callee_id === userId ||
            (Array.isArray(c.participant_uids) && c.participant_uids.includes(userId))) &&
          !validIds.has(c.id)
      );
      if (!stale.length) return;
      const tx = db.transaction('calls', 'readwrite');
      for (const c of stale) tx.store.delete(c.id);
      await tx.done;
    } catch {
      // Ignore
    }
  },
};
