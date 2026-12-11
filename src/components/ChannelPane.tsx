import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Image as ImageIcon,
  Loader2,
  Plus,
  Radio,
  Send,
} from 'lucide-react';
import type { Channel, ChannelPost } from '../types/uchat';
import { formatDateDivider, formatMessageTime, isSafeMediaUrl } from '../lib/utils';
import { Avatar } from './Avatar';
import { RichText } from './RichText';

interface ChannelPaneProps {
  channel: Channel;
  posts: ChannelPost[];
  loading: boolean;
  isFollowed: boolean;
  isOwner: boolean;
  onToggleFollow: (channel: Channel) => Promise<void>;
  onPublishPost: (channelId: string, text: string, imageFile?: File | null) => Promise<void>;
  onBackMobile: () => void;
}

export const ChannelPane: React.FC<ChannelPaneProps> = ({
  channel,
  posts,
  loading,
  isFollowed,
  isOwner,
  onToggleFollow,
  onPublishPost,
  onBackMobile,
}) => {
  const [postText, setPostText] = useState('');
  const [posting, setPosting] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postText.trim() && !selectedFile) return;
    setPosting(true);
    try {
      await onPublishPost(channel.id, postText.trim(), selectedFile);
      setPostText('');
      setSelectedFile(null);
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#DCE6E0] bg-white px-4 dark:border-[#192A21] dark:bg-[#0D1612]">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to channels"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#4E6B5A] hover:bg-[#EBF4EE] hover:text-[#0D2016] md:hidden dark:text-[#9AB5A4] dark:hover:bg-[#17281F] dark:hover:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <Avatar src={channel.avatar_url} name={channel.name} seed={channel.id} size="md" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#0D2016] dark:text-white">{channel.name}</h2>
            <p className="truncate text-xs text-[#547060] dark:text-[#84A190]">
              {channel.description || 'Broadcast channel'}
              {typeof channel.follower_count === 'number'
                ? ` · ${channel.follower_count} followers`
                : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onToggleFollow(channel)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            isFollowed
              ? 'border border-[#D1E2D7] bg-[#F2F8F4] text-[#1D4A30] hover:bg-[#E5F2EA] dark:border-[#243C2E] dark:bg-[#122219] dark:text-[#B8D2C2] dark:hover:bg-[#1A2F23]'
              : 'bg-[#25D366] text-[#071A0F] hover:bg-[#20BD5A]'
          }`}
        >
          {isFollowed ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#118746] dark:text-[#25D366]" />
              <span>Following</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              <span>Follow</span>
            </>
          )}
        </button>
      </header>

      <div className="uchat-canvas-bg flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        {loading && posts.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#118746] dark:text-[#25D366]" />
          </div>
        ) : posts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <Radio className="h-9 w-9 text-[#118746]/60 dark:text-[#25D366]/60" />
            <p className="mt-3 text-sm font-medium text-[#1D3527] dark:text-[#D6E6DC]">No updates in {channel.name} yet</p>
            <p className="mt-1 text-xs text-[#547060] dark:text-[#7D9A88]">
              {isOwner
                ? 'Publish your first update below to broadcast to followers.'
                : 'Updates posted to this channel will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col gap-4">
            {posts.map((post, idx) => {
              const currDate = formatDateDivider(post.created_at);
              const prevDate = idx > 0 ? formatDateDivider(posts[idx - 1].created_at) : null;
              return (
                <React.Fragment key={post.id}>
                  {currDate !== prevDate && (
                    <div className="flex justify-center">
                      <span className="rounded-lg border border-[#D4E2DA] bg-white/95 px-3 py-1 text-[11px] font-medium text-[#4E6B5A] shadow-2xs dark:border-[#1B2D22] dark:bg-[#0D1712]/90 dark:text-[#8DAA99]">
                        {currDate}
                      </span>
                    </div>
                  )}
                  <article className="rounded-2xl border border-[#DCE6E0] bg-white p-4 shadow-xs dark:border-[#1B2D22] dark:bg-[#121F18]">
                    {isSafeMediaUrl(post.media_url) && (
                      <img
                        src={post.media_url!}
                        alt="Channel update media"
                        referrerPolicy="no-referrer"
                        className="mb-3 max-h-96 w-full rounded-xl object-cover"
                      />
                    )}
                    {post.text && (
                      <div className="break-words text-sm leading-relaxed text-[#0D2016] dark:text-[#E7F2EB]">
                        <RichText text={post.text} />
                      </div>
                    )}
                    <div className="mt-2.5 flex items-center justify-end gap-2 font-mono text-[11px] text-[#5B7566] tabular-nums dark:text-[#83A18F]">
                      {typeof post.views_count === 'number' && (
                        <span>{post.views_count} views ·</span>
                      )}
                      <span>{formatMessageTime(post.created_at)}</span>
                    </div>
                  </article>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      {isOwner ? (
        <form
          onSubmit={handlePublish}
          className="flex shrink-0 items-center gap-2.5 border-t border-[#DCE6E0] bg-white px-4 py-3 dark:border-[#192A21] dark:bg-[#0D1612]"
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            title="Attach image"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
              selectedFile
                ? 'bg-[#DCF5E5] text-[#0E7A3E] dark:bg-[#173222] dark:text-[#25D366]'
                : 'text-[#547060] hover:bg-[#EEF4F0] hover:text-[#0D2016] dark:text-[#8DAA99] dark:hover:bg-[#16271E] dark:hover:text-white'
            }`}
          >
            <ImageIcon className="h-5 w-5" />
          </button>
          <input
            type="text"
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
            placeholder={
              selectedFile
                ? `Add caption for ${selectedFile.name}…`
                : 'Broadcast an update to followers…'
            }
            className="flex-1 rounded-xl border border-[#D4E2DA] bg-[#F5F9F6] px-4 py-2.5 text-sm text-[#0D2016] placeholder-[#6B8576] focus:border-[#118746]/60 focus:bg-white focus:outline-none dark:border-[#1E3226] dark:bg-[#121F18] dark:text-white dark:placeholder-[#648170] dark:focus:border-[#25D366]/60 dark:focus:bg-[#121F18]"
          />
          <button
            type="submit"
            disabled={posting || (!postText.trim() && !selectedFile)}
            className="flex h-10 items-center gap-2 rounded-xl bg-[#25D366] px-4 text-xs font-semibold text-[#061A0E] hover:bg-[#20BD5A] disabled:opacity-40"
          >
            {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>Post</span>
          </button>
        </form>
      ) : (
        <div className="shrink-0 border-t border-[#DCE6E0] bg-white px-4 py-3 text-center text-xs text-[#547060] dark:border-[#192A21] dark:bg-[#0D1612] dark:text-[#7B9786]">
          Only channel admins can post updates in {channel.name}.
        </div>
      )}
    </div>
  );
};
