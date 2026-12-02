import type {
  CallIceCandidate,
  CallRecord,
  CallStatus,
  CallType,
  Channel,
  ChannelPost,
  ChatPref,
  Conversation,
  FollowedChannel,
  HistorySyncBatch,
  IncomingMessageSummary,
  Message,
  Profile,
  QrClaimResult,
  QrSession,
} from '../types/uchat';
import { generateUuid, sanitizeFileExtension } from './utils';

const RAW_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
const RAW_SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';

export const SUPABASE_URL = RAW_SUPABASE_URL.trim().replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = RAW_SUPABASE_ANON_KEY.trim();

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_URL.includes('your-project-ref') &&
      !SUPABASE_ANON_KEY.includes('your-supabase-anon-key')
  );
}

/**
 * In-memory session token store ONLY.
 * Never persisted to localStorage, sessionStorage, cookies, or IndexedDB.
 */
let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function clearSessionToken(): void {
  inMemorySessionToken = null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function buildHeaders(extra?: Record<string, string>, includeAuthToken = true): HeadersInit {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (includeAuthToken && inMemorySessionToken) {
    headers['x-uchat-token'] = inMemorySessionToken;
  }
  return headers;
}

function unwrapSingleRow<T>(data: T | T[]): T {
  if (Array.isArray(data)) {
    return data[0];
  }
  return data;
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) {
    return undefined as unknown as T;
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }

  if (!res.ok) {
    const errObj = json as { message?: string; error?: string; hint?: string; code?: string } | null;
    const msg =
      errObj?.message ||
      errObj?.error ||
      (typeof json === 'string' && json) ||
      `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, errObj?.code);
  }

  return json as T;
}

export async function rpc<T>(
  fnName: string,
  params: Record<string, unknown> = {},
  options?: { includeAuthToken?: boolean }
): Promise<T> {
  if (!isSupabaseConfigured()) {
    throw new ApiError(
      'Supabase environment variables (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.',
      500
    );
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
    method: 'POST',
    headers: buildHeaders({}, options?.includeAuthToken ?? true),
    body: JSON.stringify(params),
  });
  return parseResponse<T>(res);
}

async function rest<T>(
  pathWithQuery: string,
  init: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    prefer?: string;
  } = {}
): Promise<T> {
  if (!isSupabaseConfigured()) {
    throw new ApiError('Supabase is not configured.', 500);
  }
  const extraHeaders: Record<string, string> = {};
  if (init.prefer) extraHeaders['Prefer'] = init.prefer;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathWithQuery}`, {
    method: init.method ?? 'GET',
    headers: buildHeaders(extraHeaders, true),
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  return parseResponse<T>(res);
}

/* ===========================
   1. AUTH & LINKED DEVICES RPCs
   =========================== */

export async function createQrSession(deviceName: string, platform: string): Promise<QrSession> {
  const res = await rpc<QrSession | QrSession[]>(
    'uchat_web_create_qr',
    { p_device_name: deviceName, p_platform: platform },
    { includeAuthToken: false }
  );
  const row = unwrapSingleRow(res);
  if (!row || !row.qr_code) {
    throw new ApiError('Invalid QR session response from server.', 500);
  }
  return row;
}

export async function claimQrSession(qrCode: string, pollSecret: string): Promise<QrClaimResult> {
  const res = await rpc<QrClaimResult | QrClaimResult[]>(
    'uchat_web_claim_qr',
    { p_qr_code: qrCode, p_poll_secret: pollSecret },
    { includeAuthToken: false }
  );
  return unwrapSingleRow(res) ?? { status: 'pending' };
}

export async function validateSession(): Promise<boolean> {
  if (!inMemorySessionToken) return false;
  try {
    const res = await rpc<unknown>('uchat_validate_session', {}, { includeAuthToken: true });
    if (res === false || res === null) return false;
    if (typeof res === 'boolean') return res;
    const row = unwrapSingleRow(res as Record<string, unknown> | Record<string, unknown>[]);
    if (!row) return false;
    if (row.valid === false || row.is_valid === false || row.active === false) return false;
    if (typeof row.status === 'string' && ['revoked', 'expired', 'invalid'].includes(row.status)) {
      return false;
    }
    return true;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      return false;
    }
    // Transient network error: do not kick user out immediately while offline
    return true;
  }
}

export async function signOutSession(): Promise<void> {
  try {
    if (inMemorySessionToken) {
      await rpc('uchat_signout', {}, { includeAuthToken: true });
    }
  } catch {
    // Always clear local session even if server call fails
  } finally {
    clearSessionToken();
  }
}

export async function pullHistorySyncBatches(): Promise<HistorySyncBatch[]> {
  if (!inMemorySessionToken) return [];
  const res = await rpc<HistorySyncBatch[] | HistorySyncBatch | null>(
    'uchat_pull_history_sync_batches',
    {},
    { includeAuthToken: true }
  );
  if (!res) return [];
  return Array.isArray(res) ? res : [res];
}

export async function ackHistorySyncBatches(batchIds: string[]): Promise<void> {
  if (!inMemorySessionToken || batchIds.length === 0) return;
  await rpc(
    'uchat_ack_history_sync_batches',
    { p_batch_ids: batchIds },
    { includeAuthToken: true }
  );
}

/* ===========================
   2. PROFILES
   =========================== */

export async function fetchProfilesByIds(ids: string[]): Promise<Profile[]> {
  const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (!unique.length) return [];

  const CHUNK_SIZE = 50;
  const results: Profile[] = [];

  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    const chunk = unique.slice(i, i + CHUNK_SIZE);
    const inList = chunk
      .map((id) => encodeURIComponent(id.replace(/[(),]/g, '')))
      .join(',');
    const rows = await rest<Profile[]>(`profiles?select=*&id=in.(${inList})`);
    if (Array.isArray(rows)) {
      results.push(...rows);
    }
  }

  return results;
}

export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  const rows = await rest<Profile[]>(`profiles?select=*&id=eq.${encodeURIComponent(userId)}&limit=1`);
  return rows[0] ?? null;
}

export async function searchProfilesByUsername(query: string): Promise<Profile[]> {
  const clean = query.trim().replace(/^@+/, '').toLowerCase();
  if (!clean) return [];
  const encoded = encodeURIComponent(`%${clean}%`);
  return rest<Profile[]>(
    `profiles?discoverable=eq.true&or=(username_lower.ilike.${encoded},display_name.ilike.${encoded})&select=*&limit=20`
  );
}

export async function updateMyProfile(
  userId: string,
  patch: Partial<Pick<Profile, 'display_name' | 'about' | 'avatar_url' | 'online' | 'last_seen' | 'read_receipts' | 'discoverable'>>
): Promise<Profile | null> {
  const rows = await rest<Profile[]>(`profiles?id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  });
  return rows[0] ?? null;
}

/* ===========================
   3. CONVERSATIONS & CHAT PREFS
   =========================== */

export async function fetchConversations(userId: string): Promise<Conversation[]> {
  const filter = encodeURIComponent(`{${userId}}`);
  return rest<Conversation[]>(
    `conversations?member_uids=cs.${filter}&select=*&order=last_message_at.desc.nullslast&limit=200`
  );
}

export async function createConversation(payload: {
  id?: string;
  kind: 'direct' | 'group';
  member_uids: string[];
  admin_uids?: string[];
  title?: string | null;
  description?: string | null;
  avatar_url?: string | null;
  member_names?: Record<string, string>;
  member_usernames?: Record<string, string>;
  created_by: string;
}): Promise<Conversation> {
  const id = payload.id ?? generateUuid();
  const rows = await rest<Conversation[]>('conversations', {
    method: 'POST',
    body: {
      id,
      kind: payload.kind,
      member_uids: payload.member_uids,
      admin_uids: payload.admin_uids ?? [payload.created_by],
      title: payload.title ?? null,
      description: payload.description ?? null,
      avatar_url: payload.avatar_url ?? null,
      member_names: payload.member_names ?? {},
      member_usernames: payload.member_usernames ?? {},
      created_by: payload.created_by,
      last_message_at: new Date().toISOString(),
    },
    prefer: 'return=representation',
  });
  return rows[0];
}

export async function updateConversation(
  conversationId: string,
  patch: Partial<Conversation>
): Promise<Conversation | null> {
  const rows = await rest<Conversation[]>(
    `conversations?id=eq.${encodeURIComponent(conversationId)}`,
    {
      method: 'PATCH',
      body: patch,
      prefer: 'return=representation',
    }
  );
  return rows[0] ?? null;
}

export async function fetchChatPrefs(ownerId: string): Promise<ChatPref[]> {
  return rest<ChatPref[]>(`chat_prefs?owner_id=eq.${encodeURIComponent(ownerId)}&select=*`);
}

export async function upsertChatPref(pref: Partial<ChatPref> & { owner_id: string; conversation_id: string }): Promise<ChatPref | null> {
  const rows = await rest<ChatPref[]>('chat_prefs?on_conflict=owner_id,conversation_id', {
    method: 'POST',
    body: pref,
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  return rows[0] ?? null;
}

/* ===========================
   4. MESSAGES
   =========================== */

export async function fetchMessages(conversationId: string, limit = 150): Promise<Message[]> {
  const rows = await rest<Message[]>(
    `messages?conversation_id=eq.${encodeURIComponent(conversationId)}&select=*&order=created_at.desc&limit=${limit}`
  );
  return rows.reverse();
}

export async function fetchIncomingMessagesForConversations(
  conversationIds: string[],
  myUserId: string,
  limit = 400
): Promise<IncomingMessageSummary[]> {
  const unique = Array.from(
    new Set(conversationIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
  );
  if (!unique.length) return [];

  const CHUNK_SIZE = 40;
  const results: IncomingMessageSummary[] = [];

  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    const chunk = unique.slice(i, i + CHUNK_SIZE);
    const inList = chunk
      .map((id) => encodeURIComponent(id.replace(/[(),]/g, '')))
      .join(',');
    const rows = await rest<IncomingMessageSummary[]>(
      `messages?select=id,conversation_id,sender_id,sender_name,message_type,text,read_by,delivered_to,deleted,created_at&conversation_id=in.(${inList})&sender_id=neq.${encodeURIComponent(myUserId)}&deleted=eq.false&order=created_at.desc&limit=${limit}`
    );
    if (Array.isArray(rows)) {
      results.push(...rows);
    }
  }

  return results;
}

export async function insertMessage(
  msg: Omit<Message, '_pending' | '_failed' | 'updated_at'> & { updated_at?: string | null }
): Promise<Message> {
  const rows = await rest<Message[]>('messages', {
    method: 'POST',
    body: msg,
    prefer: 'return=representation',
  });
  return rows[0];
}

export async function updateMessage(
  messageId: string,
  patch: Partial<
    Pick<
      Message,
      'text' | 'edited' | 'deleted' | 'delivered_to' | 'read_by' | 'starred_by' | 'reactions' | 'updated_at'
    >
  >
): Promise<Message | null> {
  const rows = await rest<Message[]>(`messages?id=eq.${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    body: { ...patch, updated_at: patch.updated_at ?? new Date().toISOString() },
    prefer: 'return=representation',
  });
  return rows[0] ?? null;
}

/* ===========================
   5. CHANNELS
   =========================== */

export async function fetchChannels(): Promise<Channel[]> {
  return rest<Channel[]>('channels?select=*&order=created_at.desc&limit=100');
}

export async function fetchFollowedChannels(userId: string): Promise<FollowedChannel[]> {
  try {
    return await rest<FollowedChannel[]>(
      `followed_channels?user_id=eq.${encodeURIComponent(userId)}&select=*`
    );
  } catch {
    try {
      return await rest<FollowedChannel[]>(
        `followed_channels?follower_id=eq.${encodeURIComponent(userId)}&select=*`
      );
    } catch {
      return [];
    }
  }
}

export async function followChannel(userId: string, channelId: string): Promise<void> {
  try {
    await rest('followed_channels', {
      method: 'POST',
      body: { user_id: userId, channel_id: channelId },
      prefer: 'resolution=merge-duplicates',
    });
  } catch {
    await rest('followed_channels', {
      method: 'POST',
      body: { follower_id: userId, channel_id: channelId },
      prefer: 'resolution=merge-duplicates',
    });
  }
}

export async function unfollowChannel(userId: string, channelId: string): Promise<void> {
  try {
    await rest(
      `followed_channels?user_id=eq.${encodeURIComponent(userId)}&channel_id=eq.${encodeURIComponent(channelId)}`,
      { method: 'DELETE' }
    );
  } catch {
    await rest(
      `followed_channels?follower_id=eq.${encodeURIComponent(userId)}&channel_id=eq.${encodeURIComponent(channelId)}`,
      { method: 'DELETE' }
    );
  }
}

export async function createChannel(payload: {
  owner_id: string;
  name: string;
  description: string | null;
  avatar_url?: string | null;
}): Promise<Channel> {
  const rows = await rest<Channel[]>('channels', {
    method: 'POST',
    body: {
      id: generateUuid(),
      owner_id: payload.owner_id,
      name: payload.name,
      description: payload.description,
      avatar_url: payload.avatar_url ?? null,
    },
    prefer: 'return=representation',
  });
  return rows[0];
}

export async function fetchChannelPosts(channelId: string): Promise<ChannelPost[]> {
  const rows = await rest<ChannelPost[]>(
    `channel_posts?channel_id=eq.${encodeURIComponent(channelId)}&select=*&order=created_at.asc&limit=100`
  );
  return rows;
}

export async function insertChannelPost(payload: {
  channel_id: string;
  author_id: string;
  text: string | null;
  media_url?: string | null;
  media_type?: string | null;
}): Promise<ChannelPost> {
  const rows = await rest<ChannelPost[]>('channel_posts', {
    method: 'POST',
    body: {
      id: generateUuid(),
      channel_id: payload.channel_id,
      author_id: payload.author_id,
      text: payload.text,
      media_url: payload.media_url ?? null,
      media_type: payload.media_type ?? null,
    },
    prefer: 'return=representation',
  });
  return rows[0];
}

/* ===========================
   6. CALLS & WEBRTC SIGNALING
   =========================== */

export async function fetchCalls(userId: string): Promise<CallRecord[]> {
  const filter = encodeURIComponent(`{${userId}}`);
  return rest<CallRecord[]>(
    `calls?participant_uids=cs.${filter}&select=*&order=created_at.desc&limit=60`
  );
}

export async function fetchCallById(callId: string): Promise<CallRecord | null> {
  const rows = await rest<CallRecord[]>(`calls?id=eq.${encodeURIComponent(callId)}&select=*&limit=1`);
  return rows[0] ?? null;
}

export async function createCallRecord(payload: {
  id?: string;
  caller_id: string;
  callee_id: string;
  call_type: CallType;
  sdp_offer: string;
}): Promise<CallRecord> {
  const rows = await rest<CallRecord[]>('calls', {
    method: 'POST',
    body: {
      id: payload.id ?? generateUuid(),
      caller_id: payload.caller_id,
      callee_id: payload.callee_id,
      participant_uids: [payload.caller_id, payload.callee_id],
      call_type: payload.call_type,
      status: 'ringing',
      sdp_offer: payload.sdp_offer,
      sdp_answer: null,
      duration_sec: 0,
    },
    prefer: 'return=representation',
  });
  return rows[0];
}

export async function updateCallRecord(
  callId: string,
  patch: Partial<{ status: CallStatus; sdp_answer: string | null; duration_sec: number }>
): Promise<CallRecord | null> {
  const rows = await rest<CallRecord[]>(`calls?id=eq.${encodeURIComponent(callId)}`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  });
  return rows[0] ?? null;
}

export async function insertIceCandidate(candidate: {
  call_id: string;
  sender_id: string;
  candidate: string;
  sdp_mid?: string | null;
  sdp_m_line_index?: number | null;
}): Promise<void> {
  await rest('call_ice_candidates', {
    method: 'POST',
    body: {
      id: generateUuid(),
      ...candidate,
    },
  });
}

export async function fetchIceCandidates(callId: string): Promise<CallIceCandidate[]> {
  return rest<CallIceCandidate[]>(
    `call_ice_candidates?call_id=eq.${encodeURIComponent(callId)}&select=*&order=created_at.asc`
  );
}

/* ===========================
   7. STORAGE (uchat-media)
   =========================== */

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export async function uploadMedia(
  userId: string,
  folder: 'images' | 'videos' | 'voice' | 'documents' | 'avatars',
  file: Blob,
  fileName?: string
): Promise<{ objectPath: string; publicUrl: string }> {
  if (!isSupabaseConfigured()) {
    throw new ApiError('Supabase is not configured.', 500);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError('File exceeds the 50 MB upload limit.', 413);
  }

  const defaultExtMap: Record<typeof folder, string> = {
    images: 'jpg',
    videos: 'mp4',
    voice: 'webm',
    documents: 'bin',
    avatars: 'jpg',
  };
  const ext = fileName
    ? sanitizeFileExtension(fileName, defaultExtMap[folder])
    : defaultExtMap[folder];

  const objectPath = `${userId}/${folder}/${generateUuid()}.${ext}`;
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': file.type || 'application/octet-stream',
    'x-upsert': 'true',
  };
  if (inMemorySessionToken) {
    headers['x-uchat-token'] = inMemorySessionToken;
  }

  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/uchat-media/${objectPath}`, {
    method: 'POST',
    headers,
    body: file,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new ApiError(errText || `Media upload failed (${res.status})`, res.status);
  }

  return {
    objectPath,
    publicUrl: `${SUPABASE_URL}/storage/v1/object/public/uchat-media/${objectPath}`,
  };
}
