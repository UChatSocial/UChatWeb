import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Loader2,
  LogOut,
  Moon,
  Search,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { Conversation, Message, Profile, SessionUser } from '../types/uchat';
import type { ThemeMode } from '../hooks/useTheme';
import * as api from '../lib/supabaseApi';
import {
  getConversationAvatar,
  getConversationDisplayName,
  getPeerUid,
  isOfficialRestrictedAccount,
  isServiceAccount,
  isVerifiedAccount,
} from '../lib/utils';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

/* =========================================
   1. New Chat / New Group Modal
   ========================================= */

interface NewChatModalProps {
  myUserId: string;
  onClose: () => void;
  onStartDirect: (profile: Profile) => Promise<void>;
  onCreateGroup: (title: string, members: Profile[]) => Promise<void>;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  myUserId,
  onClose,
  onStartDirect,
  onCreateGroup,
}) => {
  const [tab, setTab] = useState<'direct' | 'group'>('direct');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<Profile[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 1) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const found = await api.searchProfilesByUsername(trimmed);
        setResults(found.filter((p) => p.id !== myUserId));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setLoading(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [myUserId, query]);

  const toggleMember = (profile: Profile) => {
    setSelectedMembers((prev) =>
      prev.some((p) => p.id === profile.id)
        ? prev.filter((p) => p.id !== profile.id)
        : [...prev, profile]
    );
  };

  const handleGroupSubmit = async () => {
    if (!groupTitle.trim() || selectedMembers.length === 0) return;
    setSubmitting(true);
    try {
      await onCreateGroup(groupTitle.trim(), selectedMembers);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create group.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs dark:bg-black/70"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#DCE6E0] bg-white shadow-2xl dark:border-[#1E3327] dark:bg-[#0D1712]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E4ECE7] px-5 py-4 dark:border-[#192B21]">
          <h3 className="text-base font-semibold text-[#0D2016] dark:text-white">New Conversation</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#17281F] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex gap-1.5 border-b border-[#E4ECE7] px-5 py-3 dark:border-[#192B21]">
          <button
            type="button"
            onClick={() => setTab('direct')}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${
              tab === 'direct'
                ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#173222] dark:text-[#25D366]'
                : 'text-[#547060] hover:bg-[#F1F6F3] hover:text-[#0D2016] dark:text-[#88A594] dark:hover:bg-[#13221A] dark:hover:text-white'
            }`}
          >
            Direct Chat
          </button>
          <button
            type="button"
            onClick={() => setTab('group')}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${
              tab === 'group'
                ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#173222] dark:text-[#25D366]'
                : 'text-[#547060] hover:bg-[#F1F6F3] hover:text-[#0D2016] dark:text-[#88A594] dark:hover:bg-[#13221A] dark:hover:text-white'
            }`}
          >
            New Group
          </button>
        </div>

        <div className="space-y-3 p-5 pb-3">
          {tab === 'group' && (
            <input
              type="text"
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              placeholder="Group name"
              className="w-full rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2.5 text-sm text-[#0D2016] placeholder-[#6B8576] focus:border-[#118746] focus:bg-white focus:outline-none dark:border-[#203529] dark:bg-[#09120D] dark:text-white dark:placeholder-[#5E7A69] dark:focus:border-[#25D366] dark:focus:bg-[#09120D]"
            />
          )}

          {tab === 'group' && selectedMembers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedMembers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleMember(m)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#118746]/30 bg-[#E6F6EC] px-2.5 py-1 text-xs text-[#0D2016] dark:border-[#25D366]/35 dark:bg-[#112A1C] dark:text-[#D5F5E1]"
                >
                  <span>{m.display_name || `@${m.username}`}</span>
                  <X className="h-3 w-3 text-[#118746] dark:text-[#25D366]" />
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2.5 rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2.5 focus-within:border-[#118746] focus-within:bg-white dark:border-[#203529] dark:bg-[#09120D] dark:focus-within:border-[#25D366] dark:focus-within:bg-[#09120D]">
            <Search className="h-4 w-4 text-[#5C7968] dark:text-[#6B8876]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by @username or name…"
              className="flex-1 bg-transparent text-sm text-[#0D2016] placeholder-[#6B8576] focus:outline-none dark:text-white dark:placeholder-[#5E7A69]"
            />
            {loading && <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />}
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {!query.trim() ? (
            <p className="px-2 py-8 text-center text-xs text-[#5B7566] dark:text-[#6B8876]">
              Type a UChat @username to find discoverable contacts.
            </p>
          ) : results.length === 0 && !loading ? (
            <p className="px-2 py-8 text-center text-xs text-[#5B7566] dark:text-[#6B8876]">
              No discoverable users matched “{query}”.
            </p>
          ) : (
            <div className="space-y-1">
              {results.map((p) => {
                const selected = selectedMembers.some((m) => m.id === p.id);
                const pName = p.display_name || p.username || 'UChat User';
                const pIsService = isServiceAccount(p, p.id, pName);
                const pIsVerified = isVerifiedAccount(p, p.id, pName);
                const pIsOfficial = isOfficialRestrictedAccount(p, p.id, pName);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      if (tab === 'group') {
                        toggleMember(p);
                      } else {
                        setSubmitting(true);
                        try {
                          await onStartDirect(p);
                          onClose();
                        } finally {
                          setSubmitting(false);
                        }
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-[#E6F5EC] dark:bg-[#132C1E]'
                        : 'hover:bg-[#F3F8F5] dark:hover:bg-[#13221A]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        src={p.avatar_url}
                        name={pName}
                        seed={p.id}
                        size="sm"
                        isServiceAccount={pIsService}
                        online={!pIsOfficial ? p.online : undefined}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-sm font-medium text-[#0D2016] dark:text-white">
                            {pName}
                          </span>
                          {pIsVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
                        </div>
                        {p.username && !pIsService && (
                          <div className="truncate font-mono text-xs text-[#547060] dark:text-[#7E9C8B]">
                            @{p.username}
                          </div>
                        )}
                      </div>
                    </div>
                    {tab === 'group' && (
                      <div
                        className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                          selected
                            ? 'border-[#25D366] bg-[#25D366] text-[#061A0E]'
                            : 'border-[#C5D6CC] dark:border-[#2A4234]'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {tab === 'group' && (
          <div className="border-t border-[#E4ECE7] p-4 dark:border-[#192B21]">
            <button
              type="button"
              disabled={submitting || !groupTitle.trim() || selectedMembers.length === 0}
              onClick={handleGroupSubmit}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] py-2.5 text-sm font-semibold text-[#061A0E] hover:bg-[#20BD5A] disabled:opacity-40"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
              <span>Create Group ({selectedMembers.length})</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/* =========================================
   2. Create Channel Modal
   ========================================= */

interface CreateChannelModalProps {
  onClose: () => void;
  onCreate: (name: string, description: string) => Promise<void>;
}

export const CreateChannelModal: React.FC<CreateChannelModalProps> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onCreate(name.trim(), description.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs dark:bg-black/70"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[#DCE6E0] bg-white p-6 shadow-2xl dark:border-[#1E3327] dark:bg-[#0D1712]"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#0D2016] dark:text-white">Create Channel</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#17281F] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#355142] dark:text-[#B0C8B9]">Channel name</label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Product Announcements"
              className="w-full rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2.5 text-sm text-[#0D2016] placeholder-[#6B8576] focus:border-[#118746] focus:bg-white focus:outline-none dark:border-[#203529] dark:bg-[#09120D] dark:text-white dark:placeholder-[#5E7A69] dark:focus:border-[#25D366] dark:focus:bg-[#09120D]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#355142] dark:text-[#B0C8B9]">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this channel about?"
              className="w-full resize-none rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2.5 text-sm text-[#0D2016] placeholder-[#6B8576] focus:border-[#118746] focus:bg-white focus:outline-none dark:border-[#203529] dark:bg-[#09120D] dark:text-white dark:placeholder-[#5E7A69] dark:focus:border-[#25D366] dark:focus:bg-[#09120D]"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#D4E2DA] px-4 py-2 text-xs font-medium text-[#355142] hover:bg-[#F2F7F4] dark:border-[#1F3428] dark:text-[#B5CCBE] dark:hover:bg-[#14231B]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-semibold text-[#061A0E] hover:bg-[#20BD5A] disabled:opacity-40"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Create</span>
          </button>
        </div>
      </form>
    </div>
  );
};

/* =========================================
   3. Forward Message Modal
   ========================================= */

interface ForwardModalProps {
  message: Message;
  conversations: Conversation[];
  myUserId: string;
  profilesById: Record<string, Profile>;
  onClose: () => void;
  onForwardTo: (targetConversation: Conversation, message: Message) => Promise<void>;
}

export const ForwardModal: React.FC<ForwardModalProps> = ({
  message,
  conversations,
  myUserId,
  profilesById,
  onClose,
  onForwardTo,
}) => {
  const [sendingTo, setSendingTo] = useState<string | null>(null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs dark:bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[75vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#DCE6E0] bg-white shadow-2xl dark:border-[#1E3327] dark:bg-[#0D1712]"
      >
        <div className="flex items-center justify-between border-b border-[#E4ECE7] px-5 py-4 dark:border-[#192B21]">
          <h3 className="text-base font-semibold text-[#0D2016] dark:text-white">Forward message to…</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#17281F] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {conversations
            .filter((conv) => {
              if (conv.kind !== 'direct') return true;
              const peerUid = getPeerUid(conv, myUserId);
              if (!peerUid || peerUid === myUserId) return true;
              const peerProfile = profilesById[peerUid];
              const name = getConversationDisplayName(conv, myUserId, profilesById);
              return !isOfficialRestrictedAccount(
                peerProfile,
                peerUid,
                name,
                conv.member_usernames?.[peerUid]
              );
            })
            .map((conv) => {
              const name = getConversationDisplayName(conv, myUserId, profilesById);
              const avatar = getConversationAvatar(conv, myUserId, profilesById);
              const peerUid = getPeerUid(conv, myUserId);
              const peerProfile = peerUid ? profilesById[peerUid] : undefined;
              const isPeerService =
                conv.kind === 'direct' && isServiceAccount(peerProfile, peerUid, name);
              const isPeerVerified =
                conv.kind === 'direct' &&
                isVerifiedAccount(
                  peerProfile,
                  peerUid,
                  name,
                  peerUid ? conv.member_usernames?.[peerUid] : null
                );
              return (
                <button
                  key={conv.id}
                  type="button"
                  disabled={sendingTo !== null}
                  onClick={async () => {
                    setSendingTo(conv.id);
                    try {
                      await onForwardTo(conv, message);
                      onClose();
                    } finally {
                      setSendingTo(null);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-[#F3F8F5] dark:hover:bg-[#14241B]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      src={avatar}
                      name={name}
                      seed={conv.id}
                      size="sm"
                      isServiceAccount={isPeerService}
                    />
                    <div className="flex min-w-0 items-center gap-1">
                      <span className="truncate text-sm font-medium text-[#0D2016] dark:text-white">
                        {name}
                      </span>
                      {isPeerVerified && <VerifiedBadge className="h-3.5 w-3.5" />}
                    </div>
                  </div>
                  {sendingTo === conv.id && (
                    <Loader2 className="h-4 w-4 animate-spin text-[#118746] dark:text-[#25D366]" />
                  )}
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
};

/* =========================================
   4. Profile & Settings Modal (No backup/restore)
   ========================================= */

interface SettingsModalProps {
  sessionUser: SessionUser;
  profile: Profile | null;
  theme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  onClose: () => void;
  onUpdateProfile: (
    patch: Partial<Pick<Profile, 'display_name' | 'about' | 'avatar_url' | 'read_receipts' | 'discoverable'>>
  ) => Promise<void>;
  onSignOut: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  sessionUser,
  profile,
  theme,
  onSetTheme,
  onClose,
  onUpdateProfile,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(
    profile?.display_name || sessionUser.display_name || ''
  );
  const [about, setAbout] = useState(profile?.about || '');
  const [readReceipts, setReadReceipts] = useState(profile?.read_receipts ?? true);
  const [discoverable, setDiscoverable] = useState(profile?.discoverable ?? true);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'denied'
  );
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const { publicUrl } = await api.uploadMedia(sessionUser.user_id, 'avatars', file, file.name);
      await onUpdateProfile({ avatar_url: publicUrl });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateProfile({
        display_name: displayName.trim() || sessionUser.username,
        about: about.trim(),
        read_receipts: readReceipts,
        discoverable,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const requestNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs dark:bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#DCE6E0] bg-white shadow-2xl dark:border-[#1E3327] dark:bg-[#0D1712]"
      >
        <div className="flex items-center justify-between border-b border-[#E4ECE7] px-5 py-4 dark:border-[#192B21]">
          <h3 className="text-base font-semibold text-[#0D2016] dark:text-white">Profile &amp; Settings</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:bg-[#17281F] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-5">
          {/* Avatar */}
          <div className="flex items-center gap-4">
            <div className="relative">
              <Avatar
                src={profile?.avatar_url ?? sessionUser.avatar_url}
                name={displayName || sessionUser.username}
                seed={sessionUser.user_id}
                size="lg"
              />
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileRef.current?.click()}
                className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366] text-[#061A0E] shadow-md hover:bg-[#20BD5A]"
                title="Change profile photo"
              >
                {uploadingAvatar ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarUpload}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-[#0D2016] dark:text-white">
                  {displayName || sessionUser.display_name}
                </span>
                {isVerifiedAccount(
                  profile,
                  sessionUser.user_id,
                  displayName || sessionUser.display_name,
                  profile?.username || sessionUser.username
                ) && <VerifiedBadge className="h-4 w-4" />}
              </div>
              <div className="truncate font-mono text-xs text-[#118746] dark:text-[#25D366]">
                @{profile?.username || sessionUser.username}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#355142] dark:text-[#A9C2B3]">Display name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2 text-sm text-[#0D2016] focus:border-[#118746] focus:bg-white focus:outline-none dark:border-[#203529] dark:bg-[#09120D] dark:text-white dark:focus:border-[#25D366] dark:focus:bg-[#09120D]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#355142] dark:text-[#A9C2B3]">About</label>
            <input
              type="text"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="Available on UChat"
              className="w-full rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-3.5 py-2 text-sm text-[#0D2016] placeholder-[#6B8576] focus:border-[#118746] focus:bg-white focus:outline-none dark:border-[#203529] dark:bg-[#09120D] dark:text-white dark:placeholder-[#5B7565] dark:focus:border-[#25D366] dark:focus:bg-[#09120D]"
            />
          </div>

          {/* Appearance Selector */}
          <div className="flex items-center justify-between border-t border-[#E4ECE7] pt-3 dark:border-[#192B21]">
            <span className="text-xs font-medium text-[#1D3527] dark:text-[#D3E5DA]">Appearance</span>
            <div className="flex items-center gap-1 rounded-lg bg-[#EFF5F1] p-1 dark:bg-[#09120D]">
              <button
                type="button"
                onClick={() => onSetTheme('light')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  theme === 'light'
                    ? 'bg-white text-[#0D2016] shadow-xs dark:bg-[#173222] dark:text-[#25D366]'
                    : 'text-[#547060] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:text-white'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => onSetTheme('dark')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  theme === 'dark'
                    ? 'bg-[#173222] text-[#25D366] shadow-xs'
                    : 'text-[#547060] hover:text-[#0D2016] dark:text-[#84A190] dark:hover:text-white'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          {/* Privacy & Notifications Toggles */}
          <div className="space-y-2.5 border-t border-[#E4ECE7] pt-3 dark:border-[#192B21]">
            <label className="flex items-center justify-between text-xs text-[#1D3527] dark:text-[#D3E5DA]">
              <span>Send read receipts</span>
              <input
                type="checkbox"
                checked={readReceipts}
                onChange={(e) => setReadReceipts(e.target.checked)}
                className="h-4 w-4 accent-[#118746] dark:accent-[#25D366]"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-[#1D3527] dark:text-[#D3E5DA]">
              <span>Discoverable by @username</span>
              <input
                type="checkbox"
                checked={discoverable}
                onChange={(e) => setDiscoverable(e.target.checked)}
                className="h-4 w-4 accent-[#118746] dark:accent-[#25D366]"
              />
            </label>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2 text-xs text-[#1D3527] dark:text-[#D3E5DA]">
                <Bell className="h-3.5 w-3.5 text-[#118746] dark:text-[#25D366]" />
                <span>Desktop notifications</span>
              </div>
              {notifPermission === 'granted' ? (
                <span className="text-xs font-medium text-[#118746] dark:text-[#25D366]">Enabled</span>
              ) : (
                <button
                  type="button"
                  onClick={requestNotifications}
                  className="rounded-lg border border-[#D4E2DA] bg-[#F4F8F5] px-2.5 py-1 text-xs font-medium text-[#1D3527] hover:border-[#118746]/50 dark:border-[#233A2D] dark:bg-[#122219] dark:text-[#D6E6DC] dark:hover:border-[#25D366]/50"
                >
                  Enable
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#E4ECE7] pt-4 dark:border-[#192B21]">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log out</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-5 py-2 text-xs font-semibold text-[#061A0E] hover:bg-[#20BD5A] disabled:opacity-40"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
