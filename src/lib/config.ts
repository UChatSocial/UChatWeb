/**
 * UChat Web external service endpoints.
 * Supabase handles PostgreSQL, RPCs, QR auth, and Realtime sync.
 * Cloudflare R2 Media Gateway handles all media/file uploads & downloads ($0 egress).
 * No R2 access keys or secret keys are ever stored in the frontend — the Worker
 * authenticates requests using the active `x-uchat-token` session header.
 */

export const DEFAULT_MEDIA_API_URL = 'https://uchat.verify-uchat.workers.dev';

const RAW_MEDIA_API_URL =
  (import.meta.env.VITE_MEDIA_API_URL as string | undefined) ?? DEFAULT_MEDIA_API_URL;

export const MEDIA_API_URL =
  (RAW_MEDIA_API_URL.trim() || DEFAULT_MEDIA_API_URL).replace(/\/+$/, '');

export const R2_PUBLIC_BASE_URL =
  'https://pub-f33478ec779b456cbd780fe9c42e33a4.r2.dev/';

export const LEGACY_SUPABASE_STORAGE_MARKER = '/storage/v1/object/public/uchat-media/';

export const PROTECTED_STORAGE_PREFIXES = [
  'releases/',
  'avatars/',
  'channels/',
  'channel_posts/',
] as const;
