import type { RealtimeTableEvent } from '../types/uchat';
import { getSessionToken, isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabaseApi';

type EventListener = (event: RealtimeTableEvent) => void;
type StatusListener = (connected: boolean) => void;

const TOPIC = 'realtime:uchat-sync';

const WATCHED_TABLES = [
  'messages',
  'conversations',
  'chat_prefs',
  'profiles',
  'calls',
  'call_ice_candidates',
  'channels',
  'channel_posts',
  'followed_channels',
  'history_sync_batches',
];

class UChatRealtimeClient {
  private ws: WebSocket | null = null;
  private refCounter = 1;
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private intentionalClose = false;
  private joined = false;
  private listeners = new Set<EventListener>();
  private statusListeners = new Set<StatusListener>();

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.joined;
  }

  public onEvent(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.isConnected());
    return () => this.statusListeners.delete(listener);
  }

  private emitStatus(connected: boolean): void {
    for (const cb of this.statusListeners) {
      try {
        cb(connected);
      } catch {
        // ignore listener errors
      }
    }
  }

  private emitEvent(evt: RealtimeTableEvent): void {
    for (const cb of this.listeners) {
      try {
        cb(evt);
      } catch {
        // ignore listener errors
      }
    }
  }

  private nextRef(): string {
    this.refCounter += 1;
    return String(this.refCounter);
  }

  public connect(): void {
    if (!isSupabaseConfigured()) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.intentionalClose = false;
    this.joined = false;

    const wsBase = SUPABASE_URL.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_ANON_KEY)}&vsn=1.0.0`;

    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.joinChannel();
        this.startHeartbeat();
      };

      socket.onmessage = (msg) => {
        this.handleMessage(msg.data);
      };

      socket.onerror = () => {
        // onclose handles reconnection
      };

      socket.onclose = () => {
        this.stopHeartbeat();
        this.joined = false;
        this.ws = null;
        this.emitStatus(false);

        if (!this.intentionalClose) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  public disconnect(): void {
    this.intentionalClose = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.joined = false;
    this.emitStatus(false);
  }

  private joinChannel(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const joinPayload = {
      topic: TOPIC,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { ack: false, self: false },
          presence: { key: '' },
          postgres_changes: WATCHED_TABLES.map((table) => ({
            event: '*',
            schema: 'public',
            table,
          })),
        },
        access_token: SUPABASE_ANON_KEY,
        uchat_token: getSessionToken() ?? undefined,
      },
      ref: this.nextRef(),
    };

    this.ws.send(JSON.stringify(joinPayload));
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            topic: 'phoenix',
            event: 'heartbeat',
            payload: {},
            ref: this.nextRef(),
          })
        );
      }
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(15000, 1000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalClose) {
        this.connect();
      }
    }, delay);
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let parsed: {
      topic?: string;
      event?: string;
      payload?: Record<string, unknown>;
    };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    if (parsed.topic !== TOPIC) return;

    if (parsed.event === 'phx_reply') {
      const status = (parsed.payload as { status?: string } | undefined)?.status;
      if (status === 'ok' && !this.joined) {
        this.joined = true;
        this.emitStatus(true);
      }
      return;
    }

    if (parsed.event === 'postgres_changes') {
      const data = (parsed.payload?.data as Record<string, unknown> | undefined) ?? parsed.payload;
      if (data && typeof data.table === 'string') {
        this.emitEvent({
          source: 'postgres_changes',
          table: data.table,
          eventType: typeof data.type === 'string' ? data.type : undefined,
          record: (data.record as Record<string, unknown> | undefined) ?? undefined,
          oldRecord: (data.old_record as Record<string, unknown> | undefined) ?? undefined,
        });
      }
      return;
    }

    if (parsed.event === 'broadcast') {
      const eventName = parsed.payload?.event;
      const inner = (parsed.payload?.payload as Record<string, unknown> | undefined) ?? {};
      if (eventName === 'table_changed') {
        const table = typeof inner.table === 'string' ? inner.table : 'all';
        this.emitEvent({
          source: 'broadcast',
          table,
          payload: inner,
        });
      }
    }
  }

  /**
   * Broadcasts `table_changed` on `realtime:uchat-sync` after writes so UChat Android
   * receives messages, typing updates, and WebRTC call signals instantly.
   */
  public broadcastTableChanged(table: string, extra: Record<string, unknown> = {}): void {
    const payload = {
      table,
      ...extra,
      ts: Date.now(),
    };

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            topic: TOPIC,
            event: 'broadcast',
            payload: {
              type: 'broadcast',
              event: 'table_changed',
              payload,
            },
            ref: this.nextRef(),
          })
        );
        return;
      } catch {
        // fall through to HTTP broadcast
      }
    }

    // Fallback HTTP broadcast if socket is reconnecting
    if (isSupabaseConfigured()) {
      fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [
            {
              topic: 'uchat-sync',
              event: 'table_changed',
              payload,
            },
          ],
        }),
      }).catch(() => {});
    }
  }
}

export const uchatRealtime = new UChatRealtimeClient();
