import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallIceCandidate, CallRecord, CallType } from '../types/uchat';
import * as api from '../lib/supabaseApi';
import { uchatRealtime } from '../lib/realtime';
import { generateUuid } from '../lib/utils';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export interface ActiveCallState {
  call: CallRecord;
  direction: 'incoming' | 'outgoing';
  peerId: string;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  elapsedSec: number;
  error: string | null;
}

function playRingtonePulse(): () => void {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;

  const beep = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctx) ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {
      // Autoplay blocked before user gesture
    }
  };

  beep();
  timer = window.setInterval(beep, 2400);

  return () => {
    if (timer !== null) window.clearInterval(timer);
    if (ctx) {
      ctx.close().catch(() => {});
    }
  };
}

export function useWebRTC(
  myUserId: string | null,
  onCallHistoryChange?: () => void
) {
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const processedCandidateIdsRef = useRef<Set<string>>(new Set());
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const answerAppliedRef = useRef<boolean>(false);
  const callStartTimeRef = useRef<number | null>(null);
  const stopRingtoneRef = useRef<(() => void) | null>(null);
  const durationTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  const stopRingtone = useCallback(() => {
    if (stopRingtoneRef.current) {
      stopRingtoneRef.current();
      stopRingtoneRef.current = null;
    }
  }, []);

  const cleanupMediaAndPc = useCallback(() => {
    stopRingtone();
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    processedCandidateIdsRef.current.clear();
    pendingIceRef.current = [];
    answerAppliedRef.current = false;
    callStartTimeRef.current = null;
  }, [stopRingtone]);

  const startDurationCounter = useCallback(() => {
    if (durationTimerRef.current !== null) return;
    callStartTimeRef.current = Date.now();
    durationTimerRef.current = window.setInterval(() => {
      if (!callStartTimeRef.current) return;
      const secs = Math.floor((Date.now() - callStartTimeRef.current) / 1000);
      setActiveCall((prev) => (prev ? { ...prev, elapsedSec: secs } : null));
    }, 1000);
  }, []);

  const parseIcePayload = (row: CallIceCandidate): RTCIceCandidateInit | null => {
    if (!row.candidate) return null;
    // Handle JSON-serialized candidate OR raw SDP candidate string
    if (row.candidate.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(row.candidate) as {
          candidate?: string;
          sdpMid?: string | null;
          sdpMLineIndex?: number | null;
          sdp_mid?: string | null;
          sdp_m_line_index?: number | null;
        };
        if (parsed.candidate) {
          return {
            candidate: parsed.candidate,
            sdpMid: parsed.sdpMid ?? parsed.sdp_mid ?? row.sdp_mid ?? undefined,
            sdpMLineIndex:
              parsed.sdpMLineIndex ?? parsed.sdp_m_line_index ?? row.sdp_m_line_index ?? undefined,
          };
        }
      } catch {
        // fall through
      }
    }
    return {
      candidate: row.candidate,
      sdpMid: row.sdp_mid ?? undefined,
      sdpMLineIndex: row.sdp_m_line_index ?? undefined,
    };
  };

  const applyRemoteIceCandidates = useCallback(async (callId: string) => {
    if (!myUserId) return;
    const pc = pcRef.current;
    if (!pc) return;
    try {
      const rows = await api.fetchIceCandidates(callId);
      for (const row of rows) {
        if (row.sender_id === myUserId) continue;
        const key = row.id || `${row.sender_id}:${row.candidate}`;
        if (processedCandidateIdsRef.current.has(key)) continue;
        processedCandidateIdsRef.current.add(key);

        const init = parseIcePayload(row);
        if (!init) continue;
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => {});
        } else {
          pendingIceRef.current.push(init);
        }
      }
    } catch {
      // ignore transient errors
    }
  }, [myUserId]);

  const flushPendingIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const init of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => {});
    }
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, stream: MediaStream): RTCPeerConnection => {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          remoteStreamRef.current = event.streams[0];
          setActiveCall((prev) =>
            prev ? { ...prev, remoteStream: event.streams[0] } : null
          );
        } else {
          remoteStream.addTrack(event.track);
          setActiveCall((prev) =>
            prev ? { ...prev, remoteStream: new MediaStream(remoteStream.getTracks()) } : null
          );
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !myUserId) return;
        const c = event.candidate;
        api
          .insertIceCandidate({
            call_id: callId,
            sender_id: myUserId,
            candidate: c.candidate,
            sdp_mid: c.sdpMid ?? null,
            sdp_m_line_index: c.sdpMLineIndex ?? null,
          })
          .then(() => {
            uchatRealtime.broadcastTableChanged('call_ice_candidates', { call_id: callId });
          })
          .catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          stopRingtone();
          startDurationCounter();
          setActiveCall((prev) =>
            prev ? { ...prev, call: { ...prev.call, status: 'connected' } } : null
          );
          api.updateCallRecord(callId, { status: 'connected' }).catch(() => {});
          uchatRealtime.broadcastTableChanged('calls', { call_id: callId });
        } else if (state === 'failed' || state === 'closed') {
          // Leave explicit end to user or remote status unless failed
        }
      };

      return pc;
    },
    [myUserId, startDurationCounter, stopRingtone]
  );

  const startCall = useCallback(
    async (calleeId: string, callType: CallType) => {
      if (!myUserId || activeCallRef.current) return;
      const callId = generateUuid();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        });
        localStreamRef.current = stream;

        const pc = createPeerConnection(callId, stream);
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: callType === 'video',
        });
        await pc.setLocalDescription(offer);

        const sdpOffer = offer.sdp ?? '';
        const created = await api.createCallRecord({
          id: callId,
          caller_id: myUserId,
          callee_id: calleeId,
          call_type: callType,
          sdp_offer: sdpOffer,
        });

        uchatRealtime.broadcastTableChanged('calls', { call_id: created.id });
        stopRingtoneRef.current = playRingtonePulse();

        setActiveCall({
          call: created,
          direction: 'outgoing',
          peerId: calleeId,
          localStream: stream,
          remoteStream: remoteStreamRef.current,
          isMuted: false,
          isCameraOff: false,
          elapsedSec: 0,
          error: null,
        });
        onCallHistoryChange?.();
      } catch (err) {
        cleanupMediaAndPc();
        const message =
          err instanceof Error ? err.message : 'Unable to access microphone or camera.';
        setActiveCall({
          call: {
            id: callId,
            caller_id: myUserId,
            callee_id: calleeId,
            participant_uids: [myUserId, calleeId],
            call_type: callType,
            status: 'ended',
            sdp_offer: null,
            sdp_answer: null,
            duration_sec: 0,
          },
          direction: 'outgoing',
          peerId: calleeId,
          localStream: null,
          remoteStream: null,
          isMuted: false,
          isCameraOff: false,
          elapsedSec: 0,
          error: message,
        });
        window.setTimeout(() => setActiveCall(null), 3500);
      }
    },
    [cleanupMediaAndPc, createPeerConnection, myUserId, onCallHistoryChange]
  );

  const acceptIncomingCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current || !myUserId || current.direction !== 'incoming') return;
    stopRingtone();

    try {
      const freshCall = (await api.fetchCallById(current.call.id)) ?? current.call;
      if (!freshCall.sdp_offer) {
        throw new Error('Missing call offer from caller.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video:
          freshCall.call_type === 'video'
            ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
            : false,
      });
      localStreamRef.current = stream;

      const pc = createPeerConnection(freshCall.id, stream);

      const offerSdp = freshCall.sdp_offer.trim().startsWith('{')
        ? (JSON.parse(freshCall.sdp_offer) as RTCSessionDescriptionInit)
        : ({ type: 'offer', sdp: freshCall.sdp_offer } as RTCSessionDescriptionInit);

      await pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
      await flushPendingIce();

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const updated = await api.updateCallRecord(freshCall.id, {
        status: 'connecting',
        sdp_answer: answer.sdp ?? '',
      });
      uchatRealtime.broadcastTableChanged('calls', { call_id: freshCall.id });

      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              call: updated ?? { ...prev.call, status: 'connecting', sdp_answer: answer.sdp ?? '' },
              localStream: stream,
              remoteStream: remoteStreamRef.current,
              error: null,
            }
          : null
      );

      await applyRemoteIceCandidates(freshCall.id);
    } catch (err) {
      cleanupMediaAndPc();
      const msg = err instanceof Error ? err.message : 'Failed to answer call.';
      setActiveCall((prev) => (prev ? { ...prev, error: msg } : null));
      window.setTimeout(() => setActiveCall(null), 3000);
    }
  }, [applyRemoteIceCandidates, cleanupMediaAndPc, createPeerConnection, flushPendingIce, myUserId, stopRingtone]);

  const endOrDeclineCall = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current) return;

    const { call, direction, elapsedSec } = current;
    let nextStatus: CallRecord['status'] = 'ended';
    if (call.status === 'ringing') {
      nextStatus = direction === 'incoming' ? 'rejected' : 'cancelled';
    }

    cleanupMediaAndPc();
    setActiveCall(null);

    try {
      await api.updateCallRecord(call.id, {
        status: nextStatus,
        duration_sec: elapsedSec,
      });
      uchatRealtime.broadcastTableChanged('calls', { call_id: call.id });
      onCallHistoryChange?.();
    } catch {
      // ignore
    }
  }, [cleanupMediaAndPc, onCallHistoryChange]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    setActiveCall((prev) => {
      if (!prev) return null;
      const nextMuted = !prev.isMuted;
      for (const track of stream.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
      return { ...prev, isMuted: nextMuted };
    });
  }, []);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    setActiveCall((prev) => {
      if (!prev) return null;
      const nextOff = !prev.isCameraOff;
      for (const track of stream.getVideoTracks()) {
        track.enabled = !nextOff;
      }
      return { ...prev, isCameraOff: nextOff };
    });
  }, []);

  const handleCallSignalSync = useCallback(async () => {
    if (!myUserId) return;
    try {
      const current = activeCallRef.current;
      if (current) {
        const latest = await api.fetchCallById(current.call.id);
        if (!latest) return;

        if (['ended', 'rejected', 'cancelled'].includes(latest.status)) {
          cleanupMediaAndPc();
          setActiveCall(null);
          onCallHistoryChange?.();
          return;
        }

        // Caller receives SDP answer
        if (
          current.direction === 'outgoing' &&
          latest.sdp_answer &&
          !answerAppliedRef.current &&
          pcRef.current
        ) {
          answerAppliedRef.current = true;
          stopRingtone();
          const answerSdp = latest.sdp_answer.trim().startsWith('{')
            ? (JSON.parse(latest.sdp_answer) as RTCSessionDescriptionInit)
            : ({ type: 'answer', sdp: latest.sdp_answer } as RTCSessionDescriptionInit);
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(answerSdp));
          await flushPendingIce();
          startDurationCounter();
          setActiveCall((prev) => (prev ? { ...prev, call: latest } : null));
        } else if (latest.status !== current.call.status) {
          if (latest.status === 'connected') {
            stopRingtone();
            startDurationCounter();
          }
          setActiveCall((prev) => (prev ? { ...prev, call: latest } : null));
        }

        await applyRemoteIceCandidates(current.call.id);
        return;
      }

      // Check for incoming ringing calls for this user
      const calls = await api.fetchCalls(myUserId);
      const now = Date.now();
      const incoming = calls.find((c) => {
        if (c.callee_id !== myUserId || c.status !== 'ringing') return false;
        if (!c.created_at) return true;
        return now - new Date(c.created_at).getTime() < 60_000;
      });

      if (incoming) {
        stopRingtoneRef.current = playRingtonePulse();
        setActiveCall({
          call: incoming,
          direction: 'incoming',
          peerId: incoming.caller_id,
          localStream: null,
          remoteStream: null,
          isMuted: false,
          isCameraOff: false,
          elapsedSec: 0,
          error: null,
        });
      }
    } catch {
      // ignore transient errors
    }
  }, [
    applyRemoteIceCandidates,
    cleanupMediaAndPc,
    flushPendingIce,
    myUserId,
    onCallHistoryChange,
    startDurationCounter,
    stopRingtone,
  ]);

  // Listen for realtime call & ICE updates + lightweight active-call polling fallback
  useEffect(() => {
    if (!myUserId) return;

    const unsub = uchatRealtime.onEvent((evt) => {
      if (evt.table === 'calls' || evt.table === 'call_ice_candidates' || evt.table === 'all') {
        handleCallSignalSync();
      }
    });

    const poll = window.setInterval(() => {
      if (activeCallRef.current) {
        handleCallSignalSync();
      }
    }, 2500);

    return () => {
      unsub();
      window.clearInterval(poll);
    };
  }, [handleCallSignalSync, myUserId]);

  useEffect(() => {
    return () => {
      cleanupMediaAndPc();
    };
  }, [cleanupMediaAndPc]);

  return {
    activeCall,
    startCall,
    acceptIncomingCall,
    endOrDeclineCall,
    toggleMute,
    toggleCamera,
    syncCallsNow: handleCallSignalSync,
  };
}
