export interface SessionUser {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  session_token: string;
  session_id: string;
}

export interface QrSession {
  qr_code: string;
  pairing_code: string;
  poll_secret: string;
  device_name: string;
  platform: string;
  expires_at: string;
}

export interface QrClaimResult {
  status: 'pending' | 'approved' | 'expired' | 'rejected' | string;
  user_id?: string;
  username?: string;
  display_name?: string;
  avatar_url?: string | null;
  session_token?: string;
  session_id?: string;
}

export interface Profile {
  id: string;
  username: string | null;
  username_lower: string | null;
  display_name: string | null;
  about: string | null;
  avatar_url: string | null;
  online: boolean;
  last_seen: string | null;
  read_receipts: boolean;
  discoverable: boolean;
  is_admin?: boolean;
  is_affiliate?: boolean;
  is_service_account?: boolean;
  is_verified?: boolean;
  no_replies_allowed?: boolean;
  disable_replies?: boolean;
}

export interface IncomingMessageSummary {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name?: string | null;
  message_type?: MessageType | string;
  text?: string | null;
  media_name?: string | null;
  media_url?: string | null;
  read_by?: string[] | null;
  delivered_to?: string[] | null;
  deleted?: boolean;
  is_deleted?: boolean;
  deleted_for?: string[] | null;
  hidden_for?: string[] | null;
  deleted_for_uids?: string[] | null;
  deleted_at?: string | null;
  view_once?: boolean;
  is_view_once?: boolean;
  private_view?: boolean;
  is_private_view?: boolean;
  opened?: boolean;
  is_opened?: boolean;
  viewed?: boolean;
  is_viewed?: boolean;
  view_once_opened?: boolean;
  private_view_opened?: boolean;
  opened_by?: string[] | null;
  viewed_by?: string[] | null;
  opened_at?: string | null;
  viewed_at?: string | null;
  media_type?: string | null;
  is_sticker?: boolean;
  is_gif?: boolean;
  created_at: string;
}

export type ConversationKind = 'direct' | 'group';

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'gif'
  | 'sticker'
  | 'private_image'
  | 'private_view'
  | 'view_once'
  | 'voice'
  | 'audio'
  | 'document'
  | 'file'
  | 'location'
  | 'contact';

export interface Conversation {
  id: string;
  kind: ConversationKind;
  member_uids: string[];
  admin_uids: string[];
  title: string | null;
  description: string | null;
  avatar_url: string | null;
  member_names: Record<string, string> | null;
  member_usernames: Record<string, string> | null;
  last_message_text: string | null;
  last_message_type: MessageType | string | null;
  last_message_sender_id: string | null;
  last_message_at: string | null;
  typing_uid: string | null;
  typing_at: string | null;
  created_by: string | null;
  updated_at?: string | null;
}

export interface ChatPref {
  owner_id: string;
  conversation_id: string;
  pinned: boolean;
  archived: boolean;
  muted: boolean;
  hidden: boolean;
  unread_count: number;
  cleared_at?: string | null;
  deleted_at?: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string | null;
  member_uids: string[];
  message_type: MessageType;
  text: string | null;
  media_url: string | null;
  media_name: string | null;
  media_duration_sec: number | null;
  waveform: number[] | null;
  reply_to_id: string | null;
  reply_to_text: string | null;
  reply_to_sender: string | null;
  forwarded: boolean;
  edited: boolean;
  deleted: boolean;
  is_deleted?: boolean;
  deleted_for?: string[] | null;
  hidden_for?: string[] | null;
  deleted_for_uids?: string[] | null;
  deleted_at?: string | null;
  view_once?: boolean;
  is_view_once?: boolean;
  private_view?: boolean;
  is_private_view?: boolean;
  opened?: boolean;
  is_opened?: boolean;
  viewed?: boolean;
  is_viewed?: boolean;
  view_once_opened?: boolean;
  private_view_opened?: boolean;
  opened_by?: string[] | null;
  viewed_by?: string[] | null;
  opened_at?: string | null;
  viewed_at?: string | null;
  media_type?: string | null;
  is_sticker?: boolean;
  is_gif?: boolean;
  delivered_to: string[];
  read_by: string[];
  starred_by: string[];
  reactions: Record<string, string[] | string> | null;
  created_at: string;
  updated_at: string | null;
  /** Client-only flags (never sent to DB) */
  _pending?: boolean;
  _failed?: boolean;
  _historySynced?: boolean;
}

export interface Channel {
  id: string;
  owner_id: string;
  name: string;
  handle?: string | null;
  description: string | null;
  avatar_url: string | null;
  follower_count?: number | null;
  verified?: boolean;
  created_at: string;
  updated_at?: string | null;
}

export interface ChannelPost {
  id: string;
  channel_id: string;
  author_id?: string | null;
  text: string | null;
  media_url: string | null;
  media_type?: string | null;
  reactions?: Record<string, number | string[]> | null;
  views_count?: number | null;
  created_at: string;
}

export interface FollowedChannel {
  user_id?: string;
  follower_id?: string;
  channel_id: string;
  muted?: boolean;
  created_at?: string;
}

export type CallType = 'audio' | 'video';
export type CallStatus =
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'ended'
  | 'rejected'
  | 'cancelled';

export interface CallRecord {
  id: string;
  caller_id: string;
  callee_id: string;
  participant_uids: string[];
  call_type: CallType;
  status: CallStatus;
  sdp_offer: string | null;
  sdp_answer: string | null;
  duration_sec: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface CallIceCandidate {
  id?: string;
  call_id: string;
  sender_id: string;
  candidate: string;
  sdp_mid?: string | null;
  sdp_m_line_index?: number | null;
  created_at?: string;
}

export type SidebarTab = 'chats' | 'channels';
export type ChatFilter = 'all' | 'unread' | 'groups' | 'pinned' | 'archived';

export interface RealtimeTableEvent {
  source: 'postgres_changes' | 'broadcast';
  table: string;
  eventType?: 'INSERT' | 'UPDATE' | 'DELETE' | string;
  record?: Record<string, unknown>;
  oldRecord?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

export interface HistorySyncBatchPayload {
  conversations?: Conversation[];
  messages?: Message[];
  e2ee_keys?: Record<string, string>;
  e2eeKeys?: Record<string, string>;
}

export interface HistorySyncBatch {
  id: string;
  batch_index?: number | null;
  total_batches?: number | null;
  payload: HistorySyncBatchPayload | string | null;
}
