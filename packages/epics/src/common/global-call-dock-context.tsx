'use client';

import React from 'react';
import { publishCallDock } from './global-call-dock-api';
import {
  getRemoteGroupCallHold,
  isRemoteGroupCallHoldActive,
  requestRemoteGroupCallLeave,
  setGroupCallSessionActive,
  subscribeGroupCallPleaseLeave,
  useBlockAutoReload,
  useConfirmPageLeave,
  useMatrix,
  CALL_BACKGROUND_IMAGES,
  useSpaceBySlug,
  useSpaceGroupCall,
} from '@hypha-platform/core/client';
import { revalidateSpaceMemoryOrg } from '../coherence/hooks/use-space-memory-org';
import { useCallReactions } from './human-chat-panel/use-call-reactions';
import { useCallAwayControls } from './human-chat-panel/use-call-away-controls';
import { readCallStatus } from './human-chat-panel/call-status-reconciler';
import { useSpaceCallBackground } from './human-chat-panel/use-space-call-background';
import { useCallBackgroundUploads } from './human-chat-panel/use-call-background-uploads';
import { setCallPlaybackAudioOutput } from './human-chat-panel/call-playback-registry';
import { CallConnectionQualityProvider } from './human-chat-panel/call-connection-quality-context';
import {
  clearCallDismissedByUser,
  clearCallResumeSnapshot,
  markCallDismissedByUser,
  persistCallResumeSnapshot,
  readCallResumeSnapshot,
  shouldPersistCallResumeSnapshot,
  type CallResumeSnapshot,
  type GlobalCallDockMode,
} from './global-call-resume-storage';
import { useResumedAwayUntilUnmuted } from './use-resumed-away-room';
import {
  adoptMissingSlug,
  contextOnJoin,
  contextOnRestore,
  resolveActiveCallTarget,
  resolveBoundAuthToken,
  shouldClearCallContext,
  type CallContext,
} from './global-call-context';

type PendingJoin = {
  kind: 'audio' | 'video';
  roomId: string;
  threadRootEventId?: string;
  /** #2456 D2c/D2e: 'refresh' evicts a stale participant first (see `call.rejoinCall`) instead of
   * a plain join. Defaults to 'join' behavior wherever unset (existing callers). */
  mode?: 'join' | 'refresh';
};

/**
 * #2456 D2 scenario 0 (same tab, different room): captured when `startAudioForRoom`/
 * `startVideoForRoom` is blocked by an in-progress call in a different room, instead of the old
 * silent no-op. Drives a confirm dialog ("Leave it and join this one?") in
 * `GlobalCallDockOverlay`; `confirmRoomSwitch()`/`cancelRoomSwitch()` act on it.
 */
export type PendingRoomSwitchConfirm = {
  kind: 'audio' | 'video';
  mode?: 'join' | 'refresh';
  fromRoomId: string;
  targetRoomId: string;
  targetSpaceSlug: string | null;
  targetAuthToken: string | null;
  threadRootEventId?: string;
  launchContext: CallLaunchContext | null;
  /** #2456 D2d: the blocking call is in *another tab* of this browser, not this one — on
   * confirm, broadcast a `please-leave` request instead of calling this tab's own `leave()`,
   * and join immediately (this tab was never in a session, so there's no local teardown to
   * wait for). */
  crossTab?: boolean;
};

const DOCK_MODE_KEY = 'hypha-global-call-dock-mode-v1';

function readDockModeFromStorage(): GlobalCallDockMode {
  if (typeof window === 'undefined') return 'thumbnail';
  try {
    const raw = window.localStorage.getItem(DOCK_MODE_KEY)?.trim();
    if (raw === 'thumbnail' || raw === 'expanded' || raw === 'fullscreen') {
      return raw;
    }
  } catch {
    // ignore storage read failure
  }
  return 'thumbnail';
}

function persistDockMode(mode: GlobalCallDockMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOCK_MODE_KEY, mode);
  } catch {
    // ignore storage write failure
  }
}

type CallLaunchContext = {
  signalTitle?: string;
  signalSlug?: string;
  threadRootEventId?: string;
  roomTitle?: string;
};

/** How long a resumed call may wait to start before its pending join is dropped. */
const CALL_RESUME_GIVE_UP_MS = 60_000;

function applyCallResumeSnapshot(
  snapshot: CallResumeSnapshot,
  apply: {
    setBoundRoomId: (roomId: string) => void;
    setBoundSpaceSlug: (spaceSlug: string | null) => void;
    setCallContext: (context: CallContext | null) => void;
    setPendingJoin: (join: PendingJoin) => void;
    setDockMode: (mode: GlobalCallDockMode) => void;
    callLaunchContextRef: React.MutableRefObject<CallLaunchContext | null>;
    restoreInProgressRef: React.MutableRefObject<boolean>;
    restoreTimerRef: React.MutableRefObject<number | null>;
    restoreGiveUpTimerRef: React.MutableRefObject<number | null>;
    /** No session within `CALL_RESUME_GIVE_UP_MS`: drop this resume's pending join and context. */
    onRestoreGiveUp: (roomId: string) => void;
    /** The 15 s restore window ended: lets the context clear be checked again. */
    onRestoreSettled: () => void;
  },
): void {
  apply.restoreInProgressRef.current = true;
  apply.setBoundRoomId(snapshot.roomId);
  apply.setBoundSpaceSlug(snapshot.spaceSlug);
  /** The restored room and space are the call's context: a page bind cannot replace them. */
  apply.setCallContext(contextOnRestore(snapshot));
  apply.setPendingJoin({
    kind: snapshot.callKind,
    roomId: snapshot.roomId,
    threadRootEventId: snapshot.threadRootEventId,
  });
  if (
    snapshot.signalTitle?.trim() ||
    snapshot.signalSlug?.trim() ||
    snapshot.roomTitle?.trim() ||
    snapshot.threadRootEventId?.trim()
  ) {
    apply.callLaunchContextRef.current = {
      signalTitle: snapshot.signalTitle?.trim() || undefined,
      signalSlug: snapshot.signalSlug?.trim() || undefined,
      roomTitle: snapshot.roomTitle?.trim() || undefined,
      threadRootEventId: snapshot.threadRootEventId?.trim() || undefined,
    };
  }
  apply.setDockMode(snapshot.dockMode);
  if (apply.restoreTimerRef.current != null) {
    window.clearTimeout(apply.restoreTimerRef.current);
  }
  apply.restoreTimerRef.current = window.setTimeout(() => {
    apply.restoreInProgressRef.current = false;
    apply.restoreTimerRef.current = null;
    apply.onRestoreSettled();
  }, 15_000);
  /** A resume may wait for the Matrix client or the token (slow cold load), so it is only
   * abandoned much later; then it must not join on its own at some random moment. */
  if (apply.restoreGiveUpTimerRef.current != null) {
    window.clearTimeout(apply.restoreGiveUpTimerRef.current);
  }
  apply.restoreGiveUpTimerRef.current = window.setTimeout(() => {
    apply.restoreGiveUpTimerRef.current = null;
    apply.onRestoreGiveUp(snapshot.roomId);
  }, CALL_RESUME_GIVE_UP_MS);
}

/** #2857: how long "Recording saved to <space>" stays up once the call has ended. */
const SAVED_CAPTURE_HOLD_MS = 5_000;

function useGlobalCallDockValue() {
  const { client } = useMatrix();
  const [boundRoomId, setBoundRoomId] = React.useState<string | null>(null);
  const [boundSpaceSlug, setBoundSpaceSlug] = React.useState<string | null>(
    null,
  );
  const [boundAuthToken, setBoundAuthToken] = React.useState<string | null>(
    null,
  );
  /** Room/space the call follows while there is no call context (the page's, when idle). */
  const [followedRoomId, setActiveRoomId] = React.useState<string | null>(null);
  const [followedSpaceSlug, setActiveSpaceSlug] = React.useState<string | null>(
    null,
  );
  /** #2955: the call's own room + space, fixed at join until the call ends (see
   * `global-call-context.ts`). State for rendering, ref for callbacks and effects. */
  const [callContext, setCallContextState] = React.useState<CallContext | null>(
    null,
  );
  const callContextRef = React.useRef<CallContext | null>(null);
  /** True once the call left `idle` while a context existed (a join that never starts is cleared
   * by a short timer instead, see the clear effect). */
  const callContextEngagedRef = React.useRef(false);
  const setCallContext = React.useCallback((next: CallContext | null) => {
    callContextRef.current = next;
    // Any new/replaced context starts un-engaged; the effect below re-engages it once the
    // call leaves idle (its deps include the context, so it re-runs right after).
    callContextEngagedRef.current = false;
    setCallContextState(next);
  }, []);
  const { roomId: activeRoomId, spaceSlug: activeSpaceSlug } =
    resolveActiveCallTarget({
      context: callContext,
      bound: { roomId: followedRoomId, spaceSlug: followedSpaceSlug },
    });
  const pinnedCallSpaceSlug = callContext?.spaceSlug ?? null;
  const [activeAuthToken, setActiveAuthToken] = React.useState<string | null>(
    null,
  );
  const [pendingJoin, setPendingJoin] = React.useState<PendingJoin | null>(
    null,
  );
  const [pendingRoomSwitchConfirm, setPendingRoomSwitchConfirm] =
    React.useState<PendingRoomSwitchConfirm | null>(null);
  const [dockMode, setDockMode] =
    React.useState<GlobalCallDockMode>('thumbnail');
  const [dockModeHydrated, setDockModeHydrated] = React.useState(false);
  const restoreInProgressRef = React.useRef(false);
  const restoreTimerRef = React.useRef<number | null>(null);
  const restoreGiveUpTimerRef = React.useRef<number | null>(null);
  const resumeAttemptAtRef = React.useRef<number | null>(null);
  const resumeAttemptKeyRef = React.useRef<string | null>(null);
  const lastPersistedResumeSignatureRef = React.useRef<string | null>(null);
  /** Blocks resume/pending-join after an explicit hang-up (same tab, same render). */
  const userDismissedCallRef = React.useRef(false);
  const callLaunchContextRef = React.useRef<CallLaunchContext | null>(null);
  const boundAuthTokenRef = React.useRef<string | null>(null);
  /** The token of the latest bind as it came (null when signed out), see the token clear effect. */
  const lastBindTokenRef = React.useRef<string | null>(null);
  const isCallRecoveringRef = React.useRef(false);
  /** A resume that gave up: its room is not resumed again in this tab until a call starts. */
  const abandonedResumeRoomRef = React.useRef<string | null>(null);
  /** Bumped when the restore window ends, so the context clear is checked again. */
  const [restoreSettledTick, setRestoreSettledTick] = React.useState(0);
  /** A call started (resumed, joined by the user): the resume's 60 s give-up no longer applies,
   * and a room given up on earlier may be resumed again. */
  const cancelRestoreGiveUp = React.useCallback(() => {
    if (restoreGiveUpTimerRef.current != null) {
      window.clearTimeout(restoreGiveUpTimerRef.current);
      restoreGiveUpTimerRef.current = null;
    }
    abandonedResumeRoomRef.current = null;
  }, []);

  /** #2857: what was just stored, for "Recording saved to <space>". */
  const [savedCapture, setSavedCapture] = React.useState<{
    spaceSlug: string;
    roomId: string;
    kind: 'recording' | 'transcript';
    /** Stored after the call ended: shown on the closing call window, not as an in-call notice. */
    afterCall: boolean;
  } | null>(null);
  /** Whether a call is up or coming up, for a save that lands after its own call has gone. */
  const callUpRef = React.useRef(false);
  const dismissSavedCapture = React.useCallback(
    () => setSavedCapture(null),
    [],
  );
  const onCallArtifactsUploaded = React.useCallback(
    ({
      spaceSlug: slug,
      roomId,
      saved,
    }: {
      spaceSlug: string;
      roomId: string;
      saved: 'recording' | 'transcript' | null;
    }) => {
      void revalidateSpaceMemoryOrg(slug);
      if (saved) {
        setSavedCapture({
          spaceSlug: slug,
          roomId,
          kind: saved,
          afterCall: !callUpRef.current,
        });
      }
    },
    [],
  );

  /**
   * #2857: this device Away now, or when the page was reloaded: the join publishes no microphone.
   * Away on another device doesn't count: joining from here is being here.
   */
  const deviceAwayRef = React.useRef(false);
  /**
   * The room being rejoined by itself after a call left Away, maybe in another tab: nobody clicked
   * to be heard, so it starts muted, and so does the next such rejoin until they unmute.
   */
  const resumedAwayRoomRef = React.useRef<string | null>(null);
  const call = useSpaceGroupCall(activeRoomId, {
    authToken: activeAuthToken,
    spaceSlug: activeSpaceSlug,
    onCallArtifactsUploaded,
    getCallLaunchContext: () => callLaunchContextRef.current,
    shouldJoinMicMuted: (roomId) => {
      if (deviceAwayRef.current) return true;
      if (resumedAwayRoomRef.current === roomId) return true;
      const userId = client?.getUserId();
      return Boolean(userId && readCallStatus(roomId, userId)?.away);
    },
  });
  /** #2797: every call audio element (and the join chime) plays on the member's speaker. */
  const speakerOutputDeviceId = call.speakerOutputDeviceId;
  React.useEffect(() => {
    setCallPlaybackAudioOutput(speakerOutputDeviceId);
  }, [speakerOutputDeviceId]);
  const inCallForBackground =
    call.backgroundEffectSupported &&
    call.callState !== 'idle' &&
    call.callState !== 'error';
  // #2563: once the Background menu is opened in a call, draw the space background (so its tile
  // shows the real thing) and preload the built-in images (so switching to them is quick).
  const [backgroundMenuOpened, setBackgroundMenuOpened] = React.useState(false);
  const backgroundImagesPreloadedRef = React.useRef(false);
  const onBackgroundMenuOpen = React.useCallback(() => {
    setBackgroundMenuOpened(true);
    if (backgroundImagesPreloadedRef.current) return;
    backgroundImagesPreloadedRef.current = true;
    for (const image of CALL_BACKGROUND_IMAGES) {
      const img = new Image();
      img.src = image.src;
      void img.decode().catch(() => undefined);
    }
  }, []);
  React.useEffect(() => {
    if (!inCallForBackground) setBackgroundMenuOpened(false);
  }, [inCallForBackground]);
  // The call's space background: drawn while that effect is chosen or the menu was opened.
  const { space: callSpace } = useSpaceBySlug(activeSpaceSlug?.trim() ?? '');
  const spaceBackgroundUrl = useSpaceCallBackground({
    enabled:
      inCallForBackground &&
      (call.backgroundEffect.kind === 'space' || backgroundMenuOpened),
    spaceSlug: callSpace?.slug ?? null,
    leadImage: callSpace?.leadImage ?? null,
    logoUrl: callSpace?.logoUrl ?? null,
  });
  const { setSpaceBackgroundImage } = call;
  React.useEffect(() => {
    void setSpaceBackgroundImage(spaceBackgroundUrl);
  }, [setSpaceBackgroundImage, spaceBackgroundUrl]);
  // #2563: the member's own images on this device, read only in a call.
  const backgroundUploads = useCallBackgroundUploads({
    enabled:
      call.backgroundEffectSupported &&
      call.callState !== 'idle' &&
      call.callState !== 'error',
  });
  const { setUploadedBackgroundImages, setBackgroundEffect } = call;
  const uploadedImageMap = React.useMemo(
    () =>
      backgroundUploads.uploads
        ? Object.fromEntries(
            backgroundUploads.uploads.map((upload) => [upload.id, upload.src]),
          )
        : null,
    [backgroundUploads.uploads],
  );
  React.useEffect(() => {
    void setUploadedBackgroundImages(uploadedImageMap);
  }, [setUploadedBackgroundImages, uploadedImageMap]);
  // A chosen image that is gone from this browser: switch to blur, no note (rare; re-pick it).
  const chosenUploadId =
    call.backgroundEffect.kind === 'upload'
      ? call.backgroundEffect.uploadId
      : null;
  React.useEffect(() => {
    if (!chosenUploadId || !uploadedImageMap) return;
    if (!(chosenUploadId in uploadedImageMap)) {
      void setBackgroundEffect({ kind: 'blur', strength: 'strong' });
    }
  }, [chosenUploadId, setBackgroundEffect, uploadedImageMap]);
  // A reload would drop an active call, or a recording still being kept or
  // uploaded: a stale tab shows the banner instead.
  useBlockAutoReload(
    (call.callState !== 'idle' && call.callState !== 'error') ||
      (call.recordingStatus !== 'idle' && call.recordingStatus !== 'error'),
  );
  const callUp =
    call.callState === 'connected' ||
    call.callState === 'connecting' ||
    call.callState === 'awaiting_media' ||
    call.callState === 'initializing';
  useConfirmPageLeave(callUp);
  const currentUserId = client?.getUserId() ?? null;
  const callReactions = useCallReactions({
    client,
    roomId: activeRoomId,
    memberships: call.callMemberships,
    callState: call.callState,
    currentUserId,
    activeSpeakerKey: call.activeSpeakerKey,
    isSpeakingNow: call.isSpeakingNow,
  });
  deviceAwayRef.current = callReactions.deviceAway;

  const { setMicrophoneMuted, setCameraMuted, toggleAway } =
    useCallAwayControls({
      callState: call.callState,
      isMicrophoneMuted: call.isMicrophoneMuted,
      localAway: callReactions.localAway,
      deviceAway: callReactions.deviceAway,
      setAway: callReactions.setAway,
      setRoomMicrophoneMuted: call.setMicrophoneMuted,
      setRoomCameraMuted: call.setCameraMuted,
    });

  const inSession =
    call.callState === 'connecting' ||
    call.callState === 'connected' ||
    call.callState === 'awaiting_media' ||
    call.callState === 'initializing' ||
    call.callState === 'disconnecting';
  const inSessionRef = React.useRef(inSession);

  React.useEffect(() => {
    inSessionRef.current = inSession;
  }, [inSession]);

  // Connecting counts: a previous call's upload landing now belongs in the new call's notices, not
  // on a closing screen after it.
  callUpRef.current = callUp;
  // #2857: a save that finished after the call keeps the dock up for a moment, then lets go. One
  // from during the call was its in-call notice; it goes with the call, it does not reopen the dock.
  const savingCapture = call.recordingStatus === 'uploading';
  React.useEffect(() => {
    if (savedCapture && !savedCapture.afterCall && !inSession) {
      setSavedCapture(null);
    }
  }, [inSession, savedCapture]);
  React.useEffect(() => {
    if (!savedCapture?.afterCall || inSession || savingCapture) return;
    const timer = window.setTimeout(
      () => setSavedCapture(null),
      SAVED_CAPTURE_HOLD_MS,
    );
    return () => window.clearTimeout(timer);
  }, [inSession, savedCapture, savingCapture]);
  // A new call does not inherit the previous call's confirmation.
  const wasInSessionRef = React.useRef(inSession);
  React.useEffect(() => {
    if (inSession && !wasInSessionRef.current) setSavedCapture(null);
    wasInSessionRef.current = inSession;
  }, [inSession]);

  /**
   * The page tells the dock which room/space it is browsing. While a call context exists this only
   * updates the bound (browsed) values: the call keeps its own room and space (#2955). The auth
   * token is the latest of the same user; a bind with no token never replaces a good one while a
   * context exists (sign-out mid-call must not break the recording upload).
   *
   * `restoreInProgressRef` is cleared by a bind for the context's room (or any room when there is
   * no context).
   */
  const bindRoomContext = React.useCallback(
    (
      roomId: string | null,
      spaceSlug: string | null,
      authToken?: string | null,
    ) => {
      const hasContext = callContextRef.current != null;
      lastBindTokenRef.current = authToken?.trim() || null;
      if (!roomId) {
        if (
          inSessionRef.current ||
          restoreInProgressRef.current ||
          hasContext
        ) {
          return;
        }
      }
      // A bind for the restored room ends the restore; a bind for another room (the page's own
      // chat during a cold load) does not.
      if (
        roomId &&
        (!callContextRef.current || callContextRef.current.roomId === roomId)
      ) {
        restoreInProgressRef.current = false;
      }
      const token = resolveBoundAuthToken({
        previous: boundAuthTokenRef.current,
        incoming: authToken,
        hasContext,
      });
      boundAuthTokenRef.current = token;
      setBoundRoomId(roomId);
      setBoundSpaceSlug(spaceSlug);
      setBoundAuthToken(token);
      if (hasContext) {
        // Room and space stay the call's; only the token follows the latest bind.
        setActiveAuthToken(token);
        return;
      }
      if (!inSessionRef.current) {
        setActiveRoomId(roomId);
        setActiveSpaceSlug(spaceSlug);
        setActiveAuthToken(token);
      }
    },
    [setCallContext],
  );

  React.useEffect(() => {
    isCallRecoveringRef.current = call.isCallRecovering;
  }, [call.isCallRecovering]);

  React.useEffect(() => {
    // A session that starts without a context (any path that did not set one) pins what it uses.
    if (inSession && activeRoomId && !callContext && !callContextRef.current) {
      setCallContext(
        contextOnJoin({ roomId: activeRoomId, spaceSlug: activeSpaceSlug }),
      );
    }
  }, [activeRoomId, activeSpaceSlug, callContext, inSession, setCallContext]);

  React.useEffect(() => {
    // A context made without a slug takes the page's slug for the same room, once.
    if (!callContext || callContext.spaceSlug) return;
    const adopted = adoptMissingSlug(callContext, {
      roomId: boundRoomId,
      spaceSlug: boundSpaceSlug,
    });
    if (adopted !== callContext) setCallContext(adopted);
  }, [boundRoomId, boundSpaceSlug, callContext, setCallContext]);

  React.useEffect(() => {
    if (!callContext) return;
    if (call.callState !== 'idle') {
      callContextEngagedRef.current = true;
      return;
    }
    if (
      !shouldClearCallContext({
        callState: call.callState,
        pendingJoin: Boolean(pendingJoin),
        isCallRecovering: call.isCallRecovering,
        restoreInProgress: restoreInProgressRef.current,
      })
    ) {
      return;
    }
    if (callContextEngagedRef.current) {
      setCallContext(null);
      return;
    }
    // Set at join but the call never left idle (e.g. the join was ignored): do not keep the
    // context forever, the page would never be followed again.
    const timer = window.setTimeout(() => {
      if (!inSessionRef.current && !callContextEngagedRef.current) {
        setCallContext(null);
      }
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [
    call.callState,
    call.isCallRecovering,
    callContext,
    pendingJoin,
    restoreSettledTick,
    setCallContext,
  ]);

  React.useEffect(() => {
    // The last good token outlives a sign-out only while the call runs (its upload needs it).
    // Once the context is gone, a signed-out page must not keep sending it.
    if (callContext) return;
    if (lastBindTokenRef.current) return;
    if (!boundAuthTokenRef.current) return;
    boundAuthTokenRef.current = null;
    setBoundAuthToken(null);
  }, [callContext]);

  React.useEffect(() => {
    if (
      inSession ||
      pendingJoin ||
      restoreInProgressRef.current ||
      call.isCallRecovering ||
      callContextRef.current
    ) {
      return;
    }
    setActiveRoomId(boundRoomId);
    setActiveSpaceSlug(boundSpaceSlug);
    setActiveAuthToken(boundAuthToken);
  }, [
    boundAuthToken,
    boundRoomId,
    boundSpaceSlug,
    call.isCallRecovering,
    callContext,
    inSession,
    pendingJoin,
  ]);

  React.useEffect(() => {
    if (
      call.callState === 'idle' &&
      call.recordingStatus !== 'uploading' &&
      !savedCapture?.afterCall
    ) {
      setDockMode('thumbnail');
    }
  }, [call.callState, call.recordingStatus, savedCapture]);

  React.useEffect(() => {
    if (inSession || pendingJoin) return;
    if (userDismissedCallRef.current) return;
    const snapshot = readCallResumeSnapshot();
    if (!snapshot) return;
    /** Avoid every tab of this browser auto-resuming the same call simultaneously — skip if
     * another tab already holds (or is about to hold) this room's call. A hold with `roomId:
     * null` means the holder hasn't reported its room yet (mid-`restoreInProgressRef`) — treat
     * that as ambiguous-but-risky and skip too, rather than risking two tabs auto-resuming the
     * same call. */
    const remoteHold = getRemoteGroupCallHold();
    if (
      remoteHold &&
      (remoteHold.roomId === null || remoteHold.roomId === snapshot.roomId)
    ) {
      return;
    }
    // A resume that gave up is not started again from a rewritten snapshot of the same room.
    if (abandonedResumeRoomRef.current === snapshot.roomId) return;
    const attemptKey = `${snapshot.roomId}:${snapshot.callKind}:${snapshot.updatedAt}`;
    if (resumeAttemptKeyRef.current === attemptKey) return;
    resumeAttemptKeyRef.current = attemptKey;
    resumeAttemptAtRef.current = snapshot.updatedAt;
    resumedAwayRoomRef.current = snapshot.away ? snapshot.roomId : null;
    applyCallResumeSnapshot(snapshot, {
      setBoundRoomId,
      setBoundSpaceSlug,
      setCallContext,
      setPendingJoin,
      setDockMode,
      callLaunchContextRef,
      restoreInProgressRef,
      restoreTimerRef,
      restoreGiveUpTimerRef,
      onRestoreGiveUp: (roomId) => {
        // The resume gave up without a session: a failed resume must not join later on its own.
        // Only this resume's own pending join and context; a join the user started since stays.
        if (inSessionRef.current || isCallRecoveringRef.current) return;
        abandonedResumeRoomRef.current = roomId;
        resumedAwayRoomRef.current = null;
        setPendingJoin((prev) =>
          prev && prev.roomId === roomId && prev.mode !== 'refresh'
            ? null
            : prev,
        );
        const ctx = callContextRef.current;
        if (ctx?.roomId === roomId && !callContextEngagedRef.current) {
          setCallContext(null);
        }
      },
      onRestoreSettled: () => setRestoreSettledTick((n) => n + 1),
    });
  }, [inSession, pendingJoin, setCallContext]);

  React.useEffect(() => {
    if (restoreInProgressRef.current) return;
    setDockMode(readDockModeFromStorage());
    setDockModeHydrated(true);
  }, []);

  React.useEffect(() => {
    if (!dockModeHydrated) return;
    persistDockMode(dockMode);
  }, [dockMode, dockModeHydrated]);

  const enterAudio = call.enterAudio;
  const enterVideo = call.enterVideo;
  const rejoinCall = call.rejoinCall;

  React.useEffect(() => {
    if (!pendingJoin) return;
    if (userDismissedCallRef.current) {
      setPendingJoin(null);
      return;
    }
    if (!client) return;
    if (activeRoomId !== pendingJoin.roomId) return;
    if (!activeAuthToken) return;

    const join = pendingJoin;
    setPendingJoin(null);
    restoreInProgressRef.current = false;
    if (join.mode === 'refresh') {
      void rejoinCall(join.kind, join.threadRootEventId);
      return;
    }
    if (join.kind === 'audio') {
      void enterAudio(join.threadRootEventId);
      return;
    }
    void enterVideo(join.threadRootEventId);
  }, [
    pendingJoin,
    activeAuthToken,
    activeRoomId,
    client,
    rejoinCall,
    enterAudio,
    enterVideo,
  ]);

  React.useEffect(() => {
    if (
      call.callState === 'connecting' ||
      call.callState === 'connected' ||
      call.callState === 'awaiting_media' ||
      call.callState === 'initializing'
    ) {
      restoreInProgressRef.current = false;
      cancelRestoreGiveUp();
    }
  }, [call.callState, cancelRestoreGiveUp]);

  /** Before the resume record is saved below. */
  useResumedAwayUntilUnmuted(
    resumedAwayRoomRef,
    call.callState,
    call.isMicrophoneMuted,
  );

  React.useEffect(() => {
    if (restoreInProgressRef.current) {
      return;
    }
    if (call.callState === 'disconnecting') {
      return;
    }
    if (activeRoomId && !shouldPersistCallResumeSnapshot(activeRoomId)) {
      clearCallResumeSnapshot();
      return;
    }
    const callKind = pendingJoin?.kind ?? call.callKind;
    if (!activeRoomId || !callKind) {
      /** Only clear the (shared, cross-tab) resume snapshot when no tab of this browser holds
       * a call — this tab being idle says nothing about another tab's active session. */
      if (
        !isRemoteGroupCallHoldActive() &&
        call.callState === 'idle' &&
        !pendingJoin
      ) {
        clearCallResumeSnapshot();
      }
      return;
    }
    const launchContext = callLaunchContextRef.current;
    const threadRootEventId =
      pendingJoin?.threadRootEventId ?? call.threadContext?.threadRootEventId;
    const away =
      callReactions.deviceAway || resumedAwayRoomRef.current === activeRoomId;
    const persistSignature = [
      activeRoomId,
      callKind,
      activeSpaceSlug ?? '',
      dockMode,
      threadRootEventId ?? '',
      away ? 'away' : '',
    ].join('|');
    if (lastPersistedResumeSignatureRef.current === persistSignature) {
      return;
    }
    lastPersistedResumeSignatureRef.current = persistSignature;
    persistCallResumeSnapshot({
      version: 1,
      roomId: activeRoomId,
      spaceSlug: activeSpaceSlug,
      callKind,
      threadRootEventId,
      dockMode,
      updatedAt: Date.now(),
      away: away || undefined,
      signalTitle: launchContext?.signalTitle?.trim() || undefined,
      signalSlug: launchContext?.signalSlug?.trim() || undefined,
      roomTitle: launchContext?.roomTitle?.trim() || undefined,
    });
  }, [
    activeRoomId,
    activeSpaceSlug,
    call.callKind,
    call.callState,
    call.isMicrophoneMuted,
    call.threadContext?.threadRootEventId,
    callReactions.deviceAway,
    dockMode,
    pendingJoin,
  ]);

  React.useEffect(() => {
    return () => {
      if (restoreTimerRef.current != null) {
        window.clearTimeout(restoreTimerRef.current);
      }
      if (restoreGiveUpTimerRef.current != null) {
        window.clearTimeout(restoreGiveUpTimerRef.current);
      }
    };
  }, []);

  /** The room of a call in progress (in session, or one that already left idle), else null. A
   * context that has not started yet (join pending, restore waiting) does not block a join. */
  const pinnedCallRoomIdNow = React.useCallback((): string | null => {
    const ctx = callContextRef.current;
    if (ctx && (inSessionRef.current || callContextEngagedRef.current)) {
      return ctx.roomId;
    }
    return inSessionRef.current ? activeRoomId : null;
  }, [activeRoomId]);

  /**
   * The actual join, once all "are we allowed to do this" guards have already passed — shared by
   * `startAudioForRoom`/`startVideoForRoom` (fresh calls, guards run just above) and
   * `firePendingRoomSwitchJoin` (a room switch the user already confirmed). The switch path must
   * NOT re-run `getRemoteGroupCallHold()`: that reflects the *other* tab's last heartbeat,
   * which still reads as "held" for several real seconds after that tab starts leaving (no
   * explicit ack — only a `release` broadcast once its own `leave()` fully finishes). Re-checking
   * it immediately after sending `please-leave` re-triggers the same confirm state instead of
   * proceeding, silently looping back into "another tab holds a call" instead of actually joining.
   */
  const joinRoomAfterGuardsPass = React.useCallback(
    (
      kind: 'audio' | 'video',
      targetRoomId: string,
      targetSpaceSlug: string | null,
      threadRootEventId: string | undefined,
      targetAuthToken: string | null,
      launchContext: CallLaunchContext | null,
    ) => {
      userDismissedCallRef.current = false;
      clearCallDismissedByUser();
      callLaunchContextRef.current =
        launchContext?.signalTitle?.trim() || launchContext?.roomTitle?.trim()
          ? launchContext
          : threadRootEventId?.trim()
          ? { threadRootEventId: threadRootEventId.trim() }
          : null;
      cancelRestoreGiveUp();
      /** Their own click: an ordinary join. */
      resumedAwayRoomRef.current = null;
      // #2955: the call belongs to this room and space from now until it ends.
      setCallContext(
        contextOnJoin(
          { roomId: targetRoomId, spaceSlug: targetSpaceSlug },
          callContextRef.current,
        ),
      );
      if (activeRoomId !== targetRoomId) {
        boundAuthTokenRef.current = targetAuthToken;
        setBoundRoomId(targetRoomId);
        setBoundSpaceSlug(targetSpaceSlug);
        setBoundAuthToken(targetAuthToken);
        setActiveRoomId(targetRoomId);
        setActiveSpaceSlug(targetSpaceSlug);
        setActiveAuthToken(targetAuthToken);
        setPendingJoin({ kind, roomId: targetRoomId, threadRootEventId });
        return;
      }
      void (kind === 'audio'
        ? call.enterAudio(threadRootEventId)
        : call.enterVideo(threadRootEventId));
    },
    [activeRoomId, call, cancelRestoreGiveUp, setCallContext],
  );

  const startAudioForRoom = React.useCallback(
    async (
      roomId: string | null | undefined,
      spaceSlug?: string | null,
      threadRootEventId?: string,
      authToken?: string | null,
      launchContext?: CallLaunchContext | null,
    ) => {
      const targetRoomId = roomId?.trim();
      if (!targetRoomId) return;
      const targetSpaceSlug = spaceSlug?.trim() ?? null;
      const targetAuthToken = authToken?.trim() || boundAuthToken;
      const pinnedCallRoomId = pinnedCallRoomIdNow();
      if (pinnedCallRoomId && pinnedCallRoomId !== targetRoomId) {
        setPendingRoomSwitchConfirm({
          kind: 'audio',
          fromRoomId: pinnedCallRoomId,
          targetRoomId,
          targetSpaceSlug,
          targetAuthToken,
          threadRootEventId,
          launchContext: launchContext ?? null,
        });
        return;
      }
      /** #2456 D2d: no local session pinning us, but another tab of this browser holds one
       * in a different room. */
      const remoteHold = getRemoteGroupCallHold();
      if (remoteHold && remoteHold.roomId !== targetRoomId) {
        setPendingRoomSwitchConfirm({
          kind: 'audio',
          fromRoomId: remoteHold.roomId ?? '',
          targetRoomId,
          targetSpaceSlug,
          targetAuthToken,
          threadRootEventId,
          launchContext: launchContext ?? null,
          crossTab: true,
        });
        return;
      }
      joinRoomAfterGuardsPass(
        'audio',
        targetRoomId,
        targetSpaceSlug,
        threadRootEventId,
        targetAuthToken,
        launchContext ?? null,
      );
    },
    [boundAuthToken, joinRoomAfterGuardsPass, pinnedCallRoomIdNow],
  );

  const startVideoForRoom = React.useCallback(
    async (
      roomId: string | null | undefined,
      spaceSlug?: string | null,
      threadRootEventId?: string,
      authToken?: string | null,
      launchContext?: CallLaunchContext | null,
    ) => {
      const targetRoomId = roomId?.trim();
      if (!targetRoomId) return;
      const targetSpaceSlug = spaceSlug?.trim() ?? null;
      const targetAuthToken = authToken?.trim() || boundAuthToken;
      const pinnedCallRoomId = pinnedCallRoomIdNow();
      if (pinnedCallRoomId && pinnedCallRoomId !== targetRoomId) {
        setPendingRoomSwitchConfirm({
          kind: 'video',
          fromRoomId: pinnedCallRoomId,
          targetRoomId,
          targetSpaceSlug,
          targetAuthToken,
          threadRootEventId,
          launchContext: launchContext ?? null,
        });
        return;
      }
      const remoteHold = getRemoteGroupCallHold();
      if (remoteHold && remoteHold.roomId !== targetRoomId) {
        setPendingRoomSwitchConfirm({
          kind: 'video',
          fromRoomId: remoteHold.roomId ?? '',
          targetRoomId,
          targetSpaceSlug,
          targetAuthToken,
          threadRootEventId,
          launchContext: launchContext ?? null,
          crossTab: true,
        });
        return;
      }
      joinRoomAfterGuardsPass(
        'video',
        targetRoomId,
        targetSpaceSlug,
        threadRootEventId,
        targetAuthToken,
        launchContext ?? null,
      );
    },
    [boundAuthToken, joinRoomAfterGuardsPass, pinnedCallRoomIdNow],
  );

  /**
   * #2456 D2c/D2e "Refresh call": same pinned-room guard and rebind/pendingJoin sequencing as
   * `startAudioForRoom`/`startVideoForRoom` above, but tagged `mode: 'refresh'` so the eventual
   * join goes through `call.rejoinCall` (evicts the stale participant first) instead of a plain
   * `enterAudio`/`enterVideo`.
   */
  const refreshRoomCall = React.useCallback(
    async (
      kind: 'audio' | 'video',
      roomId: string | null | undefined,
      spaceSlug?: string | null,
      threadRootEventId?: string,
      authToken?: string | null,
      launchContext?: CallLaunchContext | null,
    ) => {
      const targetRoomId = roomId?.trim();
      if (!targetRoomId) return;
      const targetSpaceSlug = spaceSlug?.trim() ?? null;
      const targetAuthToken = authToken?.trim() || boundAuthToken;
      const pinnedCallRoomId = pinnedCallRoomIdNow();
      if (pinnedCallRoomId && pinnedCallRoomId !== targetRoomId) {
        setPendingRoomSwitchConfirm({
          kind,
          mode: 'refresh',
          fromRoomId: pinnedCallRoomId,
          targetRoomId,
          targetSpaceSlug,
          targetAuthToken,
          threadRootEventId,
          launchContext: launchContext ?? null,
        });
        return;
      }
      const remoteHold = getRemoteGroupCallHold();
      if (remoteHold && remoteHold.roomId !== targetRoomId) {
        setPendingRoomSwitchConfirm({
          kind,
          mode: 'refresh',
          fromRoomId: remoteHold.roomId ?? '',
          targetRoomId,
          targetSpaceSlug,
          targetAuthToken,
          threadRootEventId,
          launchContext: launchContext ?? null,
          crossTab: true,
        });
        return;
      }
      userDismissedCallRef.current = false;
      clearCallDismissedByUser();
      cancelRestoreGiveUp();
      callLaunchContextRef.current =
        launchContext?.signalTitle?.trim() || launchContext?.roomTitle?.trim()
          ? launchContext
          : threadRootEventId?.trim()
          ? { threadRootEventId: threadRootEventId.trim() }
          : null;
      setCallContext(
        contextOnJoin(
          { roomId: targetRoomId, spaceSlug: targetSpaceSlug },
          callContextRef.current,
        ),
      );
      if (activeRoomId !== targetRoomId) {
        boundAuthTokenRef.current = targetAuthToken;
        setBoundRoomId(targetRoomId);
        setBoundSpaceSlug(targetSpaceSlug);
        setBoundAuthToken(targetAuthToken);
        setActiveRoomId(targetRoomId);
        setActiveSpaceSlug(targetSpaceSlug);
        setActiveAuthToken(targetAuthToken);
        setPendingJoin({
          kind,
          mode: 'refresh',
          roomId: targetRoomId,
          threadRootEventId,
        });
        return;
      }
      await call.rejoinCall(kind, threadRootEventId);
    },
    [
      activeRoomId,
      boundAuthToken,
      call,
      cancelRestoreGiveUp,
      pinnedCallRoomIdNow,
      setCallContext,
    ],
  );

  /**
   * #2456 D2c/D2e entry point for the "Refresh call" button: same browser (another tab already
   * holds this room's call, per `isRemoteGroupCallHoldActive()`) acts immediately; a different
   * device shows a confirm dialog first ("Move this call here?").
   */
  const [pendingRefreshDeviceConfirm, setPendingRefreshDeviceConfirm] =
    React.useState<{
      kind: 'audio' | 'video';
      roomId: string;
      spaceSlug: string | null;
      threadRootEventId?: string;
      authToken: string | null;
      launchContext: CallLaunchContext | null;
    } | null>(null);

  const refreshCall = React.useCallback(
    (
      kind: 'audio' | 'video',
      roomId: string | null | undefined,
      spaceSlug?: string | null,
      threadRootEventId?: string,
      authToken?: string | null,
      launchContext?: CallLaunchContext | null,
    ) => {
      const targetRoomId = roomId?.trim();
      if (!targetRoomId) return;
      if (isRemoteGroupCallHoldActive()) {
        /**
         * #2456: if it's *another* tab of this browser holding the call (not this one
         * refreshing itself), ask it to actually leave via the same real `leave()` path the
         * "hangup elsewhere" button already uses — proven reliable, unlike the SFU-side
         * identity-based eviction `enterWithKind` also attempts, which depends on parsing
         * LiveKit participant identity/metadata and has been unreliable in practice. This isn't
         * awaited — #2456 D1's tab-scoped LiveKit identity means a brief overlap while the other
         * tab's leave completes is harmless, not a silent kick.
         */
        if (!inSessionRef.current) {
          requestRemoteGroupCallLeave();
        }
        void refreshRoomCall(
          kind,
          targetRoomId,
          spaceSlug,
          threadRootEventId,
          authToken,
          launchContext,
        );
        return;
      }
      setPendingRefreshDeviceConfirm({
        kind,
        roomId: targetRoomId,
        spaceSlug: spaceSlug?.trim() ?? null,
        threadRootEventId,
        authToken: authToken?.trim() || boundAuthToken,
        launchContext: launchContext ?? null,
      });
    },
    [refreshRoomCall, boundAuthToken],
  );

  const confirmRefreshDevice = React.useCallback(() => {
    const pending = pendingRefreshDeviceConfirm;
    if (!pending) return;
    setPendingRefreshDeviceConfirm(null);
    void refreshRoomCall(
      pending.kind,
      pending.roomId,
      pending.spaceSlug,
      pending.threadRootEventId,
      pending.authToken,
      pending.launchContext,
    );
  }, [pendingRefreshDeviceConfirm, refreshRoomCall]);

  const cancelRefreshDevice = React.useCallback(() => {
    setPendingRefreshDeviceConfirm(null);
  }, []);

  const { clearCallStatus } = callReactions;
  const leaveCall = React.useCallback(
    async (options?: { markDismissed?: boolean }) => {
      const markDismissed = options?.markDismissed ?? true;
      if (markDismissed) {
        const dismissedRoomId =
          activeRoomId?.trim() ||
          callContextRef.current?.roomId.trim() ||
          boundRoomId?.trim() ||
          null;
        userDismissedCallRef.current = true;
        markCallDismissedByUser(dismissedRoomId);
      }
      clearCallResumeSnapshot();
      resumeAttemptAtRef.current = null;
      resumeAttemptKeyRef.current = null;
      lastPersistedResumeSignatureRef.current = null;
      restoreInProgressRef.current = false;
      resumedAwayRoomRef.current = null;
      setPendingJoin(null);
      clearCallStatus();
      await call.leave();
    },
    [activeRoomId, boundRoomId, call, clearCallStatus],
  );

  /**
   * #2456 D2 scenario 0's "Leave & Join" confirm action. `activeRoomId` only clears via the
   * effect below reacting to `callState === 'idle'`, not synchronously when `leave()`'s promise
   * resolves — awaiting it and immediately joining would race that (same reasoning as
   * `space-call-join-hero-banner.tsx`'s `pendingCallSwitch`, which predates this and follows the
   * identical pattern).
   */
  const [pendingRoomSwitchJoin, setPendingRoomSwitchJoin] =
    React.useState<PendingRoomSwitchConfirm | null>(null);

  const confirmRoomSwitch = React.useCallback(async () => {
    const pending = pendingRoomSwitchConfirm;
    if (!pending) return;
    setPendingRoomSwitchConfirm(null);
    setPendingRoomSwitchJoin(pending);
    /** #2456 D2d: the blocking call is in another tab — ask it to leave instead of leaving our
     * own (nonexistent) session. This tab was never in a call, so there's nothing to await:
     * the effect below fires as soon as `activeRoomId` already matches the target (which it
     * typically does immediately, since the room the "Join call" button belongs to is usually
     * already bound). */
    if (pending.crossTab) {
      requestRemoteGroupCallLeave();
      return;
    }
    try {
      await leaveCall();
    } catch {
      setPendingRoomSwitchJoin((prev) => (prev === pending ? null : prev));
    }
  }, [pendingRoomSwitchConfirm, leaveCall, activeRoomId]);

  const cancelRoomSwitch = React.useCallback(() => {
    setPendingRoomSwitchConfirm(null);
    /** Defensive: if a pending switch is somehow still set (e.g. the crossTab path is waiting on
     * `activeRoomId` to converge and never does), don't leave it dangling — this doesn't
     * currently fire from the UI since the dialog disables Cancel while `pendingRoomSwitchJoin`
     * is set, but keeps this callback correct if that changes. */
    setPendingRoomSwitchJoin(null);
  }, []);

  const firePendingRoomSwitchJoin = React.useCallback(
    (pending: PendingRoomSwitchConfirm) => {
      setPendingRoomSwitchJoin((prev) => (prev === pending ? null : prev));
      if (pending.mode === 'refresh') {
        void refreshRoomCall(
          pending.kind,
          pending.targetRoomId,
          pending.targetSpaceSlug,
          pending.threadRootEventId,
          pending.targetAuthToken,
          pending.launchContext,
        );
      } else {
        /** Deliberately `joinRoomAfterGuardsPass`, not `startAudioForRoom`/`startVideoForRoom` —
         * see that function's doc comment for why re-running the pin/remote-hold guards here
         * caused the "sometimes doesn't start" bug. */
        joinRoomAfterGuardsPass(
          pending.kind,
          pending.targetRoomId,
          pending.targetSpaceSlug,
          pending.threadRootEventId,
          pending.targetAuthToken,
          pending.launchContext,
        );
      }
    },
    [refreshRoomCall, joinRoomAfterGuardsPass],
  );

  React.useEffect(() => {
    if (!pendingRoomSwitchJoin) return;
    const blocked =
      activeRoomId?.trim() &&
      activeRoomId.trim() !== pendingRoomSwitchJoin.targetRoomId;
    if (blocked) {
      /** Last-resort safety net, not the fix for anything: the real reliability fix is
       * `joinRoomAfterGuardsPass` bypassing the stale remote-hold re-check above. This timer
       * only exists so the confirm dialog can never get stuck busy forever if `activeRoomId`
       * genuinely never converges to the target room (an edge case we haven't observed, not a
       * known failure mode) — it gives up and releases the dialog rather than guessing the join
       * succeeded, so the user can see nothing happened and retry. */
      const releaseTimer = window.setTimeout(() => {
        setPendingRoomSwitchJoin((prev) =>
          prev === pendingRoomSwitchJoin ? null : prev,
        );
      }, 15_000);
      return () => window.clearTimeout(releaseTimer);
    }
    firePendingRoomSwitchJoin(pendingRoomSwitchJoin);
  }, [pendingRoomSwitchJoin, activeRoomId, firePendingRoomSwitchJoin]);

  const showFloatingDock = inSession || call.recordingStatus === 'uploading';
  const holdsMatrixSyncForCall =
    inSession ||
    call.recordingStatus === 'uploading' ||
    pendingJoin != null ||
    restoreInProgressRef.current ||
    call.isCallRecovering;

  React.useEffect(() => {
    setGroupCallSessionActive(
      holdsMatrixSyncForCall,
      holdsMatrixSyncForCall
        ? callContextRef.current?.roomId ?? activeRoomId
        : null,
    );
  }, [holdsMatrixSyncForCall, activeRoomId]);

  React.useEffect(() => {
    return () => {
      setGroupCallSessionActive(false);
    };
  }, []);

  /** #2456 D2d: another tab of this browser asked us to leave (cross-tab room switch). This
   * tab's user didn't dismiss anything — another tab is taking over the call — so don't mark
   * dismissal here; doing so would wrongly suppress resume/join affordances for this room in
   * *this* tab afterward. */
  React.useEffect(() => {
    return subscribeGroupCallPleaseLeave(() => {
      void leaveCall({ markDismissed: false });
    });
  }, [leaveCall]);

  return {
    bindRoomContext,
    boundRoomId,
    boundSpaceSlug,
    activeRoomId,
    activeSpaceSlug,
    pinnedCallSpaceSlug,
    dockMode,
    setDockMode,
    showFloatingDock,
    savedCapture,
    dismissSavedCapture,
    startAudioForRoom,
    startVideoForRoom,
    pendingRoomSwitchConfirm,
    confirmRoomSwitch,
    cancelRoomSwitch,
    /** #2456: true from the confirm click until the actual leave-then-join for that switch has
     * fired — the confirm dialog stays open (busy, buttons disabled) through this window instead
     * of vanishing the instant you click, with nothing visible happening until the join lands. */
    isRoomSwitchPending: Boolean(pendingRoomSwitchJoin),
    refreshCall,
    pendingRefreshDeviceConfirm,
    confirmRefreshDevice,
    cancelRefreshDevice,
    ...call,
    ...callReactions,
    setMicrophoneMuted,
    setCameraMuted,
    toggleAway,
    /** #2563: for the "This space" tile before its background is drawn. */
    callSpaceLogoUrl: callSpace?.logoUrl ?? null,
    onBackgroundMenuOpen,
    /** #2563: the member's own background images on this device. */
    backgroundUploads,
    leave: leaveCall,
  };
}

export type GlobalCallDockValue = ReturnType<typeof useGlobalCallDockValue>;

export function GlobalCallDockProvider({
  children = null,
  headless = false,
}: {
  children?: React.ReactNode;
  /** Publish call state without wrapping the page (loaded after first paint). */
  headless?: boolean;
}) {
  const value = useGlobalCallDockValue();
  React.useEffect(() => {
    publishCallDock(value);
  });
  if (headless) return null;
  return (
    <CallConnectionQualityProvider value={value.connectionQuality}>
      {children}
    </CallConnectionQualityProvider>
  );
}

export { useGlobalCallDock } from './global-call-dock-api';
