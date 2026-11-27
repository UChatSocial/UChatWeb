import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SessionUser } from '../types/uchat';

interface EncryptedSessionRecord {
  id: 'active';
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  updatedAt: number;
}

interface SessionVaultDB extends DBSchema {
  keys: {
    key: 'primary';
    value: CryptoKey;
  };
  sessions: {
    key: 'active';
    value: EncryptedSessionRecord;
  };
}

const VAULT_DB_NAME = 'uchat-web-session-vault';
const VAULT_DB_VERSION = 1;

let vaultDbPromise: Promise<IDBPDatabase<SessionVaultDB>> | null = null;

function getVaultDb(): Promise<IDBPDatabase<SessionVaultDB>> {
  if (!vaultDbPromise) {
    vaultDbPromise = openDB<SessionVaultDB>(VAULT_DB_NAME, VAULT_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('keys')) {
          db.createObjectStore('keys');
        }
        if (!db.objectStoreNames.contains('sessions')) {
          db.createObjectStore('sessions');
        }
      },
    });
  }
  return vaultDbPromise;
}

async function getOrCreateCryptoKey(db: IDBPDatabase<SessionVaultDB>): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const existing = await db.get('keys', 'primary');
  if (existing) return existing;

  // Non-extractable AES-GCM key persisted safely in IndexedDB
  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  await db.put('keys', key, 'primary');
  return key;
}

export async function savePersistedSession(user: SessionUser): Promise<void> {
  try {
    const db = await getVaultDb();
    const key = await getOrCreateCryptoKey(db);
    if (!key) return;

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(user));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );

    await db.put(
      'sessions',
      {
        id: 'active',
        iv,
        ciphertext,
        updatedAt: Date.now(),
      },
      'active'
    );
  } catch {
    // Graceful no-op if IndexedDB or Web Crypto is unavailable
  }
}

export async function loadPersistedSession(): Promise<SessionUser | null> {
  try {
    const db = await getVaultDb();
    const [key, record] = await Promise.all([
      db.get('keys', 'primary'),
      db.get('sessions', 'active'),
    ]);
    if (!key || !record || !record.iv || !record.ciphertext) return null;

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
      key,
      record.ciphertext
    );
    const json = new TextDecoder().decode(decrypted);
    const parsed = JSON.parse(json) as Partial<SessionUser>;

    if (!parsed || typeof parsed.user_id !== 'string' || typeof parsed.session_token !== 'string') {
      return null;
    }

    return {
      user_id: parsed.user_id,
      username: parsed.username ?? '',
      display_name: parsed.display_name ?? parsed.username ?? 'UChat User',
      avatar_url: parsed.avatar_url ?? null,
      session_token: parsed.session_token,
      session_id: parsed.session_id ?? '',
    };
  } catch {
    return null;
  }
}

export async function clearPersistedSession(): Promise<void> {
  try {
    const db = await getVaultDb();
    await db.delete('sessions', 'active');
  } catch {
    // Ignore cleanup errors
  }
}
