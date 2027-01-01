'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as MatrixSdk from 'matrix-js-sdk';
import { ClientEvent, RoomEvent } from 'matrix-js-sdk';
import type { RoomMessageEventContent } from 'matrix-js-sdk/lib/@types/events';
import type { LocalVideoTrack, Room as LiveKitRoom } from 'livekit-client';
import {
  ConnectionState,
  LocalAudioTrack,
  RoomEvent as LiveKitRoomEvent,
  Track,
  TrackEvent,
} from 'livekit-client';
import {
  type CallCameraDevice,
  type CallCameraDeviceNotice,
  constraintDeviceId,
  listCallCameras,
  persistSavedCallCamera,
  pickFallbackCamera,
  preferredCameraForCapture,
  readSavedCallCamera,
  resolvePreferredCamera,
  sameCallCameras,
  type SavedCallCamera,
  waitForCameraRecovery,
} from './call-camera-device';
import { voicePresetRestartOptions } from './call-audio-device';
import { useCallMicrophoneDevice } from './use-call-microphone-device';
import { useCallSpeakerDevice } from './use-call-speaker-device';
import { useCallConnectionQuality } from './use-call-connection-quality';
import {
  CALL_BACKGROUND_EFFECT_NONE,
  CALL_BACKGROUND_FALLBACK_BLUR,
  type CallBackgroundEffect,
  type CallBackgroundEffectStatus,
  createCallBackgroundFrameDropDetector,
  isCallBackgroundEffectActive,
  persistCallBackgroundEffect,
  processorModeForEffect,
  readStoredCallBackgroundEffect,
  serializeCallBackgroundEffect,
  supportsCallBackgroundEffects,
} from './call-background-effect';
import {
  attachCallBackgroundProcessor,
  CallBackgroundImageError,
  type CallBackgroundProcessorHooks,
  getCallBackgroundProcessor,
  recoverCameraWithoutProcessor,
  switchCallBackgroundEffect,
  warmUpCallBackgroundEffect,
} from './call-background-processor';
import {
  type BackgroundReconcileOutcome,
  type BackgroundReconcilePass,
  createBackgroundReconciler,
} from './call-background-reconciler';
import { publishScreenShare } from './screenshare-publish-settings';
import {
  MATRIX_RTC_SESSION_EVENT,
  type MatrixRtcSessionLike,
} from './matrix-rtc-events';
import { useMatrix } from '../providers/matrix-provider';
import { matrixMemberDisplayLabel } from '../../matrix-member-display';
import {
  isDeviceNotFoundGroupCallError,
  isDocumentPictureInPictureWindowOpen,
  isPermissionLikeGroupCallError,
  resolveMatrixSpeakerDisplayName,
} from './space-group-call-utils';
import {
  logGroupCallSessionEnd,
  logSpaceGroupCallEvent,
} from './space-group-call-telemetry';
import {
  recordMatrixCallSessionError,
  resetMatrixCallSessionMetrics,
} from './matrix-call-session-metrics';
import { isMatrixCallDebugEnabled } from '../matrix-webrtc-env';
import type { CallMembershipRef } from './call-reactions';
import {
  createCallRecording,
  startBrowserCallTranscription,
  uploadRecordedCallArtifact,
  uploadRecordedCallArtifactWithRetry,
} from './call-recording';
import {
  evaluateCallRecordingCaptureLimits,
  type CallRecordingLimitWarningCode,
} from '../../../assets/call-recording-limits';
import { downloadCallRecordingBackup } from '../../../assets/client/call-recording-local-backup';
import { CALL_RECORDING_MIN_FILE_SIZE_BYTES } from '../../../assets/call-recording-constants';
import type {
  SpaceGroupCallCaptureMode,
  SpaceGroupCallRecordingStatus,
  SpaceGroupCallState,
} from './space-group-call-state';
import {
  CALL_CAPTURE_NOTICE_TYPE,
  resolveActiveRoomCaptureFromEvents,
  resolveCaptureConsent,
  resolveLocalCaptureConsent,
  type SpaceGroupCallCaptureConsent,
} from './call-capture-consent';
import {
  buildScreenshareTakeoverContent,
  isScreenshareTakeoverEvent,
  resolveIncomingScreenshareTakeover,
  resolveScreenshareTakeoverOutcome,
  type ScreenshareTakeoverIncoming,
} from './screenshare-takeover';
import {
  bindScreenshareStreamStopHandlers,
  clearOrphanedMatrixScreenshareStreams,
  screenshareStreamHasTabAudio,
  screenshareStreamIsBrowserTab,
  withEnhancedScreenshareCapture,
  type CallScreenshareSurfaceMode,
} from './screenshare-capture';
import {
  isLocalCameraPermissionDenied,
  requestLocalCameraAccess,
} from './call-camera-access';
import {
  applyScreenShareCaptureRootRestrictionWithRetry,
  clearScreenShareCaptureRootRestriction,
} from './screenshare-capture-exclusion';
import { applyScreenshareTrackContentHints } from './screenshare-voice-boost';
import {
  nextPinnedUploadContext,
  resolveRecordingUploadSpaceSlug,
} from './call-recording-upload-context';
import {
  clearPersistedPendingRecordingUpload,
  persistPendingRecordingUpload,
  restorePendingRecordingUpload,
} from './call-recording-upload-persistence';
import {
  CALL_MOBILE_VIEWPORT_MAX_PX,
  isCallMobileViewport,
} from './call-mobile-screenshare-policy';
import type { SpaceGroupCallVoiceProcessingPreset } from './voice-processing-constraints';
import { constraintsForVoicePreset } from './voice-processing-constraints';
import {
  resolveLivekitJwtServiceUrl,
  fetchLivekitConnectCredentials,
} from './livekit-jwt';
import { getTabId } from '../matrix-tab-id';
import {
  getRemoteGroupCallHold,
  releaseGroupCallHoldOnPageHide,
} from './active-group-call-registry';
import {
  sendCallLeaveWithKeepalive,
  pageLeavesToSend,
  type OwedCallLeave,
} from './call-page-leave';
import {
  activeSpeakerKeyFromRoom,
  attachLiveKitRoomMediaListeners,
  attachLiveKitRtcDebugListeners,
  createLiveKitRoom,
  getRemoteScreenshareOwnerFromRoom,
  isLocalScreenshareActiveInRoom,
  isRemoteScreenshareActiveInRoom,
  localPreviewStreamFromRoom,
  sameLocalPreviewTracks,
  matrixUserIdFromLiveKitParticipant,
  participantHasLiveCamera,
  publishMutedMicrophone,
  newMicrophoneRequests,
  requestMicrophoneMuted,
  type MicrophoneRequests,
  readParticipantsFromLiveKitRoom,
  readParticipantsFromRtcMemberships,
  syncLocalMuteStateFromRoom,
  waitForRtcSessionJoined,
} from './livekit-call-helpers';
export type { SpaceGroupCallState } from './space-group-call-state';
export type {
  SpaceGroupCallCaptureMode,
  SpaceGroupCallRecordingStatus,
} from './space-group-call-state';
export type { SpaceGroupCallCaptureConsent } from './call-capture-consent';

/**
 * Gated by `hypha.callDebug` (see `isMatrixCallDebugEnabled`) — used to trace
 * active-speaker focus switching and screenshare-takeover signaling, both of
 * which are hard to reproduce/repro-log after the fact.
 */
function logCallDebug(step: string, extra?: Record<string, unknown>) {
  if (!isMatrixCallDebugEnabled()) return;
  console.info('[hypha.group_call.debug] ' + step, extra);
}

export type SpaceGroupCallErrorCode =
  | 'NO_CLIENT'
  | 'NO_ROOM'
  | 'NOT_READY'
  | 'PERMISSION_DENIED'
  | 'DEVICE_NOT_FOUND'
  | 'CONNECT_STALL'
  | 'WEBRTC_FAILED'
  | 'UNKNOWN';

type MatrixClientWithMatrixRtc = MatrixSdk.MatrixClient & {
  matrixRTC: {
    getRoomSession: (room: MatrixSdk.Room) => MatrixRtcSessionLike;
  };
};

function getMatrixRtcSession(
  client: MatrixSdk.MatrixClient,
  matrixRoom: MatrixSdk.Room,
): MatrixRtcSessionLike {
  return (client as MatrixClientWithMatrixRtc).matrixRTC.getRoomSession(
    matrixRoom,
  );
}

function localScreenshareStreamFromLiveKitRoom(
  lkRoom: LiveKitRoom,
): MediaStream | null {
  const pub = lkRoom.localParticipant.getTrackPublication(
    Track.Source.ScreenShare,
  );
  const videoTrack = pub?.track?.mediaStreamTrack;
  if (!videoTrack) return null;
  const tracks: MediaStreamTrack[] = [videoTrack];
  const audioPub = lkRoom.localParticipant.getTrackPublication(
    Track.Source.ScreenShareAudio,
  );
  const audioTrack = audioPub?.track?.mediaStreamTrack;
  if (audioTrack) tracks.push(audioTrack);
  return new MediaStream(tracks);
}

/** Stop local A/V publish without leaving the MatrixRTC session (tab transfer). */
async function stopLiveKitLocalPublishing(lkRoom: LiveKitRoom): Promise<void> {
  const steps: Array<() => unknown> = [
    () => lkRoom.localParticipant.setScreenShareEnabled(false),
    () => lkRoom.localParticipant.setMicrophoneEnabled(false),
    () => lkRoom.localParticipant.setCameraEnabled(false),
  ];
  for (const step of steps) {
    try {
      await Promise.resolve(step());
    } catch (err) {
      if (process.env.NODE_ENV === 'development') {
        console.debug(
          '[hypha.group_call] stopLiveKitLocalPublishing step rejected',
          err,
        );
      }
    }
  }
}

/*
 * Screenshare capture / publish options live in `screenshare-publish-settings.ts` (#2742): up to
 * 1440p, smaller copies picked from the shared size. A low fallback copy always exists (#2425
 * decision 31).
 */

const CAPTURE_START_STALL_MS = 10_000;
/** Minimum time capture must run before finalize produces a non-empty blob. */
const CAPTURE_MIN_DURATION_MS = 2_000;
const CAPTURE_LIMIT_CHECK_MS = 15_000;

type PendingRecordingUpload = {
  blob: Blob;
  mimeType: string;
  callSessionId: string;
  spaceSlug: string;
  roomId: string;
  authToken: string;
  transcriptText?: string;
  startedAt: string;
  endedAt: string;
  launchContext?: {
    signalTitle?: string;
    signalSlug?: string;
    threadRootEventId?: string;
  };
};

function isCaptureEligibleCallState(state: SpaceGroupCallState): boolean {
  return state === 'connected' || state === 'awaiting_media';
}

function abortStaleJoinAttempt(
  setCallState: (state: SpaceGroupCallState) => void,
) {
  setCallState('idle');
}

function abortInFlightJoin(
  joinEpochRef: { current: number },
  isJoiningRef: { current: boolean },
) {
  joinEpochRef.current += 1;
  isJoiningRef.current = false;
}

const ROOM_CALL_PERMISSION_REPAIR_TIMEOUT_MS = 30_000;
/**
 * Debounce for the UI spotlight/focus handoff. LiveKit's `activeSpeakers`
 * ranking flips on raw instantaneous audio level (cross-talk, coughs) far
 * faster than a human would call it a handoff — mirror what real moderators
 * do: a challenger must hold the lead continuously for this long before
 * taking the floor.
 */
const ACTIVE_SPEAKER_MIN_LEAD_MS = 900;
/**
 * The current focused speaker keeps the floor until they've been absent
 * from `activeSpeakers` (i.e. actually gone quiet) for this long — not just
 * briefly outranked while still talking.
 */
const ACTIVE_SPEAKER_SILENCE_GRACE_MS = 600;
const VOICE_PROCESSING_PRESET_KEY = 'hypha-group-call-voice-processing-v1';
const CALL_CAPTURE_NOTICE_BODY = 'Hypha call capture notice';

export type SpaceGroupCallLaunchContext = {
  signalTitle?: string;
  signalSlug?: string;
  threadRootEventId?: string;
  roomTitle?: string;
};

export type SpaceGroupCallOptions = {
  authToken?: string | null;
  spaceSlug?: string | null;
  /** Fired after call recording/transcript artifacts are persisted successfully. */
  onCallArtifactsUploaded?: (params: {
    spaceSlug: string;
    roomId: string;
    /** What was actually stored; `null` when the capture finished with nothing to upload. */
    saved: 'recording' | 'transcript' | null;
  }) => void;
  /** Optional launch context (signal title, thread root) for Space Memory display. */
  getCallLaunchContext?: () => SpaceGroupCallLaunchContext | null;
  /**
   * #2857: asked at each join. True publishes the microphone muted (someone Away rejoining
   * after a reload or "Reconnect video" must not be heard for a moment).
   */
  shouldJoinMicMuted?: (roomId: string) => boolean;
};
export type { SpaceGroupCallVoiceProcessingPreset } from './voice-processing-constraints';

/** #2563: late-finishing effect starts tolerated per choice before reporting failure. */
const MAX_LATE_BACKGROUND_STARTS = 2;

function readVoiceProcessingPreset(): SpaceGroupCallVoiceProcessingPreset {
  if (typeof window === 'undefined') return 'standard';
  try {
    const raw = window.localStorage
      .getItem(VOICE_PROCESSING_PRESET_KEY)
      ?.trim();
    if (raw === 'standard' || raw === 'voice_isolation') {
      return raw;
    }
    if (raw === 'music') {
      return 'standard';
    }
  } catch {
    // ignore persistence read failures
  }
  return 'standard';
}

function persistVoiceProcessingPreset(
  preset: SpaceGroupCallVoiceProcessingPreset,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PROCESSING_PRESET_KEY, preset);
  } catch {
    // ignore persistence write failures
  }
}

/**
 * Applies a voice preset both to the currently published mic track (so the
 * change is audible immediately) and to the room's `audioCaptureDefaults`
 * (so a *new* track — e.g. from a mid-call input device switch — also picks
 * up the preset instead of falling back to whatever constraints the room was
 * created with).
 *
 * Chromium only honors `autoGainControl` / `echoCancellation` /
 * `noiseSuppression` at `getUserMedia()` time — `applyConstraints()` on an
 * already-live track accepts these silently but does not actually change
 * them. `restartTrack()` stops the current track and re-acquires a fresh one
 * via `getUserMedia()` with the new constraints, which is the only reliable
 * way to change them mid-call.
 */
async function applyVoiceProcessingPresetToRoom(
  lkRoom: LiveKitRoom,
  preset: SpaceGroupCallVoiceProcessingPreset,
): Promise<void> {
  const constraints = constraintsForVoicePreset(preset);
  lkRoom.options.audioCaptureDefaults = {
    ...lkRoom.options.audioCaptureDefaults,
    ...constraints,
  };
  const micTrack = lkRoom.localParticipant.getTrackPublication(
    Track.Source.Microphone,
  )?.track;
  if (micTrack instanceof LocalAudioTrack) {
    // #2797: keep the member's microphone. Without a `deviceId` livekit restarts on the default.
    await micTrack
      .restartTrack(
        voicePresetRestartOptions(constraints, micTrack.constraints.deviceId),
      )
      .catch(() => undefined);
  } else if (micTrack) {
    await micTrack.mediaStreamTrack
      .applyConstraints(constraints)
      .catch(() => undefined);
  }
}

async function tryRepairRoomCallPermissions(
  authToken: string | null | undefined,
  spaceSlug: string | null | undefined,
  roomId: string,
): Promise<boolean> {
  const token = authToken?.trim();
  const slug = spaceSlug?.trim();
  if (!token || !slug) return false;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, ROOM_CALL_PERMISSION_REPAIR_TIMEOUT_MS);
  try {
    const response = await fetch('/api/matrix/room-call-permissions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ roomId, spaceSlug: slug }),
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
    } | null;
    return data?.ok === true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return false;
    }
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

const NO_CALL_MEMBERSHIPS: CallMembershipRef[] = [];

/** `callSessionId` for correlation; must not use `Math.random()` (CodeQL / GAS-weak-randomness). */
function newCallSessionId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(16);
    c.getRandomValues(buf);
    buf[6] = (buf[6]! & 0x0f) | 0x40;
    buf[8] = (buf[8]! & 0x3f) | 0x80;
    const hex = [...buf].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(
      12,
      16,
    )}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }
  throw new Error(
    'crypto.getRandomValues is not available (required for call session id)',
  );
}

export function useSpaceGroupCall(
  roomId: string | null,
  options: SpaceGroupCallOptions = {},
) {
  const { client } = useMatrix();
  const {
    authToken = null,
    spaceSlug = null,
    onCallArtifactsUploaded,
    getCallLaunchContext,
    shouldJoinMicMuted,
  } = options;
  const latestAuthTokenRef = useRef<string | null>(authToken?.trim() || null);
  const latestSpaceSlugRef = useRef<string | null>(spaceSlug?.trim() || null);
  /** Pinned at connect so upload still works if chat panel unbinds mid-call. */
  const pinnedUploadContextRef = useRef<{
    authToken: string;
    spaceSlug: string;
    roomId: string;
  } | null>(null);
  const onCallArtifactsUploadedRef = useRef(onCallArtifactsUploaded);
  const getCallLaunchContextRef = useRef(getCallLaunchContext);
  const shouldJoinMicMutedRef = useRef(shouldJoinMicMuted);
  shouldJoinMicMutedRef.current = shouldJoinMicMuted;

  const [callState, setCallState] = useState<SpaceGroupCallState>('idle');
  const [errorCode, setErrorCode] = useState<SpaceGroupCallErrorCode | null>(
    null,
  );
  /** Read inside the fail-open timer below without adding `errorCode` to that effect's deps —
   * that effect resets several other states unconditionally on every run, so re-running it on
   * every error transition (not just NOT_READY) would cause extra flicker. */
  const errorCodeRef = useRef(errorCode);
  errorCodeRef.current = errorCode;
  const [threadContext, setThreadContext] = useState<{
    threadRootEventId: string;
  } | null>(null);
  const [callKind, setCallKind] = useState<'audio' | 'video' | null>(null);
  const [participantCount, setParticipantCount] = useState(0);
  const [isScreensharing, setIsScreensharing] = useState(false);
  const isScreensharingRef = useRef(false);
  isScreensharingRef.current = isScreensharing;
  const screenshareMutationRef = useRef<Promise<void>>(Promise.resolve());
  const screenshareStopHandlersCleanupRef = useRef<(() => void) | null>(null);
  const screenshareSurfaceModeRef =
    useRef<CallScreenshareSurfaceMode>('browser');
  /** #2740: reports why the current share start failed (the browser's error name). */
  const screenshareStartErrorRef = useRef<((errorName: string) => void) | null>(
    null,
  );
  const setScreensharingEnabledRef = useRef<
    (enabled: boolean) => Promise<void>
  >(async () => undefined);
  const [screenshareTakeoverIncoming, setScreenshareTakeoverIncoming] =
    useState<ScreenshareTakeoverIncoming | null>(null);
  const [screenshareTakeoverPendingId, setScreenshareTakeoverPendingId] =
    useState<string | null>(null);
  const [screenshareTakeoverDenied, setScreenshareTakeoverDenied] =
    useState(false);
  const screenshareTakeoverPendingIdRef = useRef<string | null>(null);
  /** Dedupes `screenshare-takeover:timeline-sync` debug logs — the timeline
   * fires on every room event (chat messages included), not just takeover
   * ones, so log only when the takeover-relevant fields actually change. */
  const screenshareTakeoverDebugSignatureRef = useRef<string | null>(null);
  const [localPreviewStream, setLocalPreviewStream] =
    useState<MediaStream | null>(null);
  const [voiceProcessingPreset, setVoiceProcessingPresetState] =
    useState<SpaceGroupCallVoiceProcessingPreset>('standard');
  const voiceProcessingPresetRef =
    useRef<SpaceGroupCallVoiceProcessingPreset>('standard');
  /** #2563: background effect on the local camera (stored per device, default none). */
  const [backgroundEffect, setBackgroundEffectState] =
    useState<CallBackgroundEffect>(CALL_BACKGROUND_EFFECT_NONE);
  const backgroundEffectRef = useRef<CallBackgroundEffect>(
    CALL_BACKGROUND_EFFECT_NONE,
  );
  const [backgroundEffectStatus, setBackgroundEffectStatus] =
    useState<CallBackgroundEffectStatus>('idle');
  const [backgroundEffectSlow, setBackgroundEffectSlow] = useState(false);
  const [backgroundEffectSupported, setBackgroundEffectSupported] =
    useState(false);
  const backgroundEffectSupportedRef = useRef(false);
  /** Drawn background of the call's space (`blob:` URL), set by the UI layer; null until ready. */
  const [spaceBackgroundImage, setSpaceBackgroundImageState] = useState<
    string | null
  >(null);
  const spaceBackgroundImageRef = useRef<string | null>(null);
  /** The member's images on this device by id (`blob:` URLs), set by the UI layer once loaded. */
  const uploadedBackgroundImagesRef = useRef<Readonly<
    Record<string, string>
  > | null>(null);
  /**
   * #2857: the member's microphone requests in each room; one still starting follows the latest.
   * By room: one the call before left unanswered must not hold up the next call's.
   */
  const microphoneRequestsRef = useRef(
    new WeakMap<LiveKitRoom, MicrophoneRequests>(),
  );
  /** Bumped on every camera on/off request and on cleanup; a pending effect start checks it. */
  const cameraRequestEpochRef = useRef(0);
  /** The camera state the latest request asked for; recovery follows it (#2563). */
  const cameraRequestedOnRef = useRef(false);
  const backgroundFrameDropDetectorRef = useRef(
    createCallBackgroundFrameDropDetector(),
  );
  /** Room whose camera the effect follows (set on camera-on, before the join completes). */
  const backgroundRoomRef = useRef<LiveKitRoom | null>(null);
  /** The pass, set below; the reconciler calls it through this ref. */
  const reconcileBackgroundEffectOnceRef =
    useRef<BackgroundReconcilePass | null>(null);
  /** One ordered path for every effect change (see `call-background-reconciler.ts`). */
  const backgroundReconcilerRef = useRef(
    createBackgroundReconciler(
      (trigger, isSuperseded) =>
        reconcileBackgroundEffectOnceRef.current?.(trigger, isSuperseded) ??
        Promise.resolve('done'),
      { epoch: () => cameraRequestEpochRef.current },
    ),
  );
  /** #2789: the cameras on this device (ids and labels once camera permission is granted). */
  const [cameraDevices, setCameraDevices] = useState<CallCameraDevice[]>([]);
  const cameraDevicesRef = useRef<CallCameraDevice[]>([]);
  /** The device the camera track captures from; null without a camera track. */
  const [activeCameraDeviceId, setActiveCameraDeviceId] = useState<
    string | null
  >(null);
  /** The member's stored camera; null = browser default. Only the member changes it. */
  const [savedCamera, setSavedCamera] = useState<SavedCallCamera | null>(null);
  const savedCameraRef = useRef<SavedCallCamera | null>(null);
  const [cameraSwitching, setCameraSwitching] = useState(false);
  const [cameraDeviceNotice, setCameraDeviceNotice] =
    useState<CallCameraDeviceNotice | null>(null);
  /** Camera switches and device-change handling run one at a time, in order. */
  const cameraDeviceChainRef = useRef<Promise<unknown>>(Promise.resolve());
  /** A camera that failed to open; not retried automatically until the device list changes. */
  const failedCameraDeviceIdRef = useRef<string | null>(null);
  const [
    unsupportedVoiceProcessingConstraints,
    setUnsupportedVoiceProcessingConstraints,
  ] = useState<{
    autoGainControl: boolean;
    echoCancellation: boolean;
    noiseSuppression: boolean;
  } | null>(null);
  const [isMicrophoneMuted, setIsMicrophoneMuted] = useState(false);
  const [isLocalVideoMuted, setIsLocalVideoMuted] = useState(true);
  /** Active LiveKit room for UI (tiles); cleared on leave. */
  const [room, setRoom] = useState<LiveKitRoom | null>(null);
  /** Bumps when LiveKit tracks / participants change (re-render stage). */
  const [feedVersion, setFeedVersion] = useState(0);
  /** Active speaker identity from LiveKit; optional UI highlight. */
  const [callSessionId, setCallSessionId] = useState<string | null>(null);
  const [callMemberships, setCallMemberships] =
    useState<CallMembershipRef[]>(NO_CALL_MEMBERSHIPS);
  /** Debounced spotlight/focus key — see `syncActiveSpeakerFromRoom`. */
  const [activeSpeakerKey, setActiveSpeakerKey] = useState<string | null>(null);
  /** Latest debounced spotlight key (avoids stale closure); mirrors `activeSpeakerKey`. */
  const activeSpeakerKeyRef = useRef<string | null>(null);
  /** Raw, undebounced instantaneous top speaker — used for transcript attribution, where accuracy matters more than UI stability. */
  const rawActiveSpeakerKeyRef = useRef<string | null>(null);
  const activeSpeakerCandidateKeyRef = useRef<string | null>(null);
  const activeSpeakerCandidateSinceRef = useRef<number | null>(null);
  const activeSpeakerFocusedSilentSinceRef = useRef<number | null>(null);
  const activeSpeakerCommitTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  /** Screenshare-only failure (does not end the call). */
  const [screenshareErrorCode, setScreenshareErrorCode] =
    useState<SpaceGroupCallErrorCode | null>(null);
  const [screenshareTabAudioMissing, setScreenshareTabAudioMissing] =
    useState(false);
  const [cameraAccessBlocked, setCameraAccessBlocked] = useState(false);
  const [recordingStatus, setRecordingStatus] =
    useState<SpaceGroupCallRecordingStatus>('idle');
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [recordingWarning, setRecordingWarning] = useState<{
    code: CallRecordingLimitWarningCode;
    remainingMinutes: number;
    remainingSizeMb: number;
  } | null>(null);
  const [canRetryRecordingUpload, setCanRetryRecordingUpload] = useState(false);
  const [capturePreference, setCapturePreference] = useState<
    Exclude<SpaceGroupCallCaptureMode, 'none'>
  >('recording_with_transcript');
  const [capturePreferenceSelected, setCapturePreferenceSelected] =
    useState(false);
  const [captureMode, setCaptureMode] =
    useState<SpaceGroupCallCaptureMode>('none');
  const [activeRoomCapture, setActiveRoomCapture] =
    useState<SpaceGroupCallCaptureConsent | null>(null);

  const liveKitRoomRef = useRef<LiveKitRoom | null>(null);
  const rtcSessionRef = useRef<MatrixRtcSessionLike | null>(null);
  /**
   * Tracks async LiveKit disconnect + MatrixRTC leave so a fast re-enter can await
   * teardown and avoid racing the SDK.
   */
  const leaveInFlightRef = useRef<Promise<void> | null>(null);
  /** #3043: set before the membership is published, cleared once its removal is confirmed. */
  const owedLeavesRef = useRef(new Map<MatrixRtcSessionLike, OwedCallLeave>());
  /** The room of a join under way, in `liveKitRoomRef` only once it succeeds. */
  const joiningLiveKitRoomRef = useRef<LiveKitRoom | null>(null);
  const leaveRtcSession = useCallback(async (session: MatrixRtcSessionLike) => {
    const owed = owedLeavesRef.current.get(session);
    const left = await session.leaveRoomSession(5000);
    /** Joined again meanwhile: that one is still owed. */
    if (left && owedLeavesRef.current.get(session) === owed) {
      owedLeavesRef.current.delete(session);
    }
  }, []);
  const isJoiningRef = useRef(false);
  /** The join epoch that set `isJoiningRef` and the call state: a stale join leaves a newer one's alone. */
  const joinStateOwnerRef = useRef(0);
  /** Batches rapid track events into one React update per frame. */
  const feedUpdateRafRef = useRef<number | null>(null);
  const lastJoinKindRef = useRef<'audio' | 'video' | null>(null);
  const lastThreadRootEventIdRef = useRef<string | undefined>(undefined);
  const joinStartedAtRef = useRef<number | null>(null);
  const callSessionStartedAtRef = useRef<number | null>(null);
  const lastRoomIdForTelemetryRef = useRef<string | null>(null);
  const activeCallRoomIdRef = useRef<string | null>(null);
  const liveKitListenerCleanupRef = useRef<(() => void) | null>(null);
  /**
   * Bumped when starting a join — stale async join must not run success paths
   * after forced cleanup.
   */
  const joinEpochRef = useRef(0);
  const recordingGenerationRef = useRef(0);
  const recordingFinalizeInFlightRef = useRef(false);
  const recordingFinalizeGenerationRef = useRef<number | null>(null);
  const captureBootstrapInFlightRef = useRef(false);
  const recordingRuntimeRef = useRef<{
    generation: number;
    mode: SpaceGroupCallCaptureMode;
    pauseRecorder?: () => void;
    resumeRecorder?: () => void;
    stopRecorder?: () => Promise<Blob>;
    pauseTranscript?: () => Promise<void> | void;
    resumeTranscript?: () => void;
    stopTranscript: () => Promise<string> | string;
    mimeType?: string;
    hasVideoRecording: boolean;
    startedAt: string;
    recordedRoomId: string;
  } | null>(null);
  const pendingRecordingUploadRef = useRef<PendingRecordingUpload | null>(null);
  const captureModeRef = useRef<SpaceGroupCallCaptureMode>('none');
  const [isCallRecovering, setIsCallRecovering] = useState(false);
  const [remoteMediaStall] = useState(false);
  const [remoteMediaWarming] = useState(false);
  const [turnServerUnavailable] = useState(false);

  const retryRemoteMediaConnection = useCallback(() => {
    /* SFU path: remote media recovery is handled by LiveKit reconnect. */
  }, []);

  const dismissRemoteMediaStallBanner = useCallback(() => {
    /* no-op — stall banners disabled for LiveKit SFU */
  }, []);

  const dismissTurnServerUnavailableBanner = useCallback(() => {
    /* no-op — TURN probe removed from join path */
  }, []);

  const [tabBackgroundWhileInCall, setTabBackgroundWhileInCall] =
    useState(false);
  /**
   * When local user is not in a call, counts participants from MatrixRTC
   * memberships so the UI can show “call in progress” and a Join affordance.
   */
  const [idleRoomParticipantCount, setIdleRoomParticipantCount] = useState(0);
  const [idleInCallUserIds, setIdleInCallUserIds] = useState<string[]>([]);
  /**
   * #2456 D2c: true when *my own* Matrix user already has a (possibly stale) membership in this
   * room's call — distinct from `idleInCallUserIds`, which excludes the local user by design (it
   * drives the generic "others are in a call" banner). Distinguishing "my own tab, another
   * browser tab" (scenario 1, act immediately) from "a different device" (scenario 3, confirm
   * first) is `isRemoteGroupCallHoldActive()` at click time, not this flag — this flag only
   * decides whether to show "Refresh call" instead of "Join call" at all.
   */
  const [selfStaleCallPresence, setSelfStaleCallPresence] = useState(false);
  /**
   * #2456: true once the self-stale-presence check below has actually run against a loaded
   * Matrix room (not just the client/roomId being set). Before this flips true there's a race
   * window — right after opening/switching to a room — where the room object may not be synced
   * locally yet, so `selfStaleCallPresence` is still its stale `false` default even if this
   * user already holds a live session elsewhere. Call UI must stay disabled until this is true,
   * otherwise a click here can silently start a second, duplicate session instead of routing to
   * "Refresh call".
   */
  const [selfPresenceChecked, setSelfPresenceChecked] = useState(false);

  useEffect(() => {
    latestAuthTokenRef.current = authToken?.trim() || null;
  }, [authToken]);

  useEffect(() => {
    latestSpaceSlugRef.current = spaceSlug?.trim() || null;
  }, [spaceSlug]);

  useEffect(() => {
    const inSession =
      callState === 'connected' ||
      callState === 'awaiting_media' ||
      callState === 'connecting' ||
      callState === 'initializing' ||
      callState === 'disconnecting';
    if (!inSession) return;
    const token = latestAuthTokenRef.current;
    const slug = latestSpaceSlugRef.current;
    const activeRoom = roomId?.trim();
    if (!token || !slug || !activeRoom) return;
    pinnedUploadContextRef.current = nextPinnedUploadContext(
      pinnedUploadContextRef.current,
      { authToken: token, spaceSlug: slug, roomId: activeRoom },
    );
  }, [callState, roomId, spaceSlug, authToken]);

  useEffect(() => {
    onCallArtifactsUploadedRef.current = onCallArtifactsUploaded;
  }, [onCallArtifactsUploaded]);

  useEffect(() => {
    getCallLaunchContextRef.current = getCallLaunchContext;
  }, [getCallLaunchContext]);

  useEffect(() => {
    captureModeRef.current = captureMode;
  }, [captureMode]);

  useEffect(() => {
    const restored = restorePendingRecordingUpload();
    if (!restored) return;
    pendingRecordingUploadRef.current = restored;
    setCanRetryRecordingUpload(true);
    setRecordingStatus('error');
    setRecordingError(
      'Recording upload did not complete. Use Retry upload to send it again.',
    );
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (callState !== 'connected') return;
    const mediaQuery = window.matchMedia(
      `(max-width: ${CALL_MOBILE_VIEWPORT_MAX_PX}px)`,
    );
    const stopShareOnMobile = () => {
      const sharing =
        isScreensharingRef.current ||
        isLocalScreenshareActiveInRoom(liveKitRoomRef.current);
      if (!sharing || !isCallMobileViewport()) return;
      void setScreensharingEnabledRef.current(false);
    };
    stopShareOnMobile();
    mediaQuery.addEventListener('change', stopShareOnMobile);
    return () => mediaQuery.removeEventListener('change', stopShareOnMobile);
  }, [callState]);

  const clearActiveSpeakerCommitTimer = useCallback(() => {
    if (activeSpeakerCommitTimerRef.current != null) {
      clearTimeout(activeSpeakerCommitTimerRef.current);
      activeSpeakerCommitTimerRef.current = null;
    }
  }, []);

  const commitActiveSpeakerFocus = useCallback((key: string | null) => {
    logCallDebug('active-speaker:commit', {
      from: activeSpeakerKeyRef.current,
      to: key,
    });
    clearActiveSpeakerCommitTimer();
    activeSpeakerCandidateKeyRef.current = null;
    activeSpeakerCandidateSinceRef.current = null;
    activeSpeakerFocusedSilentSinceRef.current = null;
    activeSpeakerKeyRef.current = key;
    setActiveSpeakerKey(key);
  }, []);

  /**
   * Debounced handoff for the UI spotlight. Two rules, mirroring what a
   * human moderator would do: a challenger must hold the lead for
   * `ACTIVE_SPEAKER_MIN_LEAD_MS` before taking over, and the current
   * speaker keeps the floor until they've actually gone quiet (absent from
   * `activeSpeakers`) for `ACTIVE_SPEAKER_SILENCE_GRACE_MS` — not just
   * briefly outranked while still talking. Re-evaluated both on every
   * `ActiveSpeakersChanged` event and via a scheduled timer, so a sustained
   * lead still commits even if the event stream goes briefly quiet.
   */
  const syncActiveSpeakerFromRoom = useCallback(
    (lkRoom: LiveKitRoom) => {
      const speakers = lkRoom.activeSpeakers;
      const topKey = activeSpeakerKeyFromRoom(lkRoom);
      rawActiveSpeakerKeyRef.current = topKey;

      const focusedKey = activeSpeakerKeyRef.current;

      if (topKey === focusedKey) {
        clearActiveSpeakerCommitTimer();
        activeSpeakerCandidateKeyRef.current = null;
        activeSpeakerCandidateSinceRef.current = null;
        activeSpeakerFocusedSilentSinceRef.current = null;
        return;
      }

      if (focusedKey == null) {
        // No current focus yet (first speaker of the call) — adopt immediately.
        logCallDebug('active-speaker:adopt-first', { topKey });
        commitActiveSpeakerFocus(topKey);
        return;
      }

      const focusedStillPresent = speakers.some(
        (p) => matrixUserIdFromLiveKitParticipant(p) === focusedKey,
      );
      activeSpeakerFocusedSilentSinceRef.current = focusedStillPresent
        ? null
        : activeSpeakerFocusedSilentSinceRef.current ?? Date.now();

      if (topKey !== activeSpeakerCandidateKeyRef.current) {
        logCallDebug('active-speaker:candidate-changed', {
          from: activeSpeakerCandidateKeyRef.current,
          to: topKey,
        });
        activeSpeakerCandidateKeyRef.current = topKey;
        activeSpeakerCandidateSinceRef.current = Date.now();
        clearActiveSpeakerCommitTimer();
        // No scheduled re-check when the room goes quiet (topKey === null):
        // the spotlight should stay on the last speaker through silence,
        // not fall back to "nobody," until an actual new speaker emerges.
        if (topKey != null) {
          activeSpeakerCommitTimerRef.current = setTimeout(() => {
            activeSpeakerCommitTimerRef.current = null;
            const current = liveKitRoomRef.current;
            if (current) syncActiveSpeakerFromRoom(current);
          }, ACTIVE_SPEAKER_MIN_LEAD_MS);
        }
      }

      const candidateSince = activeSpeakerCandidateSinceRef.current;
      const candidateSustained =
        candidateSince != null &&
        Date.now() - candidateSince >= ACTIVE_SPEAKER_MIN_LEAD_MS;
      const silentSince = activeSpeakerFocusedSilentSinceRef.current;
      const currentReleased =
        silentSince != null &&
        Date.now() - silentSince >= ACTIVE_SPEAKER_SILENCE_GRACE_MS;

      if (candidateSustained && currentReleased) {
        commitActiveSpeakerFocus(topKey);
      }
    },
    [clearActiveSpeakerCommitTimer, commitActiveSpeakerFocus],
  );

  /** Heard right now, unlike `activeSpeakerKey`, which stays on the last speaker through silence. */
  const isSpeakingNow = useCallback(
    (userId: string) =>
      liveKitRoomRef.current?.activeSpeakers.some(
        (participant) =>
          matrixUserIdFromLiveKitParticipant(participant) === userId,
      ) ?? false,
    [],
  );

  const scheduleFeedBatched = useCallback(() => {
    if (typeof window === 'undefined') {
      setFeedVersion((v) => v + 1);
      return;
    }
    if (feedUpdateRafRef.current != null) return;
    feedUpdateRafRef.current = window.requestAnimationFrame(() => {
      feedUpdateRafRef.current = null;
      setFeedVersion((v) => v + 1);
    });
  }, []);

  const syncLocalScreenshareState = useCallback(
    (lkRoom: LiveKitRoom | null | undefined) => {
      if (!lkRoom) {
        setIsScreensharing(false);
        return;
      }
      setIsScreensharing(isLocalScreenshareActiveInRoom(lkRoom));
    },
    [],
  );

  const sendScreenshareTakeoverEvent = useCallback(
    async (
      action: 'request' | 'approve' | 'deny' | 'cancel',
      requestId: string,
      requesterUserId: string,
      targetUserId?: string,
    ) => {
      const activeRoomId = roomId?.trim();
      if (!client || !activeRoomId) {
        logCallDebug('screenshare-takeover:send-skipped', {
          reason: !client ? 'no-client' : 'no-room-id',
          action,
          requestId,
        });
        return;
      }
      logCallDebug('screenshare-takeover:send-start', {
        action,
        requestId,
        requesterUserId,
        targetUserId,
        roomId: activeRoomId,
      });
      try {
        await client.sendEvent(
          activeRoomId,
          MatrixSdk.EventType.RoomMessage,
          buildScreenshareTakeoverContent(
            action,
            requestId,
            requesterUserId,
            targetUserId,
          ),
        );
        logCallDebug('screenshare-takeover:send-ok', { action, requestId });
      } catch (error) {
        // best effort — but always surface why, since a silent failure here
        // is indistinguishable from "the other person just didn't respond."
        logCallDebug('screenshare-takeover:send-failed', {
          action,
          requestId,
          errorCode:
            error && typeof error === 'object' && 'errcode' in error
              ? (error as { errcode?: unknown }).errcode
              : undefined,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [client, roomId],
  );

  const announceCaptureNotice = useCallback(
    async (
      action: 'started' | 'stopped',
      mode: Exclude<SpaceGroupCallCaptureMode, 'none'>,
    ) => {
      const activeRoomId = roomId?.trim();
      if (!client || !activeRoomId) return;
      const noticeId = `${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      try {
        const noticePayload = {
          msgtype: MatrixSdk.MsgType.Notice,
          body: CALL_CAPTURE_NOTICE_BODY,
          [CALL_CAPTURE_NOTICE_TYPE]: true,
          notice_id: noticeId,
          action,
          mode,
          sent_at: new Date().toISOString(),
        } as RoomMessageEventContent;
        await client.sendEvent(
          activeRoomId,
          MatrixSdk.EventType.RoomMessage,
          noticePayload,
        );
      } catch {
        // best effort; recording can continue without room-wide notice
      }
    },
    [client, roomId],
  );

  const beginCaptureRuntimeAsync = useCallback(async (): Promise<boolean> => {
    if (recordingRuntimeRef.current) return true;
    if (recordingFinalizeInFlightRef.current) return false;
    if (captureBootstrapInFlightRef.current) return false;

    const mode = captureModeRef.current;
    if (mode === 'none') return false;
    if (!isCaptureEligibleCallState(callState)) return false;

    const sessionId = callSessionId?.trim();
    const activeRoom =
      roomId?.trim() || pinnedUploadContextRef.current?.roomId?.trim() || '';
    if (!sessionId || !activeRoom) return false;

    captureBootstrapInFlightRef.current = true;
    try {
      const lkRoom = liveKitRoomRef.current ?? room;
      let recorder: Awaited<ReturnType<typeof createCallRecording>> | null =
        null;
      if (mode === 'recording_with_transcript') {
        recorder = await createCallRecording(
          () => liveKitRoomRef.current ?? room,
        );
        if (!recorder) {
          setRecordingStatus('error');
          setRecordingError(
            'Could not access your microphone for recording. Check browser permissions and try again.',
          );
          setCaptureMode('none');
          return false;
        }
      }

      const armedModeAfterRecorder: SpaceGroupCallCaptureMode =
        captureModeRef.current;
      if (armedModeAfterRecorder === 'none') {
        if (recorder) await recorder.stop().catch(() => undefined);
        return false;
      }

      const transcript = startBrowserCallTranscription({
        resolveSpeakerLabel: () =>
          resolveMatrixSpeakerDisplayName(
            client,
            activeRoom,
            rawActiveSpeakerKeyRef.current,
          ),
        onError: () => {
          // recording continues even if speech recognition fails
        },
      });
      if (mode === 'transcript_only' && transcript.supported === false) {
        if (recorder) await recorder.stop().catch(() => undefined);
        setRecordingStatus('error');
        setRecordingError(
          'transcript capture is not supported in this browser',
        );
        setCaptureMode('none');
        return false;
      }

      const armedModeBeforeRuntime: SpaceGroupCallCaptureMode =
        captureModeRef.current;
      if (armedModeBeforeRuntime === 'none') {
        if (recorder) await recorder.stop().catch(() => undefined);
        return false;
      }

      const generation = recordingGenerationRef.current + 1;
      recordingGenerationRef.current = generation;
      recordingRuntimeRef.current = {
        generation,
        mode,
        pauseRecorder: recorder?.pause,
        resumeRecorder: recorder?.resume,
        stopRecorder: recorder?.stop,
        pauseTranscript: transcript.pause,
        resumeTranscript: transcript.resume,
        stopTranscript: transcript.stop,
        mimeType: recorder?.mimeType,
        hasVideoRecording: recorder?.mimeType?.startsWith('video/') ?? false,
        startedAt: new Date().toISOString(),
        recordedRoomId: activeRoom,
      };
      setRecordingStatus('recording');
      setRecordingError(null);
      setRecordingWarning(null);
      void announceCaptureNotice('started', mode);
      if (roomId) {
        logSpaceGroupCallEvent({
          name: 'hypha.group_call.capture_started',
          roomId,
          kind: callKind ?? undefined,
          captureMode: mode,
          hasRecorder: Boolean(recorder),
          hasGroupCall: Boolean(lkRoom),
        });
      }
      return true;
    } finally {
      captureBootstrapInFlightRef.current = false;
    }
  }, [
    announceCaptureNotice,
    callKind,
    callSessionId,
    callState,
    client,
    room,
    roomId,
  ]);

  const waitForCaptureBootstrap = useCallback(async () => {
    let waited = 0;
    while (captureBootstrapInFlightRef.current && waited < 8_000) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 100);
      });
      waited += 100;
    }
  }, []);

  const finalizeRecording = useCallback(() => {
    const runtime = recordingRuntimeRef.current;
    const runtimeGeneration = runtime?.generation ?? null;
    if (
      recordingFinalizeInFlightRef.current &&
      runtimeGeneration != null &&
      recordingFinalizeGenerationRef.current === runtimeGeneration
    ) {
      return;
    }

    const token =
      latestAuthTokenRef.current ??
      pinnedUploadContextRef.current?.authToken ??
      null;
    const activeRoomId =
      runtime?.recordedRoomId?.trim() ||
      roomId?.trim() ||
      pinnedUploadContextRef.current?.roomId ||
      null;
    // #2955: the pinned slug wins when its room is the recorded room.
    const slug = resolveRecordingUploadSpaceSlug({
      latestSpaceSlug: latestSpaceSlugRef.current,
      pinned: pinnedUploadContextRef.current,
      recordedRoomId: activeRoomId,
    });
    if (!runtime) {
      recordingRuntimeRef.current = null;
      if (!recordingFinalizeInFlightRef.current) {
        setRecordingStatus('idle');
        // #2955: a call that ended without a recording must not pass its upload pin to the next
        // call (the pin keeps its space for the same room).
        pinnedUploadContextRef.current = null;
      }
      return;
    }
    if (!token || !activeRoomId) {
      recordingRuntimeRef.current = null;
      void (async () => {
        try {
          if (runtime.stopRecorder) {
            await runtime.stopRecorder();
          }
        } catch {
          // ignore recorder stop errors during teardown-only cleanup
        }
        try {
          await runtime.stopTranscript();
        } catch {
          // ignore transcript stop errors during teardown-only cleanup
        }
        if (!recordingFinalizeInFlightRef.current) {
          setRecordingStatus('error');
          setRecordingError(
            !token
              ? 'recording upload skipped: missing auth token'
              : 'recording upload skipped: missing room context',
          );
        }
      })();
      return;
    }
    if (!slug) {
      recordingRuntimeRef.current = null;
      void (async () => {
        try {
          if (runtime.stopRecorder) {
            await runtime.stopRecorder();
          }
        } catch {
          // ignore recorder stop errors during teardown-only cleanup
        }
        try {
          await runtime.stopTranscript();
        } catch {
          // ignore transcript stop errors during teardown-only cleanup
        }
        if (!recordingFinalizeInFlightRef.current) {
          setRecordingStatus('error');
          setRecordingError('recording upload skipped: missing space slug');
        }
      })();
      return;
    }

    const cleanupGeneration = runtime.generation;
    recordingFinalizeInFlightRef.current = true;
    recordingFinalizeGenerationRef.current = cleanupGeneration;
    recordingRuntimeRef.current = null;
    setRecordingStatus('uploading');
    if (
      runtime.mode === 'recording_with_transcript' ||
      runtime.mode === 'transcript_only'
    ) {
      void announceCaptureNotice('stopped', runtime.mode);
    }
    void (async () => {
      let captureFinalizeOk = true;
      let savedArtifact: 'recording' | 'transcript' | null = null;
      const failCaptureFinalize = (
        message: string,
        options?: { blob?: Blob; pending?: PendingRecordingUpload },
      ) => {
        captureFinalizeOk = false;
        if (options?.blob) {
          downloadCallRecordingBackup(
            options.blob,
            options.pending?.callSessionId ?? callSessionId ?? 'recording',
            options.pending?.mimeType ?? runtime.mimeType,
          );
        }
        if (options?.pending) {
          pendingRecordingUploadRef.current = options.pending;
          persistPendingRecordingUpload(options.pending);
          setCanRetryRecordingUpload(true);
        }
        if (recordingFinalizeGenerationRef.current === cleanupGeneration) {
          setRecordingStatus('error');
          setRecordingError(message);
        }
      };

      try {
        const startedMs = Date.parse(runtime.startedAt);
        if (Number.isFinite(startedMs)) {
          const remaining = CAPTURE_MIN_DURATION_MS - (Date.now() - startedMs);
          if (remaining > 0) {
            await new Promise<void>((resolve) => {
              window.setTimeout(resolve, remaining);
            });
          }
        }
        const endedAt = new Date().toISOString();
        const transcriptText = await runtime.stopTranscript();
        const sessionId = callSessionId ?? newCallSessionId();
        const normalizedTranscript = transcriptText.trim();
        const launchContext =
          getCallLaunchContextRef.current?.() ??
          (threadContext?.threadRootEventId
            ? { threadRootEventId: threadContext.threadRootEventId }
            : null);
        const uploadTranscriptOnly = async () => {
          if (!normalizedTranscript) return;
          await uploadRecordedCallArtifact({
            authToken: token,
            spaceSlug: slug,
            roomId: activeRoomId,
            callSessionId: sessionId,
            transcriptText: normalizedTranscript,
            startedAt: runtime.startedAt,
            endedAt,
            launchContext: launchContext ?? undefined,
          });
          savedArtifact = 'transcript';
        };
        const uploadRecordingBlob = async (blob: Blob) => {
          const pendingPayload: PendingRecordingUpload = {
            blob,
            mimeType: runtime.mimeType ?? blob.type ?? 'video/webm',
            callSessionId: sessionId,
            spaceSlug: slug,
            roomId: activeRoomId,
            authToken: token,
            transcriptText: normalizedTranscript || undefined,
            startedAt: runtime.startedAt,
            endedAt,
            launchContext: launchContext ?? undefined,
          };
          try {
            const result = await uploadRecordedCallArtifactWithRetry({
              authToken: token,
              spaceSlug: slug,
              roomId: activeRoomId,
              callSessionId: sessionId,
              blob,
              mimeType: runtime.mimeType,
              transcriptText: normalizedTranscript,
              startedAt: runtime.startedAt,
              endedAt,
              launchContext: launchContext ?? undefined,
            });
            if (!result.recording_stored) {
              failCaptureFinalize(
                'Recording upload did not persist media. A copy was saved to your downloads folder — use Retry upload.',
                { blob, pending: pendingPayload },
              );
              return;
            }
            savedArtifact = 'recording';
            pendingRecordingUploadRef.current = null;
            clearPersistedPendingRecordingUpload();
            setCanRetryRecordingUpload(false);
          } catch (error) {
            const baseMessage =
              error instanceof Error ? error.message : String(error);
            failCaptureFinalize(
              `${baseMessage} A copy was saved to your downloads folder — use Retry upload.`,
              { blob, pending: pendingPayload },
            );
          }
        };
        if (runtime.mode === 'transcript_only') {
          if (normalizedTranscript) {
            await uploadTranscriptOnly();
          } else if (
            recordingFinalizeGenerationRef.current === cleanupGeneration
          ) {
            captureFinalizeOk = false;
            setRecordingStatus('error');
            setRecordingError('No speech was captured during this call.');
          }
        } else if (runtime.mode === 'recording_with_transcript') {
          if (!runtime.stopRecorder || !runtime.mimeType) {
            await uploadTranscriptOnly();
          } else {
            const blob = await runtime.stopRecorder();
            const recordingTooSmall =
              blob.size === 0 || blob.size < CALL_RECORDING_MIN_FILE_SIZE_BYTES;
            if (recordingTooSmall) {
              if (roomId) {
                logSpaceGroupCallEvent({
                  name: 'hypha.group_call.error',
                  roomId,
                  errorCode: 'CAPTURE_EMPTY_BLOB',
                });
              }
              if (normalizedTranscript) {
                await uploadTranscriptOnly();
                if (
                  recordingFinalizeGenerationRef.current === cleanupGeneration
                ) {
                  captureFinalizeOk = false;
                  setRecordingStatus('error');
                  setRecordingError(
                    'Recording file was empty. Transcript only was saved.',
                  );
                }
              } else if (
                recordingFinalizeGenerationRef.current === cleanupGeneration
              ) {
                captureFinalizeOk = false;
                setRecordingStatus('error');
                setRecordingError(
                  'Recording file was empty and no transcript was captured.',
                );
              }
            } else {
              await uploadRecordingBlob(blob);
            }
          }
        }
        if (
          recordingFinalizeGenerationRef.current === cleanupGeneration &&
          captureFinalizeOk
        ) {
          setRecordingStatus('idle');
          setRecordingError(null);
          setRecordingWarning(null);
          onCallArtifactsUploadedRef.current?.({
            spaceSlug: slug,
            roomId: activeRoomId,
            saved: savedArtifact,
          });
        }
      } catch (error) {
        if (recordingFinalizeGenerationRef.current === cleanupGeneration) {
          captureFinalizeOk = false;
          setRecordingStatus('error');
          setRecordingError(
            error instanceof Error ? error.message : String(error),
          );
        }
      } finally {
        if (recordingFinalizeGenerationRef.current === cleanupGeneration) {
          recordingFinalizeInFlightRef.current = false;
          recordingFinalizeGenerationRef.current = null;
          pinnedUploadContextRef.current = null;
        }
      }
    })();
  }, [announceCaptureNotice, callSessionId, client, roomId]);

  const runCleanupRef = useRef<() => void>(() => {});

  const emitCallSessionEnd = useCallback(
    (reason: 'user' | 'error' | 'room' | 'unmount') => {
      const telemetryRoomId = lastRoomIdForTelemetryRef.current;
      if (!telemetryRoomId) return;
      logGroupCallSessionEnd({
        roomId: telemetryRoomId,
        kind: lastJoinKindRef.current ?? undefined,
        reason,
        startedAtMs: callSessionStartedAtRef.current,
      });
      callSessionStartedAtRef.current = null;
    },
    [],
  );

  const runCleanup = useCallback(
    (options?: { skipGroupCallLeave?: boolean }) => {
      joinEpochRef.current += 1;
      const shouldBootstrapCapture =
        captureModeRef.current !== 'none' &&
        !recordingRuntimeRef.current &&
        !recordingFinalizeInFlightRef.current;

      void (async () => {
        if (shouldBootstrapCapture) {
          await beginCaptureRuntimeAsync();
        }
        finalizeRecording();
      })();
      setCaptureMode('none');

      liveKitListenerCleanupRef.current?.();
      liveKitListenerCleanupRef.current = null;
      setIsCallRecovering(false);
      if (feedUpdateRafRef.current != null) {
        cancelAnimationFrame(feedUpdateRafRef.current);
        feedUpdateRafRef.current = null;
      }
      screenshareStopHandlersCleanupRef.current?.();
      screenshareStopHandlersCleanupRef.current = null;

      const lkRoom = liveKitRoomRef.current;
      const session = rtcSessionRef.current;
      if (lkRoom) {
        if (!options?.skipGroupCallLeave) {
          const p = (async () => {
            try {
              await lkRoom.disconnect();
            } catch (err) {
              if (process.env.NODE_ENV === 'development') {
                console.debug(
                  '[hypha.group_call] LiveKit Room.disconnect() rejected',
                  err,
                );
              }
            }
            try {
              if (session) await leaveRtcSession(session);
            } catch (err) {
              if (process.env.NODE_ENV === 'development') {
                console.debug(
                  '[hypha.group_call] MatrixRTC leaveRoomSession rejected',
                  err,
                );
              }
            }
          })();
          leaveInFlightRef.current = p;
          p.finally(() => {
            if (leaveInFlightRef.current === p) {
              leaveInFlightRef.current = null;
            }
          });
        } else {
          void stopLiveKitLocalPublishing(lkRoom);
        }
        liveKitRoomRef.current = null;
      } else if (session && !options?.skipGroupCallLeave) {
        void leaveRtcSession(session).catch(() => undefined);
      }
      rtcSessionRef.current = null;
      joiningLiveKitRoomRef.current = null;

      activeCallRoomIdRef.current = null;
      isJoiningRef.current = false;
      setLocalPreviewStream(null);
      setIsMicrophoneMuted(false);
      setIsLocalVideoMuted(true);
      cameraRequestEpochRef.current += 1;
      cameraRequestedOnRef.current = false;
      backgroundRoomRef.current = null;
      backgroundReconcilerRef.current.invalidate();
      setCameraDeviceNotice(null);
      setCameraSwitching(false);
      lateBackgroundStartsRef.current = 0;
      setBackgroundEffectStatus('idle');
      backgroundFrameDropDetectorRef.current.reset();
      setBackgroundEffectSlow(false);
      setRoom(null);
      if (activeSpeakerCommitTimerRef.current != null) {
        clearTimeout(activeSpeakerCommitTimerRef.current);
        activeSpeakerCommitTimerRef.current = null;
      }
      activeSpeakerCandidateKeyRef.current = null;
      activeSpeakerCandidateSinceRef.current = null;
      activeSpeakerFocusedSilentSinceRef.current = null;
      rawActiveSpeakerKeyRef.current = null;
      activeSpeakerKeyRef.current = null;
      setActiveSpeakerKey(null);
      setCallSessionId(null);
      setScreenshareErrorCode(null);
      setCameraAccessBlocked(false);
      setCapturePreferenceSelected(false);
      if (!recordingFinalizeInFlightRef.current) {
        setRecordingStatus('idle');
        setRecordingError(null);
      }
      lastRoomIdForTelemetryRef.current = null;
    },
    [beginCaptureRuntimeAsync, finalizeRecording, leaveRtcSession],
  );

  runCleanupRef.current = runCleanup;

  const refreshLocalPreview = useCallback(() => {
    const lkRoom = liveKitRoomRef.current;
    if (!lkRoom) {
      setLocalPreviewStream(null);
      return;
    }
    /** #2735: keep the same stream object when the tracks did not change (no tile rebind). */
    const next = localPreviewStreamFromRoom(lkRoom);
    setLocalPreviewStream((prev) =>
      sameLocalPreviewTracks(prev, next) ? prev : next,
    );
  }, []);

  /** #2789: re-reads the cameras without asking for permission (no ids before it is granted). */
  const refreshCameraDevices = useCallback(async (): Promise<
    CallCameraDevice[]
  > => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      return cameraDevicesRef.current;
    }
    try {
      const cameras = listCallCameras(
        await navigator.mediaDevices.enumerateDevices(),
      );
      if (!sameCallCameras(cameras, cameraDevicesRef.current)) {
        cameraDevicesRef.current = cameras;
        setCameraDevices(cameras);
      }
      return cameras;
    } catch {
      return cameraDevicesRef.current;
    }
  }, []);

  /** #2789: the device the camera captures from (the capture, not the processed output). */
  const readActiveCameraDeviceId = useCallback(
    async (lkRoom: LiveKitRoom | null): Promise<string | null> => {
      const track = lkRoom?.localParticipant.getTrackPublication(
        Track.Source.Camera,
      )?.track as LocalVideoTrack | undefined;
      const id = track
        ? (await track.getDeviceId(false).catch(() => undefined)) ?? null
        : null;
      setActiveCameraDeviceId(id);
      return id;
    },
    [],
  );

  /**
   * #2789: points the next camera capture at the right device before the camera turns on. A new
   * track uses the room defaults (the stored camera; none stored = browser default as before).
   * A muted track keeps its old device: if that camera is gone, it moves to another one first,
   * else unmuting would fail.
   */
  const prepareCameraDeviceForEnable = useCallback(
    async (lkRoom: LiveKitRoom) => {
      const saved = savedCameraRef.current;
      const existing = lkRoom.localParticipant.getTrackPublication(
        Track.Source.Camera,
      )?.track as LocalVideoTrack | undefined;
      if (!saved && !existing) return;
      const cameras = await refreshCameraDevices();
      const preferred = preferredCameraForCapture(cameras, saved);
      if (!existing) {
        if (preferred) {
          lkRoom.options.videoCaptureDefaults = {
            ...lkRoom.options.videoCaptureDefaults,
            deviceId: preferred,
          };
        }
        return;
      }
      if (!existing.isMuted || cameras.length === 0) return;
      const wanted = constraintDeviceId(existing.constraints.deviceId);
      if (wanted && cameras.some((camera) => camera.deviceId === wanted)) {
        return;
      }
      const next = preferred ?? cameras[0]!.deviceId;
      // Muted: only recorded on the track, applied by the unmute below.
      await lkRoom
        .switchActiveDevice('videoinput', next, false)
        .catch(() => undefined);
    },
    [refreshCameraDevices],
  );

  /** Late-finishing starts removed for the current choice (see `onLateStartRemoved`). */
  const lateBackgroundStartsRef = useRef(0);
  /** Set below; lets the processor hooks ask for a reconcile without a dependency cycle. */
  const reconcileBackgroundEffectRef = useRef<
    ((trigger: string) => Promise<void>) | null
  >(null);
  const backgroundProcessorHooks = useMemo<CallBackgroundProcessorHooks>(
    () => ({
      onFrameProcessed: (stats) => {
        const detector = backgroundFrameDropDetectorRef.current;
        const wasSlow = detector.isSlow;
        // `filterTimeMs` already includes the synchronous segmentation; `processingTimeMs`
        // (0.8.3) adds it a second time.
        const slow = detector.record(stats.filterTimeMs);
        if (slow !== wasSlow) setBackgroundEffectSlow(slow);
      },
      onLateStartRemoved: () => {
        // Bounded: a start that keeps timing out and finishing late must not cycle forever.
        lateBackgroundStartsRef.current += 1;
        if (lateBackgroundStartsRef.current > MAX_LATE_BACKGROUND_STARTS) {
          logCallDebug('background-effect:late-start-budget-exhausted', {});
          setBackgroundEffectStatus('failed');
          return;
        }
        void reconcileBackgroundEffectRef.current?.('late-start-removed');
      },
    }),
    [],
  );
  const resetBackgroundFrameDrops = useCallback(() => {
    backgroundFrameDropDetectorRef.current.reset();
    setBackgroundEffectSlow(false);
  }, []);
  /** #2563: the processor mode for an effect, with the runtime images resolved. */
  const backgroundModeFor = useCallback(
    (effect: CallBackgroundEffect) =>
      processorModeForEffect(effect, {
        spaceImageSrc: spaceBackgroundImageRef.current,
        uploadImageSrcs: uploadedBackgroundImagesRef.current,
      }),
    [],
  );
  /** #2563: starts the effect's one-time warm-up while the call connects, if an effect is saved. */
  const warmUpBackgroundEffectIfSaved = useCallback(() => {
    if (
      !backgroundEffectSupportedRef.current ||
      !isCallBackgroundEffectActive(backgroundEffectRef.current)
    ) {
      return;
    }
    void warmUpCallBackgroundEffect().catch((err) => {
      logCallDebug('background-effect:warm-up-failed', {
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }, []);

  /**
   * #2563: one pass bringing the published camera track to the current choice: attach, switch or
   * pass through. Image work that was superseded while loading is not applied. A broken image
   * falls back to strong blur (the choice is kept; status `failed`). Logs timings (call debug).
   */
  const reconcileBackgroundEffectOnce = useCallback(
    async (
      trigger: string,
      isSuperseded: () => boolean,
    ): Promise<BackgroundReconcileOutcome> => {
      const lkRoom = backgroundRoomRef.current ?? liveKitRoomRef.current;
      const publication = lkRoom?.localParticipant.getTrackPublication(
        Track.Source.Camera,
      );
      const track = publication?.track as LocalVideoTrack | undefined;
      const effect = backgroundEffectRef.current;
      const wanted =
        backgroundEffectSupportedRef.current &&
        isCallBackgroundEffectActive(effect);
      if (!track) {
        setBackgroundEffectStatus('idle');
        return 'done';
      }
      const hasProcessor = Boolean(getCallBackgroundProcessor(track));
      if (!wanted) {
        // Pass-through keeps toggling artifact-free; camera-on detaches it (`enableLocalCamera`).
        if (hasProcessor) {
          await switchCallBackgroundEffect(track, { mode: 'disabled' }).catch(
            () => false,
          );
        }
        setBackgroundEffectStatus('idle');
        return 'done';
      }
      // A muted camera gets the effect when it turns on (`enableLocalCamera`).
      if (publication?.isMuted) return 'done';

      const startedAt = performance.now();
      const commit = () => !isSuperseded();
      const apply = (mode: ReturnType<typeof backgroundModeFor>) =>
        getCallBackgroundProcessor(track)
          ? switchCallBackgroundEffect(track, mode, commit)
          : attachCallBackgroundProcessor(
              track,
              mode,
              backgroundProcessorHooks,
              commit,
            );
      logCallDebug('background-effect:start', {
        trigger,
        effect: serializeCallBackgroundEffect(effect),
        attach: !hasProcessor,
      });
      setBackgroundEffectStatus('applying');
      let applied: boolean;
      let imageFailed = false;
      try {
        applied = await apply(backgroundModeFor(effect));
      } catch (err) {
        logCallDebug('background-effect:start-failed', {
          trigger,
          elapsedMs: Math.round(performance.now() - startedAt),
          message: err instanceof Error ? err.message : String(err),
        });
        if (!(err instanceof CallBackgroundImageError)) {
          if (!isSuperseded()) setBackgroundEffectStatus('failed');
          return isSuperseded() ? 'superseded' : 'done';
        }
        // The image is broken: hide the room with strong blur; the choice stays for a retry.
        imageFailed = true;
        try {
          applied = await apply(
            processorModeForEffect(CALL_BACKGROUND_FALLBACK_BLUR),
          );
        } catch (fallbackErr) {
          logCallDebug('background-effect:fallback-failed', {
            trigger,
            message:
              fallbackErr instanceof Error
                ? fallbackErr.message
                : String(fallbackErr),
          });
          if (!isSuperseded()) setBackgroundEffectStatus('failed');
          return isSuperseded() ? 'superseded' : 'done';
        }
      }
      if (isSuperseded()) return 'superseded';
      // Not applied without being superseded: the processor went away meanwhile; go again.
      if (!applied) return 'retry';
      logCallDebug('background-effect:active', {
        trigger,
        elapsedMs: Math.round(performance.now() - startedAt),
        imageFailed,
      });
      if (!imageFailed) lateBackgroundStartsRef.current = 0;
      setBackgroundEffectStatus(imageFailed ? 'failed' : 'active');
      refreshLocalPreview();
      scheduleFeedBatched();
      return 'done';
    },
    [
      backgroundModeFor,
      backgroundProcessorHooks,
      refreshLocalPreview,
      scheduleFeedBatched,
    ],
  );

  reconcileBackgroundEffectOnceRef.current = reconcileBackgroundEffectOnce;
  /**
   * #2563: the single, ordered path for every effect change on the camera (camera-on, choice,
   * space or own images, rejoin). Requests made while a pass runs each get a pass afterwards with
   * the latest state, so an older image can never override a newer choice and a new camera track
   * (rejoin) always gets its own pass.
   */
  const reconcileBackgroundEffect = useCallback(
    (trigger: string) => backgroundReconcilerRef.current.request(trigger),
    [],
  );
  reconcileBackgroundEffectRef.current = reconcileBackgroundEffect;

  /**
   * #2563: turns the camera on. Without an effect this is exactly `setCameraEnabled(true)` (a
   * leftover pass-through processor is detached first, so the camera never depends on MediaPipe).
   * With an effect, the camera is published at once and the effect follows when ready (Ger,
   * 2026-11-27). If our processor fails to restart with the new capture, the camera comes back
   * without it and the effect reports `failed`. Returns whether the camera is on.
   */
  const enableLocalCamera = useCallback(
    async (lkRoom: LiveKitRoom): Promise<boolean> => {
      const participant = lkRoom.localParticipant;
      backgroundRoomRef.current = lkRoom;
      const requestEpoch = cameraRequestEpochRef.current;
      const existing = participant.getTrackPublication(Track.Source.Camera)
        ?.track as LocalVideoTrack | undefined;
      const wanted =
        backgroundEffectSupportedRef.current &&
        isCallBackgroundEffectActive(backgroundEffectRef.current);
      if (existing && getCallBackgroundProcessor(existing) && !wanted) {
        await existing.stopProcessor().catch(() => undefined);
      }
      await prepareCameraDeviceForEnable(lkRoom);
      // A camera-off (or leave) while the devices were read wins: it runs its own path.
      if (
        cameraRequestEpochRef.current !== requestEpoch ||
        !cameraRequestedOnRef.current
      ) {
        return false;
      }
      try {
        await participant.setCameraEnabled(true);
      } catch (err) {
        const track = participant.getTrackPublication(Track.Source.Camera)
          ?.track as LocalVideoTrack | undefined;
        if (!track || !getCallBackgroundProcessor(track)) throw err;
        logCallDebug('background-effect:restart-failed', {
          message: err instanceof Error ? err.message : String(err),
        });
        // The latest camera request decides: a newer mute (or leaving) wins, a newer camera-on
        // keeps it on.
        const cameraOn = await recoverCameraWithoutProcessor(
          participant,
          track,
          () =>
            cameraRequestedOnRef.current &&
            backgroundRoomRef.current === lkRoom,
        );
        setBackgroundEffectStatus('failed');
        return cameraOn;
      }
      /** #2857: turned off while it was starting, when LiveKit may have had nothing to mute yet. */
      if (!cameraRequestedOnRef.current) {
        await participant.setCameraEnabled(false);
        return false;
      }
      void reconcileBackgroundEffect('camera-on');
      // Permission is granted now: the picker gets ids and labels (#2789).
      void refreshCameraDevices();
      void readActiveCameraDeviceId(lkRoom);
      return participantHasLiveCamera(participant);
    },
    [
      prepareCameraDeviceForEnable,
      readActiveCameraDeviceId,
      reconcileBackgroundEffect,
      refreshCameraDevices,
    ],
  );

  const applyScreenshareContentHints = useCallback(
    (lkRoom: LiveKitRoom) => {
      const micPub = lkRoom.localParticipant.getTrackPublication(
        Track.Source.Microphone,
      );
      applyScreenshareTrackContentHints({
        micTrack: micPub?.track?.mediaStreamTrack,
        screenshareStream: localScreenshareStreamFromLiveKitRoom(lkRoom),
      });
      scheduleFeedBatched();
      refreshLocalPreview();
    },
    [refreshLocalPreview, scheduleFeedBatched],
  );

  const reportScreenshareStartError = useCallback((e: unknown) => {
    const report = screenshareStartErrorRef.current;
    screenshareStartErrorRef.current = null;
    report?.(e instanceof Error ? e.name : 'Error');
  }, []);

  const enableLocalScreenshareDirect = useCallback(
    async (lkRoom: LiveKitRoom) => {
      try {
        clearOrphanedMatrixScreenshareStreams(client);
        try {
          await withEnhancedScreenshareCapture(
            client,
            () => publishScreenShare(lkRoom),
            screenshareSurfaceModeRef.current,
          );
        } catch (e) {
          clearOrphanedMatrixScreenshareStreams(client);
          syncLocalScreenshareState(lkRoom);
          setScreenshareTabAudioMissing(false);
          reportScreenshareStartError(e);
          if (isPermissionLikeGroupCallError(e)) {
            setScreenshareErrorCode('PERMISSION_DENIED');
          } else {
            setScreenshareErrorCode('WEBRTC_FAILED');
          }
          scheduleFeedBatched();
          return;
        }
        syncLocalScreenshareState(lkRoom);
        screenshareStartErrorRef.current = null;
        const shareStream = localScreenshareStreamFromLiveKitRoom(lkRoom);
        setScreenshareTabAudioMissing(
          screenshareStreamIsBrowserTab(shareStream) &&
            !screenshareStreamHasTabAudio(shareStream),
        );
        applyScreenshareContentHints(lkRoom);
        void applyScreenShareCaptureRootRestrictionWithRetry(shareStream);
        screenshareStopHandlersCleanupRef.current?.();
        screenshareStopHandlersCleanupRef.current =
          bindScreenshareStreamStopHandlers(shareStream, () => {
            void setScreensharingEnabledRef.current(false);
          });
      } catch (e) {
        clearOrphanedMatrixScreenshareStreams(client);
        syncLocalScreenshareState(lkRoom);
        setScreenshareTabAudioMissing(false);
        reportScreenshareStartError(e);
        if (isPermissionLikeGroupCallError(e)) {
          setScreenshareErrorCode('PERMISSION_DENIED');
        } else {
          setScreenshareErrorCode('WEBRTC_FAILED');
        }
      }
      scheduleFeedBatched();
    },
    [
      client,
      reportScreenshareStartError,
      scheduleFeedBatched,
      syncLocalScreenshareState,
      applyScreenshareContentHints,
    ],
  );

  const reconcileLocalScreenshareStop = useCallback(
    async (
      lkRoom: LiveKitRoom | null | undefined,
      stream?: MediaStream | null,
    ) => {
      screenshareStopHandlersCleanupRef.current?.();
      screenshareStopHandlersCleanupRef.current = null;

      const streamToClear =
        stream ??
        (lkRoom ? localScreenshareStreamFromLiveKitRoom(lkRoom) : null);
      try {
        await clearScreenShareCaptureRootRestriction(streamToClear);
      } catch {
        // track may already be stopped
      }

      if (lkRoom && isLocalScreenshareActiveInRoom(lkRoom)) {
        try {
          await lkRoom.localParticipant.setScreenShareEnabled(false);
        } catch {
          // user-initiated or browser stop — reconcile UI anyway
        }
      }

      clearOrphanedMatrixScreenshareStreams(client);

      if (lkRoom) {
        syncLocalScreenshareState(lkRoom);
      } else {
        setIsScreensharing(false);
      }
      setScreenshareTabAudioMissing(false);
      setScreenshareTakeoverIncoming(null);
      scheduleFeedBatched();
    },
    [client, scheduleFeedBatched, syncLocalScreenshareState],
  );

  const updateParticipantCount = useCallback(() => {
    const lkRoom = liveKitRoomRef.current;
    if (!lkRoom) {
      setParticipantCount(0);
      return;
    }
    setParticipantCount(readParticipantsFromLiveKitRoom(lkRoom).count);
  }, []);

  const inCallUserIdsFromLiveKitRoom = useCallback(
    (lkRoom: LiveKitRoom | null) => {
      if (!lkRoom) return [];
      return readParticipantsFromLiveKitRoom(lkRoom).inCallUserIds;
    },
    [],
  );

  const syncLocalMuteState = useCallback((lkRoom: LiveKitRoom) => {
    const state = syncLocalMuteStateFromRoom(lkRoom.localParticipant);
    setIsMicrophoneMuted(state.micMuted);
    setIsLocalVideoMuted(state.cameraMuted);
    setIsScreensharing(state.screensharing);
  }, []);

  /** #2797: the member's microphone (own module; the camera path stays as it is). */
  const microphoneDevice = useCallMicrophoneDevice({
    room,
    liveKitRoomRef,
    voiceProcessingPresetRef,
    onMicrophoneChanged: (lkRoom) => {
      syncLocalMuteState(lkRoom);
      scheduleFeedBatched();
    },
  });
  const {
    prepareMicrophoneForEnable,
    runMicrophoneDeviceTask,
    noteMicrophoneMuteRequest,
  } = microphoneDevice;
  /** #2797: the member's speaker (output of the call's own audio elements). */
  const speakerDevice = useCallSpeakerDevice({ room });
  /** #2799: debounced poor/lost connection levels (tile badges, self-notice). */
  const connectionQuality = useCallConnectionQuality(room);

  const attachLiveKitListeners = useCallback(
    (lkRoom: LiveKitRoom) => {
      liveKitListenerCleanupRef.current?.();
      liveKitListenerCleanupRef.current = null;

      const onMediaChanged = () => {
        const current = liveKitRoomRef.current;
        if (!current) return;
        syncLocalMuteState(current);
        syncLocalScreenshareState(current);
        updateParticipantCount();
        refreshLocalPreview();
        scheduleFeedBatched();
      };

      const onActiveSpeakersChanged = () => {
        const current = liveKitRoomRef.current;
        if (!current) return;
        syncActiveSpeakerFromRoom(current);
      };

      const onDisconnected = () => {
        if (liveKitRoomRef.current !== lkRoom) return;
        if (isJoiningRef.current) return;
        const captureActive =
          captureModeRef.current !== 'none' ||
          recordingRuntimeRef.current != null ||
          recordingFinalizeInFlightRef.current;
        if (captureActive) return;
        setErrorCode('WEBRTC_FAILED');
        setCallState('error');
        recordMatrixCallSessionError('WEBRTC_FAILED');
        if (callSessionStartedAtRef.current) {
          emitCallSessionEnd('error');
        }
        runCleanup();
        setCallKind(null);
        setThreadContext(null);
      };

      liveKitListenerCleanupRef.current = attachLiveKitRoomMediaListeners(
        lkRoom,
        {
          onMediaChanged,
          onActiveSpeakersChanged,
          onDisconnected,
          onReconnected: () => {
            onMediaChanged();
          },
        },
      );
      syncActiveSpeakerFromRoom(lkRoom);
      syncLocalMuteState(lkRoom);
    },
    [
      emitCallSessionEnd,
      refreshLocalPreview,
      runCleanup,
      scheduleFeedBatched,
      syncActiveSpeakerFromRoom,
      syncLocalMuteState,
      syncLocalScreenshareState,
      updateParticipantCount,
    ],
  );

  /**
   * Periodic snapshot for `hypha.callDebug`: every participant's raw LiveKit
   * identity/label next to the current raw vs. debounced-focused speaker key,
   * so a "border didn't show" or "focus didn't switch" report can be checked
   * against what the client actually saw at the time, not just inferred.
   */
  useEffect(() => {
    if (!isMatrixCallDebugEnabled()) return;
    if (callState !== 'connected') return;
    const interval = window.setInterval(() => {
      const lkRoom = liveKitRoomRef.current;
      if (!lkRoom) return;
      const activeRoomId = roomId?.trim() ?? null;
      const matrixRoom =
        client && activeRoomId ? client.getRoom(activeRoomId) : null;
      const resolveLabel = (userId: string) =>
        matrixRoom?.getMember(userId)?.name || userId;
      const activeSpeakerIdentities = new Set(
        lkRoom.activeSpeakers.map((p) => matrixUserIdFromLiveKitParticipant(p)),
      );
      const participants = [
        lkRoom.localParticipant,
        ...Array.from(lkRoom.remoteParticipants.values()),
      ].map((p) => {
        const identity = matrixUserIdFromLiveKitParticipant(p);
        return {
          matrixUserId: identity,
          label: identity ? resolveLabel(identity) : null,
          isLocal: p === lkRoom.localParticipant,
          inActiveSpeakers: identity
            ? activeSpeakerIdentities.has(identity)
            : false,
          audioLevel: p.audioLevel,
          isFocused:
            identity != null && identity === activeSpeakerKeyRef.current,
        };
      });
      logCallDebug('active-speaker:snapshot', {
        rawTopKey: rawActiveSpeakerKeyRef.current,
        focusedKey: activeSpeakerKeyRef.current,
        participants,
      });
    }, 3000);
    return () => window.clearInterval(interval);
  }, [callState, client, roomId]);

  const enterWithKind = useCallback(
    async (
      kind: 'audio' | 'video',
      threadRootEventId?: string,
      _options?: { preserveRemoteMediaRecoverInFlight?: boolean },
    ) => {
      if (!client || !roomId?.trim()) {
        setErrorCode(!client ? 'NO_CLIENT' : 'NO_ROOM');
        setCallState('error');
        return;
      }
      if (isJoiningRef.current) return;
      /**
       * #2456: this tab already holds a live session — this is a self-refresh (the connected
       * tab's own "Refresh call" button), not a stray duplicate call. Previously this early-
       * returned unconditionally, silently no-oping the button (no error, no state change,
       * nothing) since a bare click can't be distinguished from an accidental double-join here.
       * `runCleanup()` synchronously clears `liveKitRoomRef.current` and kicks off the real
       * disconnect via `leaveInFlightRef` in the background — which the check right below this
       * already knows how to wait for; it just never had anything to wait for on this path.
       */
      if (liveKitRoomRef.current) {
        runCleanup();
      }

      if (leaveInFlightRef.current) {
        try {
          await leaveInFlightRef.current;
        } catch {
          // leave rejection already logged in runCleanup
        }
      }

      setIdleRoomParticipantCount(0);
      setIdleInCallUserIds([]);
      setSelfStaleCallPresence(false);

      joinEpochRef.current += 1;
      const joinEpoch = joinEpochRef.current;

      isJoiningRef.current = true;
      joinStateOwnerRef.current = joinEpoch;
      /** Cancelled: reset the join state, unless a newer join has taken it over. */
      const abandonStaleJoin = () => {
        if (joinStateOwnerRef.current !== joinEpoch) return;
        isJoiningRef.current = false;
        abortStaleJoinAttempt(setCallState);
      };
      const newSessionId = newCallSessionId();
      setCallSessionId(newSessionId);
      lastJoinKindRef.current = kind;
      lastThreadRootEventIdRef.current = threadRootEventId;
      lastRoomIdForTelemetryRef.current = roomId;
      const joinT0 =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      joinStartedAtRef.current = joinT0;
      setErrorCode(null);
      setScreenshareErrorCode(null);
      if (threadRootEventId) {
        setThreadContext({ threadRootEventId });
      }
      setCallKind(kind);
      setCallState('initializing');

      const activeRoomId = roomId.trim();
      const matrixRoom = client.getRoom(activeRoomId);
      if (!matrixRoom) {
        setErrorCode('NOT_READY');
        setCallState('error');
        setCallKind(null);
        setThreadContext(null);
        setCallSessionId(null);
        isJoiningRef.current = false;
        joinStartedAtRef.current = null;
        return;
      }

      /**
       * #2456: authoritative, last-moment guard against a duplicate join — independent of
       * whatever the UI's `selfStaleCallPresence` flag showed seconds earlier (which can be
       * stale if the Matrix room was still syncing when the check ran; see the "call server not
       * ready" investigation). Re-check self-membership right now, against the room object we
       * just confirmed is actually loaded, and best-effort evict any stale self-presence before
       * proceeding — same eviction `rejoinCall` already does, just also applied here so a plain
       * "Join/Start call" click can never leave two live sessions for the same account.
       */
      {
        const myId = client.getUserId() ?? null;
        const rtcSession = getMatrixRtcSession(client, matrixRoom);
        const selfAlreadyPresent = myId
          ? rtcSession.memberships.some(
              (m) => m.sender === myId && !m.isExpired?.(),
            )
          : false;
        if (selfAlreadyPresent) {
          const token = latestAuthTokenRef.current;
          if (token) {
            try {
              await fetch('/api/matrix/livekit/rejoin', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ roomId: activeRoomId }),
                signal: AbortSignal.timeout(10_000),
              });
            } catch {
              // Best-effort — see doc comment above.
            }
          }
        }
      }

      /** The eviction fetch above can await up to 10s. If `runCleanup()` fired during that
       * window (user left, component unmounted), `joinEpochRef` has already moved on — bail out
       * here instead of continuing to publish a MatrixRTC membership / open a LiveKit connection
       * for an already-abandoned join. */
      if (joinEpoch !== joinEpochRef.current) {
        abandonStaleJoin();
        return;
      }

      let enableCamera = kind === 'video';
      if (kind === 'video') {
        if (await isLocalCameraPermissionDenied()) {
          setCameraAccessBlocked(true);
          enableCamera = false;
        } else {
          setCameraAccessBlocked(false);
        }
      }
      cameraRequestedOnRef.current = enableCamera;
      if (enableCamera) warmUpBackgroundEffectIfSaved();

      setCallState('connecting');

      const debugElapsedMs = () =>
        joinStartedAtRef.current != null
          ? Math.round(
              (typeof performance !== 'undefined'
                ? performance.now()
                : Date.now()) - joinStartedAtRef.current,
            )
          : undefined;
      const logJoinDebugStep = (
        step: string,
        extra?: Record<string, unknown>,
      ) => {
        if (!isMatrixCallDebugEnabled()) return;
        console.info('[hypha.group_call.debug] ' + step, {
          roomId,
          kind,
          elapsedMs: debugElapsedMs(),
          ...extra,
        });
      };

      /**
       * Tracks the LiveKit room created for *this* join attempt, independent of
       * `liveKitRoomRef` (which is only populated once the whole join succeeds).
       * If `setMicrophoneEnabled`/`setCameraEnabled` partially fail below, one of
       * the two can still have published a live track to the SFU before the other
       * rejects — without this, that orphaned room/track was never disconnected,
       * so the other participant kept seeing/hearing a "failed" local join.
       */
      let lkRoomForJoinAttempt: LiveKitRoom | null = null;
      let sessionForJoinAttempt: MatrixRtcSessionLike | null = null;
      /** This attempt's entry in `owedLeavesRef`: it leaves only its own membership. */
      let owedLeave: OwedCallLeave | null = null;

      try {
        const session = getMatrixRtcSession(client, matrixRoom);
        sessionForJoinAttempt = session;
        rtcSessionRef.current = session;
        logJoinDebugStep('join-step:session-created');
        const jwtServiceUrl = await resolveLivekitJwtServiceUrl(client);
        logJoinDebugStep('join-step:jwt-service-url-resolved');
        /** #3043: cancelled meanwhile, e.g. by a return from the back/forward cache: publish nothing. */
        if (joinEpoch !== joinEpochRef.current) {
          abandonStaleJoin();
          return;
        }
        owedLeave = { client, roomId: activeRoomId };
        owedLeavesRef.current.set(session, owedLeave);
        await session.joinRoomSession(
          [{ type: 'livekit', livekit_service_url: jwtServiceUrl }],
          undefined,
          { manageMediaKeys: false, callIntent: kind },
        );
        logJoinDebugStep('join-step:matrix-rtc-join-room-session-sent');
        await waitForRtcSessionJoined(session);
        logJoinDebugStep('join-step:matrix-rtc-session-joined');
        const { url, jwt } = await fetchLivekitConnectCredentials(
          client,
          activeRoomId,
          jwtServiceUrl,
          getTabId(),
        );
        logJoinDebugStep('join-step:livekit-credentials-fetched');
        const lkRoom = createLiveKitRoom();
        lkRoomForJoinAttempt = lkRoom;
        joiningLiveKitRoomRef.current = lkRoom;
        const detachRtcDebugListeners = attachLiveKitRtcDebugListeners(lkRoom, {
          roomId,
          kind,
        });
        logJoinDebugStep('join-step:livekit-connect-start');
        try {
          await lkRoom.connect(url, jwt);
        } catch (connectError) {
          logJoinDebugStep('join-step:livekit-connect-threw', {
            error:
              connectError instanceof Error
                ? { name: connectError.name, message: connectError.message }
                : String(connectError),
          });
          detachRtcDebugListeners();
          throw connectError;
        }
        logJoinDebugStep('join-step:livekit-connect-resolved', {
          remoteParticipantsAtConnect: lkRoom.remoteParticipants.size,
        });
        // Post-#2456: LiveKit identity is a tab-unique, non-reversible value — publish our
        // own Matrix user id via participant metadata so other clients (and this one) can
        // resolve "whose tile is this" without parsing the identity string.
        // See matrixUserIdFromLiveKitParticipant() in livekit-call-helpers.ts.
        const localMatrixUserId = client.getUserId();
        if (localMatrixUserId) {
          await lkRoom.localParticipant
            .setMetadata(JSON.stringify({ matrixUserId: localMatrixUserId }))
            .catch(() => undefined);
        }

        if (joinEpoch !== joinEpochRef.current) {
          await lkRoom.disconnect().catch(() => undefined);
          if (owedLeavesRef.current.get(session) === owedLeave) {
            await leaveRtcSession(session).catch(() => undefined);
          }
          abandonStaleJoin();
          return;
        }

        /**
         * `music` is situational to one call's content and must never carry
         * into an unrelated future call. The mount-time `readVoiceProcessingPreset()`
         * effect only catches a stale `music` value read from `localStorage` on
         * first load — it doesn't re-run on a same-session rejoin, so without this
         * check here a mid-call switch to `music` would still be active (in
         * `voiceProcessingPresetRef.current`) the next time the user joins a call
         * without reloading the page.
         */
        if (voiceProcessingPresetRef.current === 'music') {
          voiceProcessingPresetRef.current = 'standard';
          setVoiceProcessingPresetState('standard');
          persistVoiceProcessingPreset('standard');
        }

        // Enable concurrently (not sequentially) so livekit-client's internal
        // negotiation queue can coalesce both track publishes into a single
        // offer/answer round instead of two separate renegotiations racing
        // the initial ICE gathering — see join-step:livekit-connect-* debug
        // logs for the renegotiation churn this was suspected to cause.
        logJoinDebugStep('join-step:enabling-microphone-and-camera', {
          enableCamera,
        });
        await prepareMicrophoneForEnable(lkRoom);
        // #2797: the member may have left while the microphones were listed.
        if (joinEpoch !== joinEpochRef.current) {
          await lkRoom.disconnect().catch(() => undefined);
          if (owedLeavesRef.current.get(session) === owedLeave) {
            await leaveRtcSession(session).catch(() => undefined);
          }
          abandonStaleJoin();
          return;
        }
        const joinMicMuted =
          shouldJoinMicMutedRef.current?.(activeRoomId) === true;
        await Promise.all([
          joinMicMuted
            ? publishMutedMicrophone(
                lkRoom,
                constraintsForVoicePreset(voiceProcessingPresetRef.current),
              )
            : lkRoom.localParticipant.setMicrophoneEnabled(
                true,
                constraintsForVoicePreset(voiceProcessingPresetRef.current),
              ),
          enableCamera
            ? enableLocalCamera(lkRoom)
            : lkRoom.localParticipant.setCameraEnabled(false),
        ]);
        logJoinDebugStep('join-step:local-tracks-published');

        const publishedMicTrack = lkRoom.localParticipant.getTrackPublication(
          Track.Source.Microphone,
        )?.track;
        if (publishedMicTrack) {
          const capabilities =
            publishedMicTrack.mediaStreamTrack.getCapabilities?.();
          setUnsupportedVoiceProcessingConstraints({
            autoGainControl: capabilities?.autoGainControl === undefined,
            echoCancellation: capabilities?.echoCancellation === undefined,
            noiseSuppression: capabilities?.noiseSuppression === undefined,
          });
        }

        /**
         * `Promise.all` above can take a while (SFU negotiation); if the user
         * left or the component unmounted during that window, joinEpoch has
         * already moved on. Without this check we'd resurrect the aborted
         * join here — assigning the stale room as active and leaking its
         * just-published local tracks to other participants.
         */
        if (joinEpoch !== joinEpochRef.current) {
          await lkRoom.disconnect().catch(() => undefined);
          if (owedLeavesRef.current.get(session) === owedLeave) {
            await leaveRtcSession(session).catch(() => undefined);
          }
          abandonStaleJoin();
          return;
        }

        liveKitRoomRef.current = lkRoom;
        joiningLiveKitRoomRef.current = null;
        activeCallRoomIdRef.current = activeRoomId;
        setRoom(lkRoom);
        attachLiveKitListeners(lkRoom);
        updateParticipantCount();
        syncLocalMuteState(lkRoom);
        refreshLocalPreview();

        setCallState('connected');
        resetMatrixCallSessionMetrics();
        callSessionStartedAtRef.current = Date.now();
        isJoiningRef.current = false;
        lastRoomIdForTelemetryRef.current = roomId;

        if (roomId) {
          logSpaceGroupCallEvent({
            name: 'hypha.group_call.connected',
            roomId,
            kind,
            groupCallId: newSessionId,
          });
        }

        const t1 =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (joinStartedAtRef.current != null) {
          const joinMs = Math.round(t1 - joinStartedAtRef.current);
          logSpaceGroupCallEvent({
            name: 'hypha.group_call.join_ms',
            roomId,
            kind,
            joinMs,
          });
          joinStartedAtRef.current = null;
        }
      } catch (e) {
        /**
         * `setMicrophoneEnabled`/`setCameraEnabled` ran concurrently above — one
         * can already have published a live track to the SFU before the other
         * rejected and this catch ran. `liveKitRoomRef` only gets set on full
         * success, so without this the orphaned room (and its published track)
         * would never be disconnected, leaking local audio/video to other
         * participants after a failed join.
         */
        if (
          lkRoomForJoinAttempt &&
          liveKitRoomRef.current !== lkRoomForJoinAttempt
        ) {
          void lkRoomForJoinAttempt.disconnect().catch(() => undefined);
        }
        if (joinEpoch !== joinEpochRef.current) {
          /**
           * #3043: a cancelled join that failed after publishing its membership: remove it, unless
           * a newer join has published one since.
           */
          const staleSession = sessionForJoinAttempt;
          if (
            staleSession &&
            owedLeave &&
            owedLeavesRef.current.get(staleSession) === owedLeave
          ) {
            void leaveRtcSession(staleSession).catch(() => undefined);
          }
          abandonStaleJoin();
          return;
        }
        isJoiningRef.current = false;
        const permissionLike = isPermissionLikeGroupCallError(e);
        const code: SpaceGroupCallErrorCode = permissionLike
          ? 'PERMISSION_DENIED'
          : isDeviceNotFoundGroupCallError(e)
          ? 'DEVICE_NOT_FOUND'
          : 'WEBRTC_FAILED';
        if (isMatrixCallDebugEnabled()) {
          // The mapped errorCode above collapses everything else to
          // WEBRTC_FAILED; log the raw error so we can see what actually
          // rejected (e.g. connect() timeout vs. a specific DOMException).
          console.error(
            '[hypha.group_call.debug] join-step:enter-with-kind-failed',
            {
              roomId,
              kind,
              code,
              elapsedMs: debugElapsedMs(),
              error:
                e instanceof Error
                  ? { name: e.name, message: e.message, stack: e.stack }
                  : String(e),
            },
          );
        }
        setErrorCode(code);
        setCallSessionId(null);
        if (roomId) {
          logSpaceGroupCallEvent({
            name: 'hypha.group_call.error',
            roomId,
            kind,
            errorCode: code,
          });
        }
        recordMatrixCallSessionError(code);
        emitCallSessionEnd('error');
        setCallState('error');
        runCleanup();
        setCallKind(null);
        setThreadContext(null);
        joinStartedAtRef.current = null;
      }
    },
    [
      attachLiveKitListeners,
      authToken,
      client,
      enableLocalCamera,
      prepareMicrophoneForEnable,
      warmUpBackgroundEffectIfSaved,
      spaceSlug,
      roomId,
      refreshLocalPreview,
      runCleanup,
      syncLocalMuteState,
      updateParticipantCount,
      emitCallSessionEnd,
      leaveRtcSession,
    ],
  );

  const enterAudio = useCallback(
    async (threadRootEventId?: string) => {
      await enterWithKind('audio', threadRootEventId);
    },
    [enterWithKind],
  );

  const enterVideo = useCallback(
    async (threadRootEventId?: string) => {
      await enterWithKind('video', threadRootEventId);
    },
    [enterWithKind],
  );

  /**
   * #2456 D2c/D2e "Refresh call" entry point. Historically did its own eviction fetch here before
   * calling `enterWithKind` — now redundant (and a real UX bug: it added a whole extra network
   * round-trip *before* `enterWithKind`'s `setCallState('initializing')` ever ran, so the busy/
   * disabled UI had a visible gap where clicking Refresh appeared to do nothing). `enterWithKind`
   * itself now does the same self-membership check + eviction unconditionally — for *any* join,
   * not just ones that arrived via this "refresh" entry point — so this is just an alias now. Kept
   * as a separate named function (rather than inlining `enterWithKind` at each call site) only
   * because `rejoinCall` is part of this hook's public return shape, consumed elsewhere.
   */
  const rejoinCall = useCallback(
    async (kind: 'audio' | 'video', threadRootEventId?: string) => {
      await enterWithKind(kind, threadRootEventId);
    },
    [enterWithKind],
  );

  const resetAfterLeave = useCallback(() => {
    abortInFlightJoin(joinEpochRef, isJoiningRef);
    runCleanup();
    setCallState('idle');
    setErrorCode(null);
    setCallKind(null);
    setIsScreensharing(false);
    setScreenshareTakeoverIncoming(null);
    setScreenshareTakeoverPendingId(null);
    setScreenshareTakeoverDenied(false);
    screenshareTakeoverPendingIdRef.current = null;
    setThreadContext(null);
    setParticipantCount(0);
    setTabBackgroundWhileInCall(false);
  }, [runCleanup]);

  const leave = useCallback(async () => {
    if (callState === 'idle') return;
    if (callState === 'disconnecting') {
      resetAfterLeave();
      return;
    }
    setCallState('disconnecting');
    if (lastRoomIdForTelemetryRef.current) {
      emitCallSessionEnd('user');
      logSpaceGroupCallEvent({
        name: 'hypha.group_call.left',
        roomId: lastRoomIdForTelemetryRef.current,
        kind: lastJoinKindRef.current ?? undefined,
        reason: 'user',
      });
    }
    resetAfterLeave();
  }, [callState, emitCallSessionEnd, resetAfterLeave]);

  const setMicrophoneMuted = useCallback(
    async (muted: boolean) => {
      const lkRoom = liveKitRoomRef.current;
      if (!lkRoom) return false;
      const requests =
        microphoneRequestsRef.current.get(lkRoom) ?? newMicrophoneRequests();
      microphoneRequestsRef.current.set(lkRoom, requests);
      const applied = await requestMicrophoneMuted(
        lkRoom.localParticipant,
        muted,
        requests,
        () => prepareMicrophoneForEnable(lkRoom),
        constraintsForVoicePreset(voiceProcessingPresetRef.current),
      );
      // #2797: counted once it took effect. A failed unmute (mic just unplugged) must not stop
      // the unplug recovery from bringing the microphone back, which is what the member asked.
      if (applied) noteMicrophoneMuteRequest();
      syncLocalMuteState(lkRoom);
      scheduleFeedBatched();
      return applied;
    },
    [
      noteMicrophoneMuteRequest,
      prepareMicrophoneForEnable,
      scheduleFeedBatched,
      syncLocalMuteState,
    ],
  );

  const setCameraMuted = useCallback(
    async (muted: boolean) => {
      const lkRoom = liveKitRoomRef.current;
      if (!lkRoom) return false;
      cameraRequestEpochRef.current += 1;
      const requestEpoch = cameraRequestEpochRef.current;
      cameraRequestedOnRef.current = !muted;
      if (muted) {
        setCameraAccessBlocked(false);
        setBackgroundEffectStatus((status) =>
          status === 'applying' || status === 'failed' ? 'idle' : status,
        );
      } else {
        setCameraDeviceNotice(null);
        const access = await requestLocalCameraAccess(
          preferredCameraForCapture(
            cameraDevicesRef.current,
            savedCameraRef.current,
          ),
        );
        // A newer camera request (e.g. a mute while the permission prompt was open) wins.
        if (cameraRequestEpochRef.current !== requestEpoch) return false;
        if (!access.ok) {
          try {
            await lkRoom.localParticipant.setCameraEnabled(false);
          } catch {
            /* keep UI aligned with SDK */
          }
          setIsLocalVideoMuted(true);
          if (access.reason === 'permission_denied') {
            setCameraAccessBlocked(true);
          }
          return false;
        }
        setCameraAccessBlocked(false);
      }
      let cameraOn = false;
      if (muted) {
        await lkRoom.localParticipant.setCameraEnabled(false);
      } else {
        cameraOn = await enableLocalCamera(lkRoom);
      }
      if (cameraOn) {
        setCallKind('video');
        lastJoinKindRef.current = 'video';
      }
      syncLocalMuteState(lkRoom);
      refreshLocalPreview();
      scheduleFeedBatched();
      /** Whether the request took effect. */
      return muted
        ? !participantHasLiveCamera(lkRoom.localParticipant)
        : cameraOn;
    },
    [
      enableLocalCamera,
      refreshLocalPreview,
      scheduleFeedBatched,
      syncLocalMuteState,
    ],
  );

  /** #2789: runs camera device work one task at a time (switches, unplug, device changes). */
  const runCameraDeviceTask = useCallback(
    <T>(task: () => Promise<T>): Promise<T> => {
      const run = cameraDeviceChainRef.current.then(task, task);
      cameraDeviceChainRef.current = run.catch(() => undefined);
      return run;
    },
    [],
  );

  const cameraLabel = useCallback(
    (deviceId: string | null) =>
      cameraDevicesRef.current.find((camera) => camera.deviceId === deviceId)
        ?.label ?? '',
    [],
  );

  /**
   * #2789: `switchActiveDevice`, then release the camera if it was turned off meanwhile. livekit's
   * `mute()` stops only the capture it has; a restart still waiting on `getUserMedia` then installs
   * its new capture disabled but live, so the camera light stays on. The next camera-on restarts
   * the capture anyway.
   */
  const switchLiveCamera = useCallback(
    async (lkRoom: LiveKitRoom, deviceId: string) => {
      try {
        await lkRoom.switchActiveDevice('videoinput', deviceId);
      } finally {
        const track = lkRoom.localParticipant.getTrackPublication(
          Track.Source.Camera,
        )?.track as LocalVideoTrack | undefined;
        if (track?.isMuted) {
          for (const capture of track.mediaStream?.getVideoTracks() ?? []) {
            if (capture.readyState === 'live') capture.stop();
          }
        }
      }
    },
    [],
  );

  /**
   * #2789: switches the camera live. livekit keeps the track, its publication (no republish) and
   * the background processor (`restartTrack` restarts it with the new capture). It stops the old
   * capture before opening the new one, so a failure leaves no camera: the previous camera comes
   * back, or the camera turns off when that fails too.
   */
  const switchCameraDevice = useCallback(
    async (
      lkRoom: LiveKitRoom,
      deviceId: string,
      previousId: string | null,
    ): Promise<'switched' | 'reverted' | 'off'> => {
      try {
        await switchLiveCamera(lkRoom, deviceId);
        failedCameraDeviceIdRef.current = null;
        return 'switched';
      } catch (err) {
        logCallDebug('camera-device:switch-failed', {
          message: err instanceof Error ? err.message : String(err),
        });
        failedCameraDeviceIdRef.current = deviceId;
      }
      const track = lkRoom.localParticipant.getTrackPublication(
        Track.Source.Camera,
      )?.track as LocalVideoTrack | undefined;
      if (!track || track.isMuted) return 'reverted';
      // A capture opened before the processor failed to restart is not stopped by livekit.
      for (const capture of track.mediaStream?.getVideoTracks() ?? []) {
        if (capture.readyState === 'live') capture.stop();
      }
      if (previousId && previousId !== deviceId) {
        try {
          await switchLiveCamera(lkRoom, previousId);
          return 'reverted';
        } catch (err) {
          logCallDebug('camera-device:revert-failed', {
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
      cameraRequestEpochRef.current += 1;
      cameraRequestedOnRef.current = false;
      await lkRoom.localParticipant
        .setCameraEnabled(false)
        .catch(() => undefined);
      return 'off';
    },
    [switchLiveCamera],
  );

  const afterCameraDeviceChange = useCallback(
    async (lkRoom: LiveKitRoom) => {
      await readActiveCameraDeviceId(lkRoom);
      syncLocalMuteState(lkRoom);
      refreshLocalPreview();
      scheduleFeedBatched();
    },
    [
      readActiveCameraDeviceId,
      refreshLocalPreview,
      scheduleFeedBatched,
      syncLocalMuteState,
    ],
  );

  /**
   * #2789: the member picks a camera. Stored on this device and used for later calls; switched
   * live when the camera is on (when it is off, the next camera-on uses it). A camera that cannot
   * be opened keeps the previous choice and shows a notice.
   */
  const setCameraDevice = useCallback(
    (deviceId: string) =>
      runCameraDeviceTask(async () => {
        const previousSaved = savedCameraRef.current;
        const next: SavedCallCamera = {
          deviceId,
          label: cameraLabel(deviceId),
        };
        savedCameraRef.current = next;
        setSavedCamera(next);
        persistSavedCallCamera(next);
        setCameraDeviceNotice(null);
        const lkRoom = liveKitRoomRef.current;
        if (!lkRoom) return;
        const track = lkRoom.localParticipant.getTrackPublication(
          Track.Source.Camera,
        )?.track as LocalVideoTrack | undefined;
        // No camera track yet: camera-on applies the saved choice. Switching here would store an
        // exact constraint in the room defaults that blocks the fallback if this camera is unplugged.
        if (!track) return;
        const previousId =
          (await track.getDeviceId(false).catch(() => undefined)) ?? null;
        if (!track.isMuted && previousId === deviceId) return;
        setCameraSwitching(true);
        try {
          const outcome = await switchCameraDevice(
            lkRoom,
            deviceId,
            previousId,
          );
          if (outcome !== 'switched') {
            savedCameraRef.current = previousSaved;
            setSavedCamera(previousSaved);
            persistSavedCallCamera(previousSaved);
            setCameraDeviceNotice({
              kind: outcome === 'off' ? 'switch_failed_off' : 'switch_failed',
              label: next.label,
            });
          }
        } finally {
          setCameraSwitching(false);
          await afterCameraDeviceChange(lkRoom);
        }
      }),
    [
      afterCameraDeviceChange,
      cameraLabel,
      runCameraDeviceTask,
      switchCameraDevice,
    ],
  );

  /**
   * #2789: the camera in use stopped (unplugged). livekit first restarts it with the old
   * constraints: a camera without a stored choice usually comes back on another camera that way.
   * A stored (exact) camera cannot, so livekit mutes it; then another camera is used (stored
   * choice first), else the camera stays off. Both end with a notice (Ger, 2026-11-27).
   */
  const handleCameraCaptureEnded = useCallback(
    (lkRoom: LiveKitRoom, track: LocalVideoTrack) =>
      runCameraDeviceTask(async () => {
        // A camera request made while this runs owns the camera state from then on.
        const requestEpoch = cameraRequestEpochRef.current;
        const superseded = () =>
          liveKitRoomRef.current !== lkRoom ||
          cameraRequestEpochRef.current !== requestEpoch;
        const lostId =
          (await track.getDeviceId(false).catch(() => undefined)) ?? null;
        const outcome = await waitForCameraRecovery(track, 5_000);
        if (superseded()) return;
        if (!cameraRequestedOnRef.current) return;
        const cameras = await refreshCameraDevices();
        if (!track.isMuted) {
          const nowId = await readActiveCameraDeviceId(lkRoom);
          if (outcome === 'restarted' && nowId && nowId !== lostId) {
            setCameraDeviceNotice({
              kind: 'disconnected_switched',
              label: cameraLabel(nowId),
            });
          }
          return;
        }
        if (await isLocalCameraPermissionDenied()) {
          cameraRequestedOnRef.current = false;
          setCameraAccessBlocked(true);
          await afterCameraDeviceChange(lkRoom);
          return;
        }
        const fallback = pickFallbackCamera(
          cameras,
          lostId,
          savedCameraRef.current,
        );
        let cameraOn = false;
        if (fallback) {
          await switchLiveCamera(lkRoom, fallback).catch(() => undefined);
          if (superseded()) return;
          cameraOn = await enableLocalCamera(lkRoom).catch(() => false);
        }
        // Not turned on because a newer request arrived: leave the camera to that request.
        if (superseded()) return;
        if (cameraOn) {
          setCameraDeviceNotice({
            kind: 'disconnected_switched',
            label: cameraLabel(fallback),
          });
        } else {
          cameraRequestEpochRef.current += 1;
          cameraRequestedOnRef.current = false;
          await lkRoom.localParticipant
            .setCameraEnabled(false)
            .catch(() => undefined);
          setCameraDeviceNotice({ kind: 'disconnected_off' });
        }
        await afterCameraDeviceChange(lkRoom);
      }),
    [
      afterCameraDeviceChange,
      cameraLabel,
      enableLocalCamera,
      readActiveCameraDeviceId,
      refreshCameraDevices,
      runCameraDeviceTask,
      switchLiveCamera,
    ],
  );

  /**
   * #2789: cameras were plugged in or out. livekit may move the camera to a newly plugged one
   * (`Room.selectDefaultDevices`); the member's stored choice wins while it is plugged in (Ger,
   * 2026-11-27). Without a stored choice livekit's behaviour stays as it was. An unplugged camera
   * in use is handled by `handleCameraCaptureEnded`.
   */
  const handleCameraDevicesChanged = useCallback(
    (lkRoom: LiveKitRoom) =>
      runCameraDeviceTask(async () => {
        failedCameraDeviceIdRef.current = null;
        const cameras = await refreshCameraDevices();
        if (liveKitRoomRef.current !== lkRoom) return;
        const activeId = await readActiveCameraDeviceId(lkRoom);
        const track = lkRoom.localParticipant.getTrackPublication(
          Track.Source.Camera,
        )?.track as LocalVideoTrack | undefined;
        if (!track || track.isMuted || !cameraRequestedOnRef.current) return;
        if (!cameras.some((camera) => camera.deviceId === activeId)) return;
        const preferred = resolvePreferredCamera(
          cameras,
          savedCameraRef.current,
        );
        if (!preferred || preferred === activeId) return;
        logCallDebug('camera-device:restore-choice', {});
        await switchCameraDevice(lkRoom, preferred, activeId);
        await afterCameraDeviceChange(lkRoom);
      }),
    [
      afterCameraDeviceChange,
      readActiveCameraDeviceId,
      refreshCameraDevices,
      runCameraDeviceTask,
      switchCameraDevice,
    ],
  );

  /** #2789: device events of the call's LiveKit room and its camera track. */
  useEffect(() => {
    if (!room) {
      setActiveCameraDeviceId(null);
      return;
    }
    let watchedTrack: LocalVideoTrack | null = null;
    const onEnded = () => {
      if (watchedTrack) void handleCameraCaptureEnded(room, watchedTrack);
    };
    const watchCameraTrack = () => {
      const track =
        (room.localParticipant.getTrackPublication(Track.Source.Camera)
          ?.track as LocalVideoTrack | undefined) ?? null;
      if (track !== watchedTrack) {
        watchedTrack?.off(TrackEvent.Ended, onEnded);
        watchedTrack = track;
        watchedTrack?.on(TrackEvent.Ended, onEnded);
      }
      void readActiveCameraDeviceId(room);
    };
    const onDevicesChanged = () => void handleCameraDevicesChanged(room);
    const onActiveDeviceChanged = (kind: MediaDeviceKind) => {
      if (kind === 'videoinput') void readActiveCameraDeviceId(room);
    };
    room.on(LiveKitRoomEvent.MediaDevicesChanged, onDevicesChanged);
    room.on(LiveKitRoomEvent.ActiveDeviceChanged, onActiveDeviceChanged);
    room.on(LiveKitRoomEvent.LocalTrackPublished, watchCameraTrack);
    room.on(LiveKitRoomEvent.LocalTrackUnpublished, watchCameraTrack);
    watchCameraTrack();
    void refreshCameraDevices();
    return () => {
      room.off(LiveKitRoomEvent.MediaDevicesChanged, onDevicesChanged);
      room.off(LiveKitRoomEvent.ActiveDeviceChanged, onActiveDeviceChanged);
      room.off(LiveKitRoomEvent.LocalTrackPublished, watchCameraTrack);
      room.off(LiveKitRoomEvent.LocalTrackUnpublished, watchCameraTrack);
      watchedTrack?.off(TrackEvent.Ended, onEnded);
    };
  }, [
    room,
    handleCameraCaptureEnded,
    handleCameraDevicesChanged,
    readActiveCameraDeviceId,
    refreshCameraDevices,
  ]);

  /** #2789: the camera the picker marks: the one in use, else the one the next camera-on uses. */
  const selectedCameraDeviceId = useMemo(
    () =>
      (!isLocalVideoMuted ? activeCameraDeviceId : null) ??
      resolvePreferredCamera(cameraDevices, savedCamera) ??
      activeCameraDeviceId,
    [activeCameraDeviceId, cameraDevices, isLocalVideoMuted, savedCamera],
  );

  const dismissCameraDeviceNotice = useCallback(() => {
    setCameraDeviceNotice(null);
  }, []);

  /**
   * #2563: chooses the background effect. Stored on this device and used for the next camera
   * track too. With the camera on, the reconcile applies it live (attach or switch).
   */
  const setBackgroundEffect = useCallback(
    async (effect: CallBackgroundEffect) => {
      backgroundEffectRef.current = effect;
      setBackgroundEffectState(effect);
      persistCallBackgroundEffect(effect);
      lateBackgroundStartsRef.current = 0;
      resetBackgroundFrameDrops();
      const lkRoom = backgroundRoomRef.current ?? liveKitRoomRef.current;
      const publication = lkRoom?.localParticipant.getTrackPublication(
        Track.Source.Camera,
      );
      const track = publication?.track as LocalVideoTrack | undefined;
      // Camera off in a call: warm up now so turning it on is quick.
      if (lkRoom && (!track || publication?.isMuted)) {
        warmUpBackgroundEffectIfSaved();
      }
      await reconcileBackgroundEffect('effect-change');
    },
    [
      reconcileBackgroundEffect,
      resetBackgroundFrameDrops,
      warmUpBackgroundEffectIfSaved,
    ],
  );

  /**
   * #2563: the UI layer hands over the drawn background of the call's space (or null). Until it
   * arrives the "space" effect runs as strong blur; then the reconcile switches to it.
   */
  const setSpaceBackgroundImage = useCallback(
    async (src: string | null) => {
      if (spaceBackgroundImageRef.current === src) return;
      spaceBackgroundImageRef.current = src;
      setSpaceBackgroundImageState(src);
      if (backgroundEffectRef.current.kind !== 'space') return;
      await reconcileBackgroundEffect('space-image');
    },
    [reconcileBackgroundEffect],
  );

  /**
   * #2563: the UI layer hands over the member's images on this device (id -> `blob:` URL), or null
   * while not loaded. A chosen image that is no longer there runs as strong blur.
   */
  const setUploadedBackgroundImages = useCallback(
    async (images: Readonly<Record<string, string>> | null) => {
      uploadedBackgroundImagesRef.current = images;
      if (backgroundEffectRef.current.kind !== 'upload') return;
      await reconcileBackgroundEffect('uploads');
    },
    [reconcileBackgroundEffect],
  );

  const setScreensharingEnabled = useCallback(
    (
      enabled: boolean,
      options?: {
        surfaceMode?: CallScreenshareSurfaceMode;
        /** Called with the browser's error name if this share start fails. */
        onStartError?: (errorName: string) => void;
      },
    ) => {
      if (options?.surfaceMode) {
        screenshareSurfaceModeRef.current = options.surfaceMode;
      }
      const run = async () => {
        const lkRoom = liveKitRoomRef.current;
        if (!lkRoom) return;
        setScreenshareErrorCode(null);

        const sdkSharing = isLocalScreenshareActiveInRoom(lkRoom);
        if (enabled) {
          if (sdkSharing) {
            setIsScreensharing(true);
            return;
          }
          const localUserId = client?.getUserId()?.trim() ?? null;
          const remoteOwner = getRemoteScreenshareOwnerFromRoom(lkRoom);
          logCallDebug('screenshare-takeover:detect-remote-owner', {
            localUserId,
            remoteOwnerUserId: remoteOwner?.userId ?? null,
            remoteParticipantCount: lkRoom.remoteParticipants.size,
            remoteScreensharePublications: Array.from(
              lkRoom.remoteParticipants.values(),
            ).map((p) => {
              const pub = p.getTrackPublication(Track.Source.ScreenShare);
              return {
                identity: p.identity,
                hasPublication: pub != null,
                hasTrack: pub?.track != null,
                isMuted: pub?.isMuted ?? null,
              };
            }),
          });
          if (
            remoteOwner &&
            localUserId &&
            remoteOwner.userId !== localUserId
          ) {
            const requestId = crypto.randomUUID();
            screenshareTakeoverPendingIdRef.current = requestId;
            setScreenshareTakeoverPendingId(requestId);
            setScreenshareTakeoverDenied(false);
            logCallDebug('screenshare-takeover:request-flow', {
              requestId,
              targetUserId: remoteOwner.userId,
            });
            await sendScreenshareTakeoverEvent(
              'request',
              requestId,
              localUserId,
              remoteOwner.userId,
            );
            return;
          }
          logCallDebug('screenshare-takeover:direct-enable', {
            reason: !remoteOwner
              ? 'no-remote-owner-detected'
              : 'remote-owner-is-self',
          });
          /**
           * Set only for a start that really runs (starts are queued; no-op and takeover
           * paths return earlier), so it reports only this start's own failure.
           */
          screenshareStartErrorRef.current = options?.onStartError ?? null;
          await enableLocalScreenshareDirect(lkRoom);
          return;
        }

        if (!sdkSharing && !isScreensharingRef.current) {
          setIsScreensharing(false);
          setScreenshareTabAudioMissing(false);
          return;
        }

        await reconcileLocalScreenshareStop(lkRoom);
      };

      const next = screenshareMutationRef.current.then(run, run);
      screenshareMutationRef.current = next;
      return next;
    },
    [
      client,
      enableLocalScreenshareDirect,
      reconcileLocalScreenshareStop,
      sendScreenshareTakeoverEvent,
    ],
  );

  setScreensharingEnabledRef.current = setScreensharingEnabled;

  const toggleScreensharing = useCallback(() => {
    const lkRoom = liveKitRoomRef.current;
    if (!lkRoom) return;
    const sdkSharing = isLocalScreenshareActiveInRoom(lkRoom);
    const sharing = sdkSharing || isScreensharingRef.current;
    void setScreensharingEnabled(!sharing);
  }, [setScreensharingEnabled]);

  const approveScreenshareTakeover = useCallback(
    async (request: ScreenshareTakeoverIncoming) => {
      const lkRoom = liveKitRoomRef.current;
      const localUserId = client?.getUserId()?.trim();
      if (!lkRoom || !localUserId || !request.requestId.trim()) return;
      setScreenshareTakeoverIncoming(null);
      try {
        if (isLocalScreenshareActiveInRoom(lkRoom)) {
          await lkRoom.localParticipant.setScreenShareEnabled(false);
        }
      } catch {
        // continue — still notify requester
      }
      syncLocalScreenshareState(lkRoom);
      await sendScreenshareTakeoverEvent(
        'approve',
        request.requestId.trim(),
        request.requesterUserId,
        localUserId,
      );
      scheduleFeedBatched();
      window.setTimeout(scheduleFeedBatched, 350);
      window.setTimeout(scheduleFeedBatched, 900);
    },
    [
      client,
      scheduleFeedBatched,
      sendScreenshareTakeoverEvent,
      syncLocalScreenshareState,
    ],
  );

  const denyScreenshareTakeover = useCallback(
    async (request: ScreenshareTakeoverIncoming) => {
      const localUserId = client?.getUserId()?.trim();
      if (!localUserId || !request.requestId.trim()) return;
      setScreenshareTakeoverIncoming(null);
      await sendScreenshareTakeoverEvent(
        'deny',
        request.requestId.trim(),
        request.requesterUserId,
        localUserId,
      );
    },
    [client, sendScreenshareTakeoverEvent],
  );

  const dismissScreenshareTakeoverPrompt = useCallback(() => {
    setScreenshareTakeoverIncoming(null);
    setScreenshareTakeoverPendingId(null);
    setScreenshareTakeoverDenied(false);
    screenshareTakeoverPendingIdRef.current = null;
  }, []);

  const cancelScreenshareTakeoverRequest = useCallback(async () => {
    const localUserId = client?.getUserId()?.trim();
    const requestId = screenshareTakeoverPendingIdRef.current;
    if (!localUserId || !requestId) {
      dismissScreenshareTakeoverPrompt();
      return;
    }
    await sendScreenshareTakeoverEvent('cancel', requestId, localUserId);
    dismissScreenshareTakeoverPrompt();
  }, [client, dismissScreenshareTakeoverPrompt, sendScreenshareTakeoverEvent]);

  const setVoiceProcessingPreset = useCallback(
    async (preset: SpaceGroupCallVoiceProcessingPreset) => {
      setVoiceProcessingPresetState(preset);
      persistVoiceProcessingPreset(preset);
      voiceProcessingPresetRef.current = preset;

      const lkRoom = liveKitRoomRef.current;
      if (lkRoom) {
        // #2797: never concurrently with a microphone switch (both restart the mic track).
        await runMicrophoneDeviceTask(() =>
          applyVoiceProcessingPresetToRoom(lkRoom, preset),
        );
      }
    },
    [runMicrophoneDeviceTask],
  );

  useEffect(() => {
    setVoiceProcessingPresetState(readVoiceProcessingPreset());
  }, []);

  useEffect(() => {
    const supported = supportsCallBackgroundEffects();
    backgroundEffectSupportedRef.current = supported;
    setBackgroundEffectSupported(supported);
    const stored = readStoredCallBackgroundEffect();
    backgroundEffectRef.current = stored;
    setBackgroundEffectState(stored);
    const camera = readSavedCallCamera();
    savedCameraRef.current = camera;
    setSavedCamera(camera);
  }, []);

  useEffect(() => {
    voiceProcessingPresetRef.current = voiceProcessingPreset;
  }, [voiceProcessingPreset]);

  useEffect(() => {
    if (captureMode === 'none') {
      if (!recordingFinalizeInFlightRef.current) {
        setRecordingStatus('idle');
      }
      return;
    }
    void beginCaptureRuntimeAsync();
  }, [
    beginCaptureRuntimeAsync,
    captureMode,
    callState,
    callSessionId,
    feedVersion,
    room,
    roomId,
  ]);

  useEffect(() => {
    if (captureMode === 'none') return;
    if (recordingRuntimeRef.current) return;
    if (recordingFinalizeInFlightRef.current) return;
    if (recordingStatus !== 'idle') return;
    if (callState === 'connecting' || callState === 'initializing') return;
    if (!isCaptureEligibleCallState(callState)) return;

    const sessionId = callSessionId?.trim();
    const activeRoom = roomId?.trim();
    if (!sessionId || !activeRoom) return;

    const timer = window.setTimeout(() => {
      if (captureModeRef.current === 'none') return;
      if (recordingRuntimeRef.current) return;
      if (recordingFinalizeInFlightRef.current) return;
      void beginCaptureRuntimeAsync().then((started) => {
        if (started) return;
        if (captureModeRef.current === 'none') return;
        if (recordingRuntimeRef.current) return;
        setRecordingStatus('error');
        setRecordingError(
          'Call capture could not start. Check microphone permissions, then try again.',
        );
        setCaptureMode('none');
      });
    }, CAPTURE_START_STALL_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    beginCaptureRuntimeAsync,
    callState,
    captureMode,
    callSessionId,
    room,
    recordingStatus,
    roomId,
  ]);

  useEffect(() => {
    if (recordingStatus !== 'recording' && recordingStatus !== 'paused') {
      setRecordingWarning(null);
      return;
    }
    const evaluateLimits = () => {
      const runtime = recordingRuntimeRef.current;
      if (!runtime) return;
      const startedMs = Date.parse(runtime.startedAt);
      if (!Number.isFinite(startedMs)) return;
      const elapsedSeconds = Math.max(
        0,
        Math.floor((Date.now() - startedMs) / 1000),
      );
      const evaluation = evaluateCallRecordingCaptureLimits({
        elapsedSeconds,
        hasVideo: runtime.hasVideoRecording,
      });
      setRecordingWarning(
        evaluation.warningCode
          ? {
              code: evaluation.warningCode,
              remainingMinutes: Math.max(
                1,
                Math.ceil(evaluation.remainingDurationSeconds / 60),
              ),
              remainingSizeMb: Math.max(
                1,
                Math.ceil(evaluation.remainingBytes / (1024 * 1024)),
              ),
            }
          : null,
      );
    };
    evaluateLimits();
    const timer = window.setInterval(evaluateLimits, CAPTURE_LIMIT_CHECK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [recordingStatus]);

  const retryRecordingUpload = useCallback(async () => {
    const pending = pendingRecordingUploadRef.current;
    if (!pending) return;
    setRecordingStatus('uploading');
    setRecordingError(null);
    try {
      const result = await uploadRecordedCallArtifactWithRetry({
        authToken: pending.authToken,
        spaceSlug: pending.spaceSlug,
        roomId: pending.roomId,
        callSessionId: pending.callSessionId,
        blob: pending.blob,
        mimeType: pending.mimeType,
        transcriptText: pending.transcriptText,
        startedAt: pending.startedAt,
        endedAt: pending.endedAt,
        launchContext: pending.launchContext,
      });
      if (!result.recording_stored) {
        throw new Error('Recording upload did not persist media.');
      }
      pendingRecordingUploadRef.current = null;
      clearPersistedPendingRecordingUpload();
      setCanRetryRecordingUpload(false);
      setRecordingStatus('idle');
      setRecordingError(null);
      onCallArtifactsUploadedRef.current?.({
        spaceSlug: pending.spaceSlug,
        roomId: pending.roomId,
        saved: 'recording',
      });
    } catch (error) {
      downloadCallRecordingBackup(
        pending.blob,
        pending.callSessionId,
        pending.mimeType,
      );
      setRecordingStatus('error');
      setRecordingError(
        `${
          error instanceof Error ? error.message : String(error)
        } A copy was saved to your downloads folder — use Retry upload.`,
      );
    }
  }, []);

  const startCapture = useCallback(
    (mode?: Exclude<SpaceGroupCallCaptureMode, 'none'>) => {
      if (recordingFinalizeInFlightRef.current) return;
      const nextMode = mode ?? capturePreference;
      setCapturePreference(nextMode);
      setCapturePreferenceSelected(true);
      setRecordingError(null);
      if (recordingRuntimeRef.current && captureModeRef.current !== 'none') {
        return;
      }
      captureModeRef.current = nextMode;
      setCaptureMode(nextMode);
      const token = latestAuthTokenRef.current;
      const slug = latestSpaceSlugRef.current;
      const activeRoom =
        roomId?.trim() || pinnedUploadContextRef.current?.roomId?.trim() || '';
      if (token && slug && activeRoom) {
        pinnedUploadContextRef.current = nextPinnedUploadContext(
          pinnedUploadContextRef.current,
          { authToken: token, spaceSlug: slug, roomId: activeRoom },
        );
      }
      void beginCaptureRuntimeAsync();
    },
    [beginCaptureRuntimeAsync, capturePreference, roomId],
  );

  const stopCapture = useCallback(() => {
    const pendingMode = captureModeRef.current;
    void (async () => {
      await waitForCaptureBootstrap();
      if (
        !recordingRuntimeRef.current &&
        !recordingFinalizeInFlightRef.current
      ) {
        if (
          pendingMode === 'recording_with_transcript' ||
          pendingMode === 'transcript_only'
        ) {
          await beginCaptureRuntimeAsync();
        }
      }
      if (recordingRuntimeRef.current || recordingFinalizeInFlightRef.current) {
        finalizeRecording();
      } else if (
        pendingMode === 'recording_with_transcript' ||
        pendingMode === 'transcript_only'
      ) {
        setRecordingStatus('error');
        setRecordingError(
          'Capture did not start. Wait until the record indicator turns red, speak for a few seconds, then stop again.',
        );
        void announceCaptureNotice('stopped', pendingMode);
      } else {
        setRecordingStatus('idle');
        setRecordingError(null);
      }
      setCaptureMode('none');
    })();
  }, [
    announceCaptureNotice,
    beginCaptureRuntimeAsync,
    finalizeRecording,
    waitForCaptureBootstrap,
  ]);

  const pauseCapture = useCallback(() => {
    const runtime = recordingRuntimeRef.current;
    if (!runtime) return;
    if (recordingStatus === 'paused' || recordingStatus === 'uploading') return;
    runtime.pauseRecorder?.();
    void Promise.resolve(runtime.pauseTranscript?.()).finally(() => {
      setRecordingStatus('paused');
    });
  }, [recordingStatus]);

  const resumeCapture = useCallback(() => {
    const runtime = recordingRuntimeRef.current;
    if (!runtime) return;
    if (recordingStatus !== 'paused') return;
    runtime.resumeRecorder?.();
    runtime.resumeTranscript?.();
    setRecordingStatus('recording');
  }, [recordingStatus]);

  useEffect(() => {
    if (!client || !roomId?.trim()) {
      setActiveRoomCapture(null);
      return;
    }
    const activeRoomId = roomId.trim();
    const room = client.getRoom(activeRoomId);
    if (!room) {
      setActiveRoomCapture(null);
      return;
    }
    const localUserId = client.getUserId() ?? null;
    const syncFromTimeline = () => {
      const recent = room.getLiveTimeline()?.getEvents()?.slice().reverse();
      if (!recent?.length) {
        setActiveRoomCapture(null);
        return;
      }
      setActiveRoomCapture(
        resolveActiveRoomCaptureFromEvents(
          recent,
          (senderId) => {
            const member = room.getMember(senderId);
            return member
              ? matrixMemberDisplayLabel(member, senderId)
              : senderId;
          },
          localUserId,
        ),
      );
    };

    syncFromTimeline();
    const onTimeline = () => {
      syncFromTimeline();
    };
    room.on(RoomEvent.Timeline, onTimeline);
    return () => {
      room.off(RoomEvent.Timeline, onTimeline);
    };
  }, [client, roomId]);

  useEffect(() => {
    screenshareTakeoverPendingIdRef.current = screenshareTakeoverPendingId;
  }, [screenshareTakeoverPendingId]);

  useEffect(() => {
    if (!client || !roomId?.trim() || callState !== 'connected') {
      setScreenshareTakeoverIncoming(null);
      return;
    }
    const activeRoomId = roomId.trim();
    const matrixRoom = client.getRoom(activeRoomId);
    const lkRoom = liveKitRoomRef.current;
    if (!matrixRoom || !lkRoom) return;

    const localUserId = client.getUserId() ?? null;
    const syncTakeoverFromTimeline = () => {
      const recent = matrixRoom
        .getLiveTimeline()
        ?.getEvents()
        ?.slice()
        .reverse();
      if (!recent?.length) return;

      const isLocalSharing = isLocalScreenshareActiveInRoom(lkRoom);
      const incoming = resolveIncomingScreenshareTakeover(
        recent,
        localUserId,
        isLocalSharing,
        (senderId) => matrixRoom.getMember(senderId)?.name || senderId,
      );
      const takeoverEventCount = recent.filter((event) =>
        isScreenshareTakeoverEvent(event),
      ).length;
      const debugSignature = JSON.stringify([
        isLocalSharing,
        takeoverEventCount,
        incoming?.requestId ?? null,
        screenshareTakeoverPendingIdRef.current,
      ]);
      if (debugSignature !== screenshareTakeoverDebugSignatureRef.current) {
        screenshareTakeoverDebugSignatureRef.current = debugSignature;
        logCallDebug('screenshare-takeover:timeline-sync', {
          localUserId,
          isLocalSharing,
          takeoverEventCount,
          incomingRequestId: incoming?.requestId ?? null,
          incomingRequesterUserId: incoming?.requesterUserId ?? null,
          pendingRequestId: screenshareTakeoverPendingIdRef.current,
        });
      }
      setScreenshareTakeoverIncoming(incoming);

      const pendingId = screenshareTakeoverPendingIdRef.current;
      if (pendingId) {
        const outcome = resolveScreenshareTakeoverOutcome(
          recent,
          localUserId,
          pendingId,
        );
        logCallDebug('screenshare-takeover:outcome-check', {
          pendingId,
          outcome,
        });
        if (outcome === 'approved') {
          screenshareTakeoverPendingIdRef.current = null;
          setScreenshareTakeoverPendingId(null);
          setScreenshareTakeoverDenied(false);
          void enableLocalScreenshareDirect(lkRoom);
          scheduleFeedBatched();
          window.setTimeout(scheduleFeedBatched, 350);
          window.setTimeout(scheduleFeedBatched, 900);
        } else if (outcome === 'denied') {
          screenshareTakeoverPendingIdRef.current = null;
          setScreenshareTakeoverPendingId(null);
          setScreenshareTakeoverDenied(true);
        }
      }
    };

    syncTakeoverFromTimeline();
    const onTimeline = () => {
      syncTakeoverFromTimeline();
    };
    matrixRoom.on(RoomEvent.Timeline, onTimeline);
    return () => {
      matrixRoom.off(RoomEvent.Timeline, onTimeline);
    };
  }, [
    callState,
    client,
    enableLocalScreenshareDirect,
    feedVersion,
    isScreensharing,
    roomId,
    scheduleFeedBatched,
  ]);

  const remoteScreenshareActive = useMemo(() => {
    const lkRoom = liveKitRoomRef.current ?? room;
    if (!lkRoom || isLocalScreenshareActiveInRoom(lkRoom)) return false;
    return isRemoteScreenshareActiveInRoom(lkRoom);
  }, [feedVersion, room, isScreensharing]);

  const captureConsent = useMemo(() => {
    const localCapture = resolveLocalCaptureConsent({
      captureMode,
      recordingStatus,
    });
    return resolveCaptureConsent(activeRoomCapture, localCapture);
  }, [activeRoomCapture, captureMode, recordingStatus]);

  useEffect(() => {
    if (!liveKitRoomRef.current) return;
    const pinnedCallRoomId = activeCallRoomIdRef.current;
    if (pinnedCallRoomId) {
      // Never tear down a pinned call when the hook room id changes or clears
      // (e.g. navigating to another space while the dock keeps the call).
      if (roomId !== pinnedCallRoomId) return;
      return;
    }
    if (activeCallRoomIdRef.current === roomId) return;
    if (lastRoomIdForTelemetryRef.current) {
      emitCallSessionEnd('room');
      logSpaceGroupCallEvent({
        name: 'hypha.group_call.left',
        roomId: lastRoomIdForTelemetryRef.current,
        kind: lastJoinKindRef.current ?? undefined,
        reason: 'room',
      });
    }
    setCallState('disconnecting');
    abortInFlightJoin(joinEpochRef, isJoiningRef);
    runCleanup();
    setCallState('idle');
    setErrorCode(null);
    setCallKind(null);
    setIsScreensharing(false);
    setScreenshareTakeoverIncoming(null);
    setScreenshareTakeoverPendingId(null);
    setScreenshareTakeoverDenied(false);
    screenshareTakeoverPendingIdRef.current = null;
    setThreadContext(null);
    setParticipantCount(0);
    setScreenshareErrorCode(null);
    setTabBackgroundWhileInCall(false);
  }, [emitCallSessionEnd, roomId, runCleanup]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => {
      const inCall =
        callState === 'connecting' ||
        callState === 'connected' ||
        callState === 'awaiting_media' ||
        callState === 'initializing';
      const pipWindowOpen = isDocumentPictureInPictureWindowOpen();
      setTabBackgroundWhileInCall(
        inCall &&
          typeof document !== 'undefined' &&
          document.hidden &&
          !pipWindowOpen,
      );
      if (document.hidden || !inCall) return;
      const lkRoom = liveKitRoomRef.current;
      if (!lkRoom) return;
      scheduleFeedBatched();
      refreshLocalPreview();
    };
    document.addEventListener('visibilitychange', onVis);
    onVis();
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [callState, refreshLocalPreview, scheduleFeedBatched]);

  useEffect(() => {
    return () => {
      if (liveKitRoomRef.current && lastRoomIdForTelemetryRef.current) {
        emitCallSessionEnd('unmount');
        logSpaceGroupCallEvent({
          name: 'hypha.group_call.left',
          roomId: lastRoomIdForTelemetryRef.current,
          kind: lastJoinKindRef.current ?? undefined,
          reason: 'unmount',
        });
      }
      abortInFlightJoin(joinEpochRef, isJoiningRef);
      runCleanupRef.current();
    };
  }, [emitCallSessionEnd]);

  const resetAfterLeaveRef = useRef(resetAfterLeave);
  resetAfterLeaveRef.current = resetAfterLeave;
  /**
   * #3043: leaving when the page really goes away. Never in `beforeunload`, which runs before the
   * browser's prompt is answered: Cancel must keep the call.
   */
  useEffect(() => {
    let leftOnPageHide = false;
    const onPageHide = () => {
      const lkRoom = liveKitRoomRef.current ?? joiningLiveKitRoomRef.current;
      const liveInCall =
        isJoiningRef.current ||
        (liveKitRoomRef.current != null &&
          liveKitRoomRef.current.state !== ConnectionState.Disconnected);
      const leaves = pageLeavesToSend(owedLeavesRef.current, {
        liveSession: liveInCall ? rtcSessionRef.current : null,
        otherTabRoomId: getRemoteGroupCallHold()?.roomId ?? null,
      });
      for (const leave of leaves) sendCallLeaveWithKeepalive(leave);
      if (lkRoom) {
        leftOnPageHide = true;
        /** Our own disconnect, not a failed call. */
        liveKitListenerCleanupRef.current?.();
        liveKitListenerCleanupRef.current = null;
        void lkRoom.disconnect().catch(() => undefined);
      }
      leftOnPageHide ||= isJoiningRef.current;
      releaseGroupCallHoldOnPageHide();
    };
    /**
     * Back from the back/forward cache: the call was left. Cleared here, or the SDK would find its
     * membership gone and publish it again, with no audio or video behind it.
     */
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !leftOnPageHide) return;
      leftOnPageHide = false;
      resetAfterLeaveRef.current();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  /** The joined call's memberships: raise hand and reactions point at them. */
  const inJoinedCall =
    callState !== 'idle' &&
    callState !== 'error' &&
    callState !== 'disconnecting';
  useEffect(() => {
    const session = rtcSessionRef.current;
    if (!inJoinedCall || !session) {
      setCallMemberships(NO_CALL_MEMBERSHIPS);
      return;
    }
    const sync = () => {
      const next = session.memberships
        .filter((m) => !m.isExpired())
        .map(({ eventId, userId, deviceId }) => ({
          eventId,
          userId,
          deviceId,
        }));
      setCallMemberships((prev) =>
        prev.length === next.length &&
        prev.every((m, i) => m.eventId === next[i]?.eventId)
          ? prev
          : next,
      );
    };
    session.on(MATRIX_RTC_SESSION_EVENT.MembershipsChanged, sync);
    sync();
    return () => {
      session.off(MATRIX_RTC_SESSION_EVENT.MembershipsChanged, sync);
    };
    /** `callState`: the session ref is set while the join is under way. */
  }, [callState, inJoinedCall]);

  const idleRtcSessionUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    idleRtcSessionUnsubRef.current?.();
    idleRtcSessionUnsubRef.current = null;
    setIdleRoomParticipantCount(0);
    setIdleInCallUserIds([]);
    setSelfStaleCallPresence(false);
    setSelfPresenceChecked(false);

    if (!client) return;
    if (!roomId?.trim()) {
      setSelfPresenceChecked(true);
      return;
    }
    /** Not our concern here — the connected-tab UI doesn't gate on this flag. */
    if (liveKitRoomRef.current) {
      setSelfPresenceChecked(true);
      return;
    }
    if (callState !== 'idle' && callState !== 'error') {
      setSelfPresenceChecked(true);
      return;
    }

    const myId = client.getUserId() ?? null;
    /** `let`, not `const` — reassigned once the room-added event resolves it below. Everything
     * that reads it (`syncIdleParticipants`) only ever runs after it's confirmed non-null. */
    let matrixRoom = client.getRoom(roomId);

    let watchedSession: MatrixRtcSessionLike | null = null;

    const unwatchMemberships = () => {
      if (watchedSession) {
        watchedSession.off(
          MATRIX_RTC_SESSION_EVENT.MembershipsChanged,
          syncIdleParticipants,
        );
        watchedSession = null;
      }
    };

    const syncIdleParticipants = () => {
      if (!matrixRoom) return;
      if (liveKitRoomRef.current) return;
      const session = getMatrixRtcSession(client, matrixRoom);
      if (watchedSession !== session) {
        unwatchMemberships();
        watchedSession = session;
        session.on(
          MATRIX_RTC_SESSION_EVENT.MembershipsChanged,
          syncIdleParticipants,
        );
      }
      const p = readParticipantsFromRtcMemberships(session.memberships, myId);
      const selfMembership = myId
        ? session.memberships.find((m) => m.sender === myId && !m.isExpired?.())
        : undefined;
      logCallDebug('idle-room-participants:synced', {
        roomId,
        myId,
        totalMemberships: session.memberships.length,
        senders: session.memberships.map((m) => ({
          sender: m.sender,
          expired: m.isExpired(),
        })),
        idleParticipantCount: p.count,
        selfStalePresence: Boolean(selfMembership),
      });
      setSelfStaleCallPresence(Boolean(selfMembership));
      setSelfPresenceChecked(true);
      /** A lingering NOT_READY error from an earlier premature click (before the room finished
       * syncing) is just that same sync delay — clear it now that we have a real answer, however
       * this resolved (immediately, via the room-added event, or via the 20s backstop). Previously
       * this only happened in the backstop's own timeout callback, so the event-driven path (the
       * common case) left the stale error sitting next to the now-correct "In this call" status. */
      if (errorCodeRef.current === 'NOT_READY') {
        setErrorCode(null);
        setCallState('idle');
      }
      if (p.count === 0) {
        setIdleRoomParticipantCount(0);
        setIdleInCallUserIds([]);
        return;
      }
      setIdleRoomParticipantCount(p.count);
      setIdleInCallUserIds(p.inCallUserIds);
    };

    let onRoomAdded: ((room: MatrixSdk.Room) => void) | null = null;
    /** Purely a diagnostic safety net for a genuinely pathological sync — the actual duplicate-
     * join guard is the authoritative re-check `enterWithKind` does at the real moment of
     * joining, not this. This only exists so the skeleton doesn't spin forever; it doesn't claim
     * to know the real answer. */
    let backstopTimer: ReturnType<typeof setTimeout> | null = null;

    if (matrixRoom) {
      syncIdleParticipants();
    } else {
      onRoomAdded = (room) => {
        if (room.roomId !== roomId) return;
        matrixRoom = client.getRoom(roomId);
        if (!matrixRoom) return;
        if (onRoomAdded) client.off(ClientEvent.Room, onRoomAdded);
        if (backstopTimer != null) {
          clearTimeout(backstopTimer);
          backstopTimer = null;
        }
        syncIdleParticipants();
      };
      client.on(ClientEvent.Room, onRoomAdded);
      backstopTimer = setTimeout(() => {
        setSelfPresenceChecked(true);
        /** A lingering NOT_READY error from an earlier premature click is just this same
         * slow-room-sync symptom — clear it instead of showing it next to now-enabled call
         * buttons, which read as contradictory ("not ready" + clickable at once). */
        if (errorCodeRef.current === 'NOT_READY') {
          setErrorCode(null);
          setCallState('idle');
        }
      }, 20000);
    }

    const unsub = () => {
      unwatchMemberships();
      if (onRoomAdded) client.off(ClientEvent.Room, onRoomAdded);
      if (backstopTimer != null) clearTimeout(backstopTimer);
    };
    idleRtcSessionUnsubRef.current = unsub;
    return () => {
      unsub();
    };
  }, [client, roomId, callState]);

  const dismissScreenshareError = useCallback(() => {
    setScreenshareErrorCode(null);
  }, []);

  const dismissScreenshareTabAudioHint = useCallback(() => {
    setScreenshareTabAudioMissing(false);
  }, []);

  const retryScreenshareWithTabAudio = useCallback(() => {
    const lkRoom = liveKitRoomRef.current;
    if (!lkRoom || !isLocalScreenshareActiveInRoom(lkRoom)) {
      return Promise.resolve();
    }

    const run = async () => {
      screenshareSurfaceModeRef.current = 'browser';
      setScreenshareTabAudioMissing(false);
      await reconcileLocalScreenshareStop(lkRoom);
      await enableLocalScreenshareDirect(lkRoom);
    };

    const next = screenshareMutationRef.current.then(run, run);
    screenshareMutationRef.current = next;
    return next;
  }, [enableLocalScreenshareDirect, reconcileLocalScreenshareStop]);

  const dismissCameraAccessBlocked = useCallback(() => {
    setCameraAccessBlocked(false);
  }, []);

  useEffect(() => {
    if (!recordingRuntimeRef.current) return;
    if (callState === 'idle' || callState === 'error') {
      finalizeRecording();
      setCaptureMode('none');
    }
  }, [callState, finalizeRecording]);

  const dismissCallError = useCallback(() => {
    if (callState !== 'error') return;
    setErrorCode(null);
    setCallState('idle');
    setCallKind(null);
    setThreadContext(null);
    isJoiningRef.current = false;
  }, [callState]);

  const updateCapturePreference = useCallback(
    (mode: Exclude<SpaceGroupCallCaptureMode, 'none'>) => {
      setCapturePreference(mode);
    },
    [],
  );

  const retryFromError = useCallback(() => {
    if (callState !== 'error') return;
    const k = lastJoinKindRef.current;
    if (!k) {
      setErrorCode(null);
      setCallState('idle');
      return;
    }
    setErrorCode(null);
    setCallState('idle');
    void enterWithKind(k, lastThreadRootEventIdRef.current);
  }, [callState, enterWithKind]);

  const inOurSession =
    callState === 'connecting' ||
    callState === 'connected' ||
    callState === 'awaiting_media' ||
    callState === 'initializing' ||
    callState === 'disconnecting';

  const roomGroupCallDeviceCount = inOurSession
    ? participantCount
    : idleRoomParticipantCount;

  const othersInRoomCallCount = useMemo(() => {
    if (roomGroupCallDeviceCount === 0) return 0;
    if (inOurSession) {
      return Math.max(0, participantCount - 1);
    }
    return roomGroupCallDeviceCount;
  }, [inOurSession, participantCount, roomGroupCallDeviceCount]);

  const inCallUserIdsForRoster = inOurSession
    ? inCallUserIdsFromLiveKitRoom(liveKitRoomRef.current ?? room)
    : idleInCallUserIds;

  const showRoomCallInProgressRaw = useMemo(
    () =>
      !inOurSession &&
      /** #2456 D2c/D2e: also surface the (Refresh-call) opportunity when the only "call in
       * progress" signal is the local user's own stale presence, with nobody else in the room. */
      (idleRoomParticipantCount > 0 || selfStaleCallPresence) &&
      (callState === 'idle' || callState === 'error'),
    [callState, inOurSession, idleRoomParticipantCount, selfStaleCallPresence],
  );

  /**
   * Hysteresis: show quickly when a call appears, hide only after it stays empty.
   * Prevents join-strip blink + repeated chimes when Matrix sync/token recovery flickers.
   */
  const [showRoomCallInProgress, setShowRoomCallInProgress] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (showRoomCallInProgressRaw) {
      timer = setTimeout(() => setShowRoomCallInProgress(true), 250);
    } else {
      /** Hide immediately when the room is empty — avoid "Call in progress — 0 members". */
      const hideDelayMs = idleRoomParticipantCount > 0 ? 2000 : 0;
      timer = setTimeout(() => setShowRoomCallInProgress(false), hideDelayMs);
    }
    return () => {
      if (timer != null) clearTimeout(timer);
    };
  }, [showRoomCallInProgressRaw, idleRoomParticipantCount]);

  return {
    callState,
    callSessionId,
    callMemberships,
    errorCode,
    screenshareErrorCode,
    screenshareTabAudioMissing,
    recordingStatus,
    recordingError,
    recordingWarning,
    canRetryRecordingUpload,
    retryRecordingUpload,
    captureMode,
    setCaptureMode,
    capturePreference,
    capturePreferenceSelected,
    setCapturePreference: updateCapturePreference,
    startCapture,
    pauseCapture,
    resumeCapture,
    stopCapture,
    captureConsent,
    dismissScreenshareError,
    dismissScreenshareTabAudioHint,
    retryScreenshareWithTabAudio,
    cameraAccessBlocked,
    dismissCameraAccessBlocked,
    screenshareTakeoverIncoming,
    screenshareTakeoverPendingId,
    screenshareTakeoverDenied,
    approveScreenshareTakeover,
    denyScreenshareTakeover,
    cancelScreenshareTakeoverRequest,
    dismissScreenshareTakeoverPrompt,
    dismissCallError,
    retryFromError,
    /** Matrix lists others in-call but no remote media after threshold — likely WebRTC/signaling. */
    remoteMediaStall,
    /** Feeds still warming — first ~45s after others appear in the call map. */
    remoteMediaWarming,
    /** Homeserver returned no usable TURN relay ICE servers for this session. */
    turnServerUnavailable,
    dismissTurnServerUnavailableBanner,
    dismissRemoteMediaStallBanner,
    retryRemoteMediaConnection,
    tabBackgroundWhileInCall,
    isCallRecovering,
    activeSpeakerKey,
    isSpeakingNow,
    threadContext,
    callKind,
    enterAudio,
    enterVideo,
    /** #2456 D2c/D2e: true when this room's call already has a stale membership for the local
     * user — drives the "Refresh call" button variant instead of "Join call". */
    selfStaleCallPresence,
    selfPresenceChecked,
    rejoinCall,
    leave,
    setMicrophoneMuted,
    setCameraMuted,
    setScreensharingEnabled,
    toggleScreensharing,
    voiceProcessingPreset,
    setVoiceProcessingPreset,
    unsupportedVoiceProcessingConstraints,
    /** #2563: background effect on the local camera (blur), stored on this device. */
    backgroundEffect,
    setBackgroundEffect,
    backgroundEffectStatus,
    /** The effect's processing is too slow for the camera frame rate (frames drop). */
    backgroundEffectSlow,
    /** False where the browser cannot run the effect; the control is hidden then. */
    backgroundEffectSupported,
    /** #2789: the cameras on this device; labels once camera permission is granted. */
    cameraDevices,
    /** The camera in use, else the one the next camera-on uses; null = browser default. */
    selectedCameraDeviceId,
    /** Picks a camera: stored on this device, switched live when the camera is on. */
    setCameraDevice,
    /** Re-reads the cameras (e.g. when the picker opens). */
    refreshCameraDevices,
    cameraSwitching,
    /** A failed switch or an unplugged camera; the UI shows it until dismissed. */
    cameraDeviceNotice,
    dismissCameraDeviceNotice,
    /** #2797: the microphones on this device; the stored or in-use one; switch; notices. */
    microphoneDevices: microphoneDevice.microphoneDevices,
    selectedMicrophoneDeviceId: microphoneDevice.selectedMicrophoneDeviceId,
    setMicrophoneDevice: microphoneDevice.setMicrophoneDevice,
    refreshMicrophoneDevices: microphoneDevice.refreshMicrophoneDevices,
    microphoneSwitching: microphoneDevice.microphoneSwitching,
    microphoneDeviceNotice: microphoneDevice.microphoneDeviceNotice,
    dismissMicrophoneDeviceNotice:
      microphoneDevice.dismissMicrophoneDeviceNotice,
    /** #2797: the speakers; false where the browser cannot choose the output (picker hidden). */
    speakerSelectionSupported: speakerDevice.speakerSelectionSupported,
    speakerDevices: speakerDevice.speakerDevices,
    selectedSpeakerDeviceId: speakerDevice.selectedSpeakerDeviceId,
    /** The output the call's audio elements use; null = browser default (nothing applied). */
    speakerOutputDeviceId: speakerDevice.speakerOutputDeviceId,
    setSpeakerDevice: speakerDevice.setSpeakerDevice,
    refreshSpeakerDevices: speakerDevice.refreshSpeakerDevices,
    /** Drawn background of the call's space (`blob:` URL) and its setter (UI layer draws it). */
    spaceBackgroundImage,
    setSpaceBackgroundImage,
    /** The member's images on this device (UI layer loads them from IndexedDB). */
    setUploadedBackgroundImages,
    /** WCUX-SHARE-VOICE-5: auto voice boost while presenting from Speech preset. */
    isScreensharing,
    /** Another participant is presenting — local share start is blocked (one at a time). */
    remoteScreenshareActive,
    localPreviewStream,
    /** Devices in the room’s GroupCall (or 0 if none). */
    roomGroupCallDeviceCount,
    /** For copy: when not in the call, all devices are “others”; when in call, max(0, n-1). */
    othersInRoomCallCount,
    /** Matrix user ids with at least one device in the call (room member state + local echo). */
    inCallUserIdsForRoster,
    showRoomCallInProgress,
    participantSummary: {
      count: roomGroupCallDeviceCount,
      others: othersInRoomCallCount,
    },
    isMicrophoneMuted,
    isLocalVideoMuted,
    room,
    feedVersion,
    connectionQuality,
  };
}
