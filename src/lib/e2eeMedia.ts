import { isSafeImageDataUrl, isSafeMediaUrl } from './utils';

/**
 * Exact 12-byte magic header written by UChat Android for E2EE `.enc` files:
 * ASCII "UCE2EEV1" + 0x00 0x00 0x00 0x01
 */
export const UCE2EE_MAGIC = new Uint8Array([
  0x55, 0x43, 0x45, 0x32, 0x45, 0x45, 0x56, 0x31, 0x00, 0x00, 0x00, 0x01,
]);

const IV_LENGTH = 12;
const HEADER_LENGTH = UCE2EE_MAGIC.length + IV_LENGTH; // 24 bytes

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const ENCRYPTED_TEXT_ENVELOPE_REGEX =
  /^e2ee:v\d+:([A-Za-z0-9+/=_-]+)(?::([A-Za-z0-9+/=_-]+))?$/;

const decryptedTextCache = new Map<string, string>();
const candidateKeysCache = new Map<string, Promise<CryptoKey[]>>();

function decodeBase64ToBytes(b64: string): Uint8Array | null {
  try {
    const normalized = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function isEncryptedTextEnvelope(text: string | null | undefined): boolean {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed.startsWith('e2ee:')) return false;
  return ENCRYPTED_TEXT_ENVELOPE_REGEX.test(trimmed);
}

async function deriveHkdfAesKey(
  ikmStr: string,
  saltStr: string,
  infoStr: string
): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(ikmStr),
      'HKDF',
      false,
      ['deriveKey']
    );
    return await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: encoder.encode(saltStr),
        info: encoder.encode(infoStr),
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } catch {
    return null;
  }
}

async function deriveSha256AesKey(seed: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(seed));
    return await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, [
      'decrypt',
    ]);
  } catch {
    return null;
  }
}

export interface E2eeMediaContext {
  messageId?: string;
  mediaUrl: string | null | undefined;
  mediaName?: string | null;
  conversationId: string;
  memberUids: string[];
  convKind?: 'direct' | 'group' | string;
  syncedKeyB64?: string | null;
  fallbackMime?: string;
}

export interface ResolvedMediaResult {
  status: 'ready' | 'encrypted_unavailable' | 'error';
  url?: string;
  blob?: Blob;
  mime?: string;
  wasEncrypted?: boolean;
}

const EXTENSION_MIME_MAP: Record<string, string> = {
  // Documents
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  rtf: 'application/rtf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/json',
  xml: 'application/xml',
  // Archives
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  apk: 'application/vnd.android.package-archive',
  // Images
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  // Audio
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  flac: 'audio/flac',
  webm: 'audio/webm',
  // Video
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};

export function hasE2eeMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < UCE2EE_MAGIC.length) return false;
  for (let i = 0; i < UCE2EE_MAGIC.length; i++) {
    if (bytes[i] !== UCE2EE_MAGIC[i]) return false;
  }
  return true;
}

export function getDistinctDirectMemberUids(memberUids: string[] | null | undefined): [string, string] | null {
  if (!Array.isArray(memberUids)) return null;
  const cleaned = Array.from(
    new Set(memberUids.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean))
  );
  if (cleaned.length !== 2) return null;
  cleaned.sort();
  return [cleaned[0], cleaned[1]];
}

export function isDirectTwoPartyChat(
  convKind: string | null | undefined,
  memberUids: string[] | null | undefined
): boolean {
  return convKind === 'direct' && getDistinctDirectMemberUids(memberUids) !== null;
}

/**
 * Deterministic Android v2 direct-chat AES-256-GCM key derivation using Web Crypto HKDF (SHA-256).
 */
export async function deriveDirectV2Key(
  conversationId: string,
  memberUids: string[]
): Promise<CryptoKey | null> {
  const pair = getDistinctDirectMemberUids(memberUids);
  if (!pair || !conversationId) return null;
  return deriveHkdfAesKey(
    `uchat-direct-e2ee-v2:${pair[0]}:${pair[1]}:${conversationId}`,
    'uchat-e2ee-salt-v2-direct',
    `uchat-e2ee-v2:${conversationId}`
  );
}

/**
 * Imports a phone-synced raw 32-byte AES key encoded as base64 (standard or base64url).
 */
export async function importSyncedAesKey(base64Key: string): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  if (!base64Key || typeof base64Key !== 'string') return null;

  try {
    const raw = decodeBase64ToBytes(base64Key);
    if (!raw || (raw.byteLength !== 16 && raw.byteLength !== 24 && raw.byteLength !== 32)) {
      return null;
    }
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    return await crypto.subtle.importKey('raw', copy, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
  } catch {
    return null;
  }
}

/**
 * Builds and caches all candidate conversation AES-256-GCM keys (phone-synced key first,
 * followed by deterministic v2/v1 HKDF and SHA-256 derivations matching UChat Android).
 */
async function getCandidateKeysForConversation(opts: {
  conversationId: string;
  memberUids: string[];
  convKind?: string;
  syncedKeyB64?: string | null;
}): Promise<CryptoKey[]> {
  const pair = getDistinctDirectMemberUids(opts.memberUids);
  const cacheKey = `${opts.conversationId}::${pair ? `${pair[0]}:${pair[1]}` : 'nodirect'}::${
    opts.syncedKeyB64?.trim() || ''
  }`;

  const cached = candidateKeysCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<CryptoKey[]> => {
    const keys: CryptoKey[] = [];
    const pushIf = (k: CryptoKey | null) => {
      if (k) keys.push(k);
    };

    if (opts.syncedKeyB64) {
      pushIf(await importSyncedAesKey(opts.syncedKeyB64));
    }

    const convId = opts.conversationId;
    if (pair && convId) {
      const [u0, u1] = pair;
      // Primary Android v2 direct HKDF key
      pushIf(
        await deriveHkdfAesKey(
          `uchat-direct-e2ee-v2:${u0}:${u1}:${convId}`,
          'uchat-e2ee-salt-v2-direct',
          `uchat-e2ee-v2:${convId}`
        )
      );
      // Direct HKDF v1 variant
      pushIf(
        await deriveHkdfAesKey(
          `uchat-direct-e2ee-v1:${u0}:${u1}:${convId}`,
          'uchat-e2ee-salt-v1-direct',
          `uchat-e2ee-v1:${convId}`
        )
      );
      // Direct HKDF without v2 in info
      pushIf(
        await deriveHkdfAesKey(
          `uchat-direct-e2ee-v2:${u0}:${u1}:${convId}`,
          'uchat-e2ee-salt-v2-direct',
          `uchat-e2ee:${convId}`
        )
      );
      // SHA-256 direct key derivations
      const directSeeds = [
        `uchat-direct-e2ee-v2:${u0}:${u1}:${convId}`,
        `uchat-direct-e2ee-v1:${u0}:${u1}:${convId}`,
        `uchat-e2ee-v1:${u0}:${u1}:${convId}`,
        `uchat-e2ee-v1:${convId}:${u0}:${u1}`,
        `${u0}:${u1}:${convId}`,
        `${convId}:${u0}:${u1}`,
      ];
      for (const seed of directSeeds) {
        pushIf(await deriveSha256AesKey(seed));
      }
    }

    if (convId) {
      // Group / conversation-scoped derivations
      pushIf(
        await deriveHkdfAesKey(
          `uchat-group-e2ee-v2:${convId}`,
          'uchat-e2ee-salt-v2-group',
          `uchat-e2ee-v2:${convId}`
        )
      );
      pushIf(
        await deriveHkdfAesKey(
          `uchat-e2ee-v1:${convId}`,
          'uchat-e2ee-salt-v1',
          `uchat-e2ee-v1:${convId}`
        )
      );
      const convSeeds = [`uchat-e2ee-v2:${convId}`, `uchat-e2ee-v1:${convId}`, convId];
      for (const seed of convSeeds) {
        pushIf(await deriveSha256AesKey(seed));
      }
    }

    return keys;
  })();

  candidateKeysCache.set(cacheKey, task);
  return task;
}

export function getCachedDecryptedText(
  rawText: string | null | undefined,
  conversationId: string
): string | null {
  if (!rawText) return null;
  return decryptedTextCache.get(`${conversationId}::${rawText.trim()}`) ?? null;
}

/**
 * Automatically decrypts Android `e2ee:v1:<iv_b64>:<ct_b64>` (and `e2ee:v2:...`) text strings
 * using the conversation's synced or deterministically derived AES-256-GCM keys.
 * Returns `{ text, wasEncrypted, failed }`.
 */
export async function decryptTextEnvelope(
  rawText: string | null | undefined,
  opts: {
    conversationId: string;
    memberUids: string[];
    convKind?: string;
    syncedKeyB64?: string | null;
  }
): Promise<{ text: string; wasEncrypted: boolean; failed: boolean }> {
  if (!rawText || typeof rawText !== 'string') {
    return { text: '', wasEncrypted: false, failed: false };
  }

  const trimmed = rawText.trim();
  const match = ENCRYPTED_TEXT_ENVELOPE_REGEX.exec(trimmed);
  if (!match) {
    return { text: rawText, wasEncrypted: false, failed: false };
  }

  const cacheKey = `${opts.conversationId}::${trimmed}`;
  const cached = decryptedTextCache.get(cacheKey);
  if (cached !== undefined) {
    return { text: cached, wasEncrypted: true, failed: false };
  }

  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return { text: '', wasEncrypted: true, failed: true };
  }

  let ivBytes: Uint8Array | null = null;
  let ctBytes: Uint8Array | null = null;

  if (match[2]) {
    ivBytes = decodeBase64ToBytes(match[1]);
    ctBytes = decodeBase64ToBytes(match[2]);
  } else {
    const combined = decodeBase64ToBytes(match[1]);
    if (combined && combined.byteLength >= IV_LENGTH + 16) {
      ivBytes = combined.slice(0, IV_LENGTH);
      ctBytes = combined.slice(IV_LENGTH);
    }
  }

  if (!ivBytes || !ctBytes || ivBytes.byteLength < 12 || ctBytes.byteLength < 16) {
    return { text: '', wasEncrypted: true, failed: true };
  }

  const ivCopy = new Uint8Array(ivBytes.byteLength);
  ivCopy.set(ivBytes);
  const ctCopy = new Uint8Array(ctBytes.byteLength);
  ctCopy.set(ctBytes);

  const candidateKeys = await getCandidateKeysForConversation(opts);
  const convIdAad = opts.conversationId ? encoder.encode(opts.conversationId) : null;

  for (const key of candidateKeys) {
    try {
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivCopy },
        key,
        ctCopy
      );
      const plaintext = decoder.decode(plainBuf);
      decryptedTextCache.set(cacheKey, plaintext);
      return { text: plaintext, wasEncrypted: true, failed: false };
    } catch {
      // Also try with conversationId as AAD if standard decryption failed
      if (convIdAad) {
        try {
          const plainBuf = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: ivCopy, additionalData: convIdAad },
            key,
            ctCopy
          );
          const plaintext = decoder.decode(plainBuf);
          decryptedTextCache.set(cacheKey, plaintext);
          return { text: plaintext, wasEncrypted: true, failed: false };
        } catch {
          // Continue to next candidate key
        }
      }
    }
  }

  return { text: '', wasEncrypted: true, failed: true };
}

/**
 * Encrypts plaintext bytes using UChat Android's exact `.enc` v2 format:
 * [12-byte magic UCE2EEV1\x00\x00\x00\x01][12-byte random IV][AES-256-GCM ciphertext + tag]
 */
export async function encryptBytesV2(
  plainBytes: Uint8Array,
  conversationId: string,
  memberUids: string[]
): Promise<Uint8Array | null> {
  const key = await deriveDirectV2Key(conversationId, memberUids);
  if (!key) return null;

  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const plainCopy = new Uint8Array(plainBytes.byteLength);
  plainCopy.set(plainBytes);

  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainCopy
  );
  const cipherBytes = new Uint8Array(encryptedBuf);

  const output = new Uint8Array(HEADER_LENGTH + cipherBytes.byteLength);
  output.set(UCE2EE_MAGIC, 0);
  output.set(iv, UCE2EE_MAGIC.length);
  output.set(cipherBytes, HEADER_LENGTH);
  return output;
}

/**
 * Decrypts raw bytes if they start with the 12-byte `UCE2EEV1\x00\x00\x00\x01` magic header.
 * Tries the phone-synced conversation key first, then falls back to deterministic v2/v1 keys.
 */
export async function decryptBytesWithKeys(
  rawBytes: Uint8Array,
  opts: {
    conversationId: string;
    memberUids: string[];
    convKind?: string;
    syncedKeyB64?: string | null;
  }
): Promise<{ bytes: Uint8Array; wasEncrypted: boolean; failed: boolean }> {
  if (!hasE2eeMagicHeader(rawBytes)) {
    return { bytes: rawBytes, wasEncrypted: false, failed: false };
  }

  // Must have magic (12) + IV (12) + GCM auth tag (16) at minimum
  if (rawBytes.byteLength < HEADER_LENGTH + 16 || typeof crypto === 'undefined' || !crypto.subtle) {
    return { bytes: new Uint8Array(0), wasEncrypted: true, failed: true };
  }

  const iv = rawBytes.slice(UCE2EE_MAGIC.length, HEADER_LENGTH);
  const ciphertext = rawBytes.slice(HEADER_LENGTH);
  const candidateKeys = await getCandidateKeysForConversation(opts);

  for (const key of candidateKeys) {
    try {
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        ciphertext
      );
      return {
        bytes: new Uint8Array(plainBuf),
        wasEncrypted: true,
        failed: false,
      };
    } catch {
      // Try next candidate key
    }
  }

  return { bytes: new Uint8Array(0), wasEncrypted: true, failed: true };
}

export function extractRealExtension(fileName?: string | null): string | null {
  if (!fileName || typeof fileName !== 'string') return null;
  const cleaned = fileName.trim().split(/[?#]/)[0];
  const parts = cleaned.split('.');
  if (parts.length < 2) return null;
  let ext = parts[parts.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '');
  // If someone accidentally passed foo.pdf.enc, look at the previous segment
  if (ext === 'enc' && parts.length >= 3) {
    ext = parts[parts.length - 2].toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  return ext && ext !== 'enc' ? ext : null;
}

export function getFileBadgeLabel(fileName?: string | null): string {
  const ext = extractRealExtension(fileName);
  if (!ext) return 'FILE';
  return ext.slice(0, 5).toUpperCase();
}

export function getCleanDownloadFileName(
  mediaName?: string | null,
  fallbackName = 'document.pdf'
): string {
  if (!mediaName || typeof mediaName !== 'string' || !mediaName.trim()) {
    return fallbackName;
  }
  const trimmed = mediaName.trim().replace(/[/\\]/g, '_');
  if (trimmed.toLowerCase().endsWith('.enc')) {
    const stripped = trimmed.slice(0, -4);
    return stripped || fallbackName;
  }
  return trimmed;
}

function sniffMimeFromBytes(bytes?: Uint8Array, fallback?: string): string | null {
  if (!bytes || bytes.byteLength < 4) return null;

  // PDF: %PDF
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF8
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  // RIFF....WEBP or RIFF....WAVE
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46
  ) {
    if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return 'image/webp';
    }
    if (bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) {
      return 'audio/wav';
    }
  }
  // OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return 'audio/ogg';
  }
  // MP3 (ID3 or frame sync)
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return 'audio/mpeg';
  }
  // ISO BMFF / MP4 / M4A ('ftyp' at byte 4)
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    if (fallback && fallback.startsWith('audio/')) return 'audio/mp4';
    return 'video/mp4';
  }
  // WebM / Matroska
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    if (fallback && fallback.startsWith('audio/')) return 'audio/webm';
    return 'video/webm';
  }
  // ZIP
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'application/zip';
  }

  return null;
}

export function inferMimeType(
  fileName?: string | null,
  bytes?: Uint8Array,
  fallback = 'application/octet-stream'
): string {
  const ext = extractRealExtension(fileName);
  if (ext && EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }
  const sniffed = sniffMimeFromBytes(bytes, fallback);
  if (sniffed) return sniffed;
  return fallback;
}

export function isLikelyEncryptedUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const path = url.trim().split(/[?#]/)[0].toLowerCase();
  return path.endsWith('.enc');
}

interface CacheEntry {
  url: string;
  blob: Blob;
  mime: string;
  wasEncrypted: boolean;
}

const resolvedMediaCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<ResolvedMediaResult>>();

function getCacheKey(ctx: E2eeMediaContext): string {
  return ctx.messageId
    ? `${ctx.messageId}::${ctx.mediaUrl || ''}`
    : `${ctx.conversationId}::${ctx.mediaUrl || ''}`;
}

export function primeDecryptedMediaCache(
  messageId: string,
  mediaUrl: string,
  blob: Blob,
  mime: string
): string {
  const key = `${messageId}::${mediaUrl}`;
  const existing = resolvedMediaCache.get(key);
  if (existing) return existing.url;
  const objectUrl = URL.createObjectURL(blob);
  resolvedMediaCache.set(key, {
    url: objectUrl,
    blob,
    mime,
    wasEncrypted: isLikelyEncryptedUrl(mediaUrl),
  });
  return objectUrl;
}

export function getCachedMediaEntry(ctx: E2eeMediaContext): CacheEntry | null {
  return resolvedMediaCache.get(getCacheKey(ctx)) ?? null;
}

export function evictDecryptedMediaCache(
  messageId?: string | null,
  mediaUrl?: string | null
): void {
  if (!messageId && !mediaUrl) return;
  for (const [key, entry] of Array.from(resolvedMediaCache.entries())) {
    const matchesId = Boolean(messageId) && key.startsWith(`${messageId}::`);
    const matchesUrl = Boolean(mediaUrl) && key.endsWith(`::${mediaUrl}`);
    if (matchesId || matchesUrl) {
      try {
        if (entry.url.startsWith('blob:')) {
          URL.revokeObjectURL(entry.url);
        }
      } catch {
        // ignore revoke errors
      }
      resolvedMediaCache.delete(key);
    }
  }
}

/**
 * Fetches and (if needed) decrypts a media attachment into a cached Blob + Object URL.
 * Safe `data:image/` URLs are returned immediately without network calls.
 */
export async function resolveDecryptedMedia(
  ctx: E2eeMediaContext
): Promise<ResolvedMediaResult> {
  const rawUrl = ctx.mediaUrl?.trim();
  if (!rawUrl) {
    return { status: 'error' };
  }

  if (isSafeImageDataUrl(rawUrl)) {
    return { status: 'ready', url: rawUrl, mime: 'image/jpeg', wasEncrypted: false };
  }

  if (!isSafeMediaUrl(rawUrl)) {
    return { status: 'error' };
  }

  const cacheKey = getCacheKey(ctx);
  const cached = resolvedMediaCache.get(cacheKey);
  if (cached) {
    return {
      status: 'ready',
      url: cached.url,
      blob: cached.blob,
      mime: cached.mime,
      wasEncrypted: cached.wasEncrypted,
    };
  }

  const inflightKey = `${cacheKey}::${ctx.syncedKeyB64 ? 'synced' : 'derived'}`;
  const existingPromise = inFlightRequests.get(inflightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<ResolvedMediaResult> => {
    try {
      const response = await fetch(rawUrl);
      if (!response.ok) {
        return { status: 'error' };
      }

      const rawBytes = new Uint8Array(await response.arrayBuffer());
      const decrypted = await decryptBytesWithKeys(rawBytes, {
        conversationId: ctx.conversationId,
        memberUids: ctx.memberUids,
        convKind: ctx.convKind,
        syncedKeyB64: ctx.syncedKeyB64,
      });

      if (decrypted.failed) {
        return { status: 'encrypted_unavailable', wasEncrypted: true };
      }

      const headerContentType = response.headers.get('content-type')?.split(';')[0]?.trim();
      const safeHeaderMime =
        headerContentType && headerContentType !== 'application/octet-stream'
          ? headerContentType
          : undefined;

      const mime = inferMimeType(
        ctx.mediaName,
        decrypted.bytes,
        ctx.fallbackMime || safeHeaderMime || 'application/octet-stream'
      );

      const copy = new Uint8Array(decrypted.bytes.byteLength);
      copy.set(decrypted.bytes);
      const blob = new Blob([copy], { type: mime });
      const objectUrl = URL.createObjectURL(blob);

      resolvedMediaCache.set(cacheKey, {
        url: objectUrl,
        blob,
        mime,
        wasEncrypted: decrypted.wasEncrypted,
      });

      return {
        status: 'ready',
        url: objectUrl,
        blob,
        mime,
        wasEncrypted: decrypted.wasEncrypted,
      };
    } catch {
      return { status: 'error' };
    } finally {
      inFlightRequests.delete(inflightKey);
    }
  })();

  inFlightRequests.set(inflightKey, task);
  return task;
}

export function triggerObjectUrlDownload(objectUrl: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function openObjectUrlInNewTab(objectUrl: string): void {
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

/**
 * Fetches, decrypts (if `.enc` magic header is present), builds a real MIME Blob,
 * and either downloads with the true filename or opens in a new browser tab.
 */
export async function downloadOrOpenAttachment(
  ctx: E2eeMediaContext,
  mode: 'download' | 'open',
  fallbackFileName = 'document.pdf'
): Promise<{ ok: boolean; reason?: 'encrypted_unavailable' | 'error' }> {
  const result = await resolveDecryptedMedia({
    ...ctx,
    fallbackMime: ctx.fallbackMime || 'application/octet-stream',
  });

  if (result.status !== 'ready' || !result.url) {
    return {
      ok: false,
      reason: result.status === 'encrypted_unavailable' ? 'encrypted_unavailable' : 'error',
    };
  }

  const downloadName = getCleanDownloadFileName(ctx.mediaName, fallbackFileName);

  if (mode === 'open') {
    openObjectUrlInNewTab(result.url);
  } else {
    triggerObjectUrlDownload(result.url, downloadName);
  }
  return { ok: true };
}
