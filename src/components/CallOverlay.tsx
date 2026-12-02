import React, { useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import type { ActiveCallState } from '../hooks/useWebRTC';
import type { Profile } from '../types/uchat';
import { formatDuration, isServiceAccount, isVerifiedAccount } from '../lib/utils';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface CallOverlayProps {
  activeCall: ActiveCallState;
  peerProfile?: Profile;
  onAccept: () => void;
  onEndOrDecline: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  activeCall,
  peerProfile,
  onAccept,
  onEndOrDecline,
  onToggleMute,
  onToggleCamera,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const { call, direction, localStream, remoteStream, isMuted, isCameraOff, elapsedSec, error } =
    activeCall;
  const peerName = peerProfile?.display_name || (peerProfile?.username ? `@${peerProfile.username}` : 'UChat User');
  const isPeerService = isServiceAccount(peerProfile, activeCall.peerId, peerName);
  const isPeerVerified = isVerifiedAccount(peerProfile, activeCall.peerId, peerName);
  const isIncomingRinging = direction === 'incoming' && call.status === 'ringing';
  const isVideo = call.call_type === 'video';

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  const statusText = error
    ? error
    : call.status === 'ringing'
    ? direction === 'incoming'
      ? `Incoming ${isVideo ? 'video' : 'voice'} call…`
      : 'Ringing…'
    : call.status === 'connecting'
    ? 'Connecting…'
    : call.status === 'connected'
    ? formatDuration(elapsedSec)
    : 'Ending call…';

  // Compact floating incoming call card so user isn't disoriented
  if (isIncomingRinging) {
    return (
      <div className="fixed top-5 right-5 z-50 w-80 rounded-2xl border border-[#25D366]/50 bg-white/95 p-5 shadow-2xl backdrop-blur-md dark:border-[#25D366]/40 dark:bg-[#0B1C13]/95">
        <div className="flex items-center gap-3.5">
          <Avatar
            src={peerProfile?.avatar_url}
            name={peerName}
            seed={activeCall.peerId}
            size="lg"
            isServiceAccount={isPeerService}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#118746] dark:text-[#25D366]">
              <PhoneIncoming className="h-3.5 w-3.5" />
              <span>Incoming {isVideo ? 'video' : 'voice'} call</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1">
              <h3 className="truncate text-base font-bold text-[#0D2016] dark:text-white">{peerName}</h3>
              {isPeerVerified && <VerifiedBadge className="h-4 w-4" />}
            </div>
            {peerProfile?.username && !isPeerService && (
              <p className="truncate font-mono text-xs text-[#547060] dark:text-[#84A190]">@{peerProfile.username}</p>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={onEndOrDecline}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-500"
          >
            <PhoneOff className="h-4 w-4" />
            <span>Decline</span>
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#25D366] py-2.5 text-xs font-semibold text-[#061A0E] transition-colors hover:bg-[#20BD5A]"
          >
            {isVideo ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
            <span>Accept</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#06100A]/95 backdrop-blur-md">
      {/* Hidden audio output for audio calls */}
      {!isVideo && <audio ref={remoteAudioRef} autoPlay playsInline />}

      {/* Main Stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-6">
        {isVideo && remoteStream ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="h-full w-full rounded-2xl bg-black object-cover"
          />
        ) : (
          <div className="flex flex-col items-center text-center">
            <div className="rounded-full p-2 ring-2 ring-[#25D366]/35">
              <Avatar
                src={peerProfile?.avatar_url}
                name={peerName}
                seed={activeCall.peerId}
                size="xl"
              />
            </div>
            <h2 className="mt-5 text-2xl font-bold text-white">{peerName}</h2>
            <p className="mt-1.5 font-mono text-sm text-[#84A993] tabular-nums">{statusText}</p>
          </div>
        )}

        {/* Top overlay info during video */}
        {isVideo && remoteStream && (
          <div className="absolute top-6 left-6 rounded-xl bg-black/60 px-4 py-2 backdrop-blur-xs">
            <div className="text-sm font-semibold text-white">{peerName}</div>
            <div className="font-mono text-xs text-[#25D366] tabular-nums">{statusText}</div>
          </div>
        )}

        {/* Local Video PiP */}
        {isVideo && localStream && !isCameraOff && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute right-6 bottom-6 h-36 w-52 rounded-xl border border-white/15 bg-black object-cover shadow-2xl"
          />
        )}
      </div>

      {/* Controls Dock */}
      <div className="flex shrink-0 items-center justify-center gap-4 border-t border-[#16271E] bg-[#0B1710] py-6">
        <button
          type="button"
          onClick={onToggleMute}
          title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`flex h-13 w-13 items-center justify-center rounded-full transition-colors ${
            isMuted
              ? 'bg-white text-[#061A0E]'
              : 'bg-[#172B20] text-white hover:bg-[#1F392A]'
          }`}
        >
          {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        {isVideo && (
          <button
            type="button"
            onClick={onToggleCamera}
            title={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
            className={`flex h-13 w-13 items-center justify-center rounded-full transition-colors ${
              isCameraOff
                ? 'bg-white text-[#061A0E]'
                : 'bg-[#172B20] text-white hover:bg-[#1F392A]'
            }`}
          >
            {isCameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
          </button>
        )}

        <button
          type="button"
          onClick={onEndOrDecline}
          title="End call"
          className="flex h-13 w-16 items-center justify-center rounded-full bg-red-600 text-white transition-colors hover:bg-red-500"
        >
          <PhoneOff className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};
