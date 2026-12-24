import type { Conversation, Message, Profile } from '../types/uchat';
import {
  LEGACY_SUPABASE_STORAGE_MARKER,
  PROTECTED_STORAGE_PREFIXES,
  R2_PUBLIC_BASE_URL,
} from './config';
import { stripRichFormatting } from './richText';

export function detectBrowserAndOS(): { deviceName: string; platform: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';

  let os = 'Web';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return {
    deviceName: `${browser} on ${os}`,
    platform: os,
  };
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const SAFE_RASTER_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpe?g|gif|webp|avif|bmp)(;[a-z0-9-]+=[^;,]+)*;base64,[a-z0-9+/=\s]+$/i;

/**
 * Safely validates raster `data:image/` URLs (explicitly blocking SVG/HTML/script data URIs).
 */
export function isSafeImageDataUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith('data:image/')) return false;
  return SAFE_RASTER_DATA_IMAGE_REGEX.test(trimmed);
}

/**
 * Validates media/avatar URLs so javascript:, vbscript:, or unsafe data: URIs are never rendered.
 */
export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('blob:')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Validates profile/group avatar URLs, supporting both https/http/blob URLs (including R2 & Supabase)
 * and safe raster data:image/ URLs.
 */
export function isSafeAvatarUrl(url: string | null | undefined): boolean {
  return isSafeMediaUrl(url) || isSafeImageDataUrl(url);
}

/**
 * Normalizes an avatar URL (trims whitespace and verifies safety for https/r2.dev/Supabase/data:image).
 */
export function normalizeAvatarSrc(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  return isSafeAvatarUrl(trimmed) ? trimmed : null;
}

export function isR2MediaUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith(R2_PUBLIC_BASE_URL)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.endsWith('.r2.dev');
  } catch {
    return false;
  }
}

export function isLegacySupabaseStorageUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  return url.trim().includes(LEGACY_SUPABASE_STORAGE_MARKER);
}

export function isProtectedStoragePath(objectPath: string): boolean {
  const normalized = objectPath.replace(/^\/+/, '').toLowerCase();
  if (!normalized) return true;
  return PROTECTED_STORAGE_PREFIXES.some((prefix) => {
    const seg = prefix.replace(/\/+$/, '');
    return normalized.startsWith(prefix) || normalized.includes(`/${seg}/`);
  });
}

/**
 * Builds a download URL for media or APK releases.
 * Only appends `?download=<filename>` for legacy Supabase Storage URLs;
 * Cloudflare R2 URLs are used directly since the Worker already sets `Content-Disposition: attachment`.
 */
export function getMediaDownloadUrl(
  url: string | null | undefined,
  fileName?: string | null
): string | null {
  if (!isSafeMediaUrl(url)) return null;
  const trimmed = url!.trim();
  if (isR2MediaUrl(trimmed)) {
    return trimmed;
  }
  if (isLegacySupabaseStorageUrl(trimmed) && fileName && fileName.trim()) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.searchParams.has('download')) {
        parsed.searchParams.set('download', fileName.trim());
      }
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export function getApkDownloadUrl(
  url: string | null | undefined,
  fileName = 'uchat-latest.apk'
): string | null {
  return getMediaDownloadUrl(url, fileName);
}

export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatPairingCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return code;
}

export function formatMessageTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatConversationListTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) return 'Yesterday';

  const diffDays = (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }

  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDateDivider(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) return 'Today';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }

  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

export function formatLastSeen(online: boolean | undefined, lastSeen: string | null | undefined): string {
  if (online) return 'Online';
  if (!lastSeen) return 'Offline';
  const date = new Date(lastSeen);
  if (Number.isNaN(date.getTime())) return 'Offline';
  const now = new Date();
  const diffMin = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (diffMin < 1) return 'Last seen just now';
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) {
    return `Last seen today at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  return `Last seen ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  const sec = Math.max(0, Math.floor(seconds ?? 0));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_PALETTE = [
  'bg-emerald-100 text-emerald-800 dark:bg-[#133A25] dark:text-[#7CF0A8]',
  'bg-teal-100 text-teal-800 dark:bg-[#17362D] dark:text-[#6EE7B7]',
  'bg-green-100 text-green-800 dark:bg-[#1D3528] dark:text-[#86EFAC]',
  'bg-cyan-100 text-cyan-800 dark:bg-[#153138] dark:text-[#67E8F9]',
  'bg-lime-100 text-lime-800 dark:bg-[#2A3321] dark:text-[#BEF264]',
  'bg-violet-100 text-violet-800 dark:bg-[#2C2C3B] dark:text-[#C4B5FD]',
  'bg-amber-100 text-amber-800 dark:bg-[#382A22] dark:text-[#FDBA74]',
];

export function getAvatarColorClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function getPeerUid(conv: Conversation, myUid: string): string | null {
  if (conv.kind !== 'direct') return null;
  const peer = (conv.member_uids || []).find((uid) => uid !== myUid);
  return peer ?? myUid;
}

export const SERVICE_NOTIFICATION_ID = 'uchat_service_notification';

export function isServiceAccount(
  profile?: Profile | null,
  uid?: string | null,
  displayName?: string | null
): boolean {
  if (uid === SERVICE_NOTIFICATION_ID) return true;
  if (profile?.id === SERVICE_NOTIFICATION_ID) return true;
  if (profile?.is_service_account) return true;
  if (displayName && displayName.trim().toLowerCase() === 'service notification') {
    return true;
  }
  return false;
}

export function isAdminAccount(
  profile?: Profile | null,
  usernameFallback?: string | null
): boolean {
  if (profile?.is_admin) return true;
  const uname = (profile?.username_lower || profile?.username || usernameFallback || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  return uname === 'uchat';
}

export function isAffiliateAccount(profile?: Profile | null): boolean {
  return Boolean(profile?.is_affiliate);
}

export function isVerifiedAccount(
  profile?: Profile | null,
  uid?: string | null,
  displayName?: string | null,
  usernameFallback?: string | null
): boolean {
  return (
    isServiceAccount(profile, uid, displayName) ||
    isAdminAccount(profile, usernameFallback) ||
    isAffiliateAccount(profile) ||
    Boolean(profile?.is_verified)
  );
}

export function isOfficialRestrictedAccount(
  profile?: Profile | null,
  uid?: string | null,
  displayName?: string | null,
  usernameFallback?: string | null
): boolean {
  return (
    isServiceAccount(profile, uid, displayName) ||
    isAdminAccount(profile, usernameFallback) ||
    isAffiliateAccount(profile)
  );
}

export function getConversationDisplayName(
  conv: Conversation,
  myUid: string,
  profilesById: Record<string, Profile>
): string {
  if (conv.kind === 'group') {
    return conv.title?.trim() || 'Untitled Group';
  }
  const peerUid = getPeerUid(conv, myUid);
  if (peerUid) {
    const profile = profilesById[peerUid];
    if (profile?.display_name) return profile.display_name;
    if (conv.member_names && conv.member_names[peerUid]) return conv.member_names[peerUid];
    if (isServiceAccount(profile, peerUid, conv.title)) return 'Service Notification';
    if (profile?.username) return `@${profile.username}`;
    if (conv.member_usernames && conv.member_usernames[peerUid]) {
      return `@${conv.member_usernames[peerUid]}`;
    }
  }
  return conv.title || 'Direct Chat';
}

export function getConversationAvatar(
  conv: Conversation,
  myUid: string,
  profilesById: Record<string, Profile>
): string | null {
  if (conv.kind === 'group') {
    return isSafeAvatarUrl(conv.avatar_url) ? conv.avatar_url : null;
  }
  const peerUid = getPeerUid(conv, myUid);
  if (peerUid && profilesById[peerUid]?.avatar_url && isSafeAvatarUrl(profilesById[peerUid].avatar_url)) {
    return profilesById[peerUid].avatar_url;
  }
  return isSafeAvatarUrl(conv.avatar_url) ? conv.avatar_url : null;
}

export function isTypingActive(conv: Conversation, myUid: string): boolean {
  if (!conv.typing_uid || conv.typing_uid === myUid || !conv.typing_at) return false;
  const ts = new Date(conv.typing_at).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts < 7000;
}

type MediaInspectable = Partial<
  Pick<
    Message,
    | 'media_type'
    | 'media_url'
    | 'media_name'
    | 'text'
    | 'view_once'
    | 'is_view_once'
    | 'private_view'
    | 'is_private_view'
    | 'opened'
    | 'is_opened'
    | 'viewed'
    | 'is_viewed'
    | 'view_once_opened'
    | 'private_view_opened'
    | 'opened_by'
    | 'viewed_by'
    | 'opened_at'
    | 'viewed_at'
    | 'is_sticker'
    | 'is_gif'
  >
> & {
  message_type?: string | null;
  sender_id?: string | null;
};

function cleanUrlExtension(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') return null;
  const path = value.trim().split(/[?#]/)[0].toLowerCase();
  const parts = path.split('.');
  if (parts.length < 2) return null;
  let ext = parts[parts.length - 1];
  if (ext === 'enc' && parts.length >= 3) {
    ext = parts[parts.length - 2];
  }
  return ext;
}

export const PRIVATE_VIEW_UNOPENED_TEXT = 'Access Private view photos from UChat app';

export function isPrivateViewMessage(msg: MediaInspectable | null | undefined): boolean {
  if (!msg) return false;
  const msgType = String(msg.message_type ?? '').trim().toLowerCase();
  const mediaType = String(msg.media_type ?? '').trim().toLowerCase();
  const mediaName = String(msg.media_name ?? '').trim().toLowerCase();
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (
    msgType === 'private_image' ||
    msgType === 'private_view' ||
    msgType === 'view_once' ||
    msgType === 'private_photo' ||
    msgType === 'private_video' ||
    mediaType === 'private_image' ||
    mediaType === 'private_view' ||
    mediaType === 'view_once' ||
    mediaName === 'private_view' ||
    mediaName === 'opened' ||
    /^\[private_image\]$/i.test(text)
  ) {
    return true;
  }
  if (
    Boolean(msg.private_view) ||
    Boolean(msg.is_private_view) ||
    Boolean(msg.view_once) ||
    Boolean(msg.is_view_once)
  ) {
    return true;
  }
  return false;
}

export function isPrivateViewOpened(
  msg: MediaInspectable | null | undefined,
  myUserId?: string
): boolean {
  if (!msg) return false;
  const msgType = String(msg.message_type ?? '').trim().toLowerCase();
  const mediaName = String(msg.media_name ?? '').trim().toLowerCase();
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (mediaName === 'opened') return true;
  if (/^opened(\s+private\s+photo)?$/i.test(text)) return true;
  if (
    msgType === 'private_image' &&
    !msg.media_url &&
    mediaName !== '' &&
    mediaName !== 'private_view'
  ) {
    return true;
  }
  if (
    Boolean(msg.opened) ||
    Boolean(msg.is_opened) ||
    Boolean(msg.viewed) ||
    Boolean(msg.is_viewed) ||
    Boolean(msg.private_view_opened) ||
    Boolean(msg.view_once_opened) ||
    Boolean(msg.opened_at) ||
    Boolean(msg.viewed_at)
  ) {
    return true;
  }
  if (Array.isArray(msg.opened_by) && msg.opened_by.length > 0) {
    if (!myUserId) return true;
    // Sender sees "Opened" once any recipient opened it; recipient sees "Opened" once they opened it
    if (msg.sender_id === myUserId) {
      return msg.opened_by.some((uid) => uid !== myUserId);
    }
    return msg.opened_by.includes(myUserId);
  }
  if (Array.isArray(msg.viewed_by) && msg.viewed_by.length > 0) {
    if (!myUserId) return true;
    if (msg.sender_id === myUserId) {
      return msg.viewed_by.some((uid) => uid !== myUserId);
    }
    return msg.viewed_by.includes(myUserId);
  }
  return false;
}

export function isStickerMessage(msg: MediaInspectable | null | undefined): boolean {
  if (!msg || isPrivateViewMessage(msg)) return false;
  if (msg.is_sticker) return true;
  const type = String(msg.message_type ?? '').trim().toLowerCase();
  const mediaType = String(msg.media_type ?? '').trim().toLowerCase();
  if (type === 'sticker' || mediaType === 'sticker') return true;
  const url = String(msg.media_url ?? '').toLowerCase();
  const name = String(msg.media_name ?? '').toLowerCase();
  if (url.includes('/stickers/') || name.startsWith('sticker_') || name.includes('sticker.webp')) {
    return true;
  }
  return false;
}

export function isGifMessage(msg: MediaInspectable | null | undefined): boolean {
  if (!msg || isPrivateViewMessage(msg) || isStickerMessage(msg)) return false;
  if (msg.is_gif) return true;
  const type = String(msg.message_type ?? '').trim().toLowerCase();
  const mediaType = String(msg.media_type ?? '').trim().toLowerCase();
  if (type === 'gif' || mediaType === 'gif' || mediaType === 'image/gif') return true;
  if (cleanUrlExtension(msg.media_name) === 'gif' || cleanUrlExtension(msg.media_url) === 'gif') {
    return true;
  }
  const url = String(msg.media_url ?? '').toLowerCase();
  if (
    url.includes('/gifs/') ||
    url.includes('tenor.com') ||
    url.includes('giphy.com') ||
    url.includes('klipy.com')
  ) {
    return true;
  }
  return false;
}

export function isGifVideoSource(
  mediaUrl: string | null | undefined,
  mediaName?: string | null
): boolean {
  const nameExt = cleanUrlExtension(mediaName);
  const urlExt = cleanUrlExtension(mediaUrl);
  return (
    nameExt === 'mp4' ||
    nameExt === 'webm' ||
    urlExt === 'mp4' ||
    urlExt === 'webm'
  );
}

const RAW_E2EE_PREVIEW_REGEX = /^e2ee:v\d+:[A-Za-z0-9+/=_-]+(?::[A-Za-z0-9+/=_-]+)?$/;

export function getLastMessagePreview(
  conv: Conversation,
  latestMsg?: MediaInspectable | null,
  myUserId?: string
): string {
  const lastType = String(conv.last_message_type ?? '').trim().toLowerCase();
  const lastText = typeof conv.last_message_text === 'string' ? conv.last_message_text.trim() : '';
  if (
    lastType === 'private_image' ||
    lastType === 'private_view' ||
    lastType === 'view_once' ||
    lastType === 'private_photo' ||
    lastType === 'private_video' ||
    /^\[private_image\]$/i.test(lastText)
  ) {
    const openedPrev =
      (latestMsg && isPrivateViewMessage(latestMsg) && isPrivateViewOpened(latestMsg, myUserId)) ||
      /\bopened\b/i.test(lastText);
    return openedPrev ? 'Opened' : PRIVATE_VIEW_UNOPENED_TEXT;
  }
  if (lastType === 'sticker') {
    return 'Sticker';
  }
  if (lastType === 'gif') {
    return 'GIF';
  }

  if (conv.last_message_text) {
    const trimmed = conv.last_message_text.trim();
    if (RAW_E2EE_PREVIEW_REGEX.test(trimmed)) {
      switch (lastType) {
        case 'image':
          return '📷 Photo';
        case 'video':
          return 'Video';
        case 'voice':
          return 'Voice message';
        case 'audio':
          return 'Audio';
        case 'document':
        case 'file':
          return '📄 Document';
        default:
          return '🔒 Encrypted message';
      }
    }
    const stripped = stripRichFormatting(trimmed).trim();
    if (stripped) return stripped;
  }
  switch (lastType) {
    case 'image':
      return '📷 Photo';
    case 'video':
      return 'Video';
    case 'voice':
      return 'Voice message';
    case 'audio':
      return 'Audio';
    case 'document':
    case 'file':
      return '📄 Document';
    case 'location':
      return 'Location';
    case 'contact':
      return 'Contact';
    default:
      return 'No messages yet';
  }
}

/**
 * Normalizes Supabase `reactions` JSONB regardless of whether Android wrote
 * `{ [emoji]: string[] }` or `{ [uid]: emoji }`.
 */
export function normalizeReactions(
  raw: Message['reactions']
): Array<{ emoji: string; userIds: string[] }> {
  if (!raw || typeof raw !== 'object') return [];
  const byEmoji: Record<string, Set<string>> = {};

  for (const [key, val] of Object.entries(raw)) {
    if (Array.isArray(val)) {
      if (!byEmoji[key]) byEmoji[key] = new Set();
      for (const uid of val) {
        if (typeof uid === 'string') byEmoji[key].add(uid);
      }
    } else if (typeof val === 'string' && val.trim().length > 0) {
      if (!byEmoji[val]) byEmoji[val] = new Set();
      byEmoji[val].add(key);
    }
  }

  return Object.entries(byEmoji)
    .map(([emoji, set]) => ({ emoji, userIds: Array.from(set) }))
    .filter((item) => item.userIds.length > 0);
}

export function toggleReactionMap(
  raw: Message['reactions'],
  emoji: string,
  userId: string
): Record<string, string[]> {
  const normalized = normalizeReactions(raw);
  const map: Record<string, string[]> = {};
  for (const entry of normalized) {
    map[entry.emoji] = [...entry.userIds];
  }

  const existing = map[emoji] ?? [];
  if (existing.includes(userId)) {
    const next = existing.filter((id) => id !== userId);
    if (next.length === 0) delete map[emoji];
    else map[emoji] = next;
  } else {
    map[emoji] = [...existing, userId];
  }

  return map;
}

export function sanitizeFileExtension(fileName: string, fallback: string): string {
  const parts = fileName.split('.');
  if (parts.length < 2) return fallback;
  const ext = parts[parts.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!ext || ext.length > 8) return fallback;
  return ext;
}
