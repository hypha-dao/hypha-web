'use client';

import { Loader2, X } from 'lucide-react';
import type { CallBackgroundEffectControl } from './human-chat-panel-call-background-effect-menu';
import {
  type CallCameraDeviceControl,
  useCallCameraNoticeText,
} from './human-chat-panel-call-camera-menu';
import {
  type CallAudioDeviceControl,
  useCallMicrophoneNoticeText,
} from './human-chat-panel-call-audio-device-menu';
import type {
  CallCameraDeviceNotice,
  CallMicrophoneDeviceNotice,
  CallMood,
} from '@hypha-platform/core/client';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import {
  getCallControlsPhase,
  type SpaceGroupCallCaptureConsent,
  type SpaceGroupCallCaptureMode,
  type SpaceGroupCallErrorCode,
  type SpaceGroupCallRecordingStatus,
  type SpaceGroupCallState,
} from '@hypha-platform/core/client';
import { HumanChatPanelInCallControls } from './human-chat-panel-in-call-controls';
import { HumanChatPanelInCallStatusRow } from './human-chat-panel-in-call-status-row';
import { HumanChatPanelCaptureConsentBanner } from './human-chat-panel-capture-consent-banner';
import { useLocalCallConnectionLevel } from './call-connection-quality-context';
import {
  callAccentAlertActionButtonClassName,
  callAccentAlertCompactRowClassName,
  callAccentAlertDismissClassName,
  callAccentAlertIconButtonClassName,
  callAccentAlertRowClassName,
  callAccentAlertSecondaryText,
  callAccentAlertText,
} from './call-accent-alert-styles';

type HumanChatPanelCallBannerProps = {
  callState: SpaceGroupCallState;
  callKind: 'audio' | 'video' | null;
  errorCode: SpaceGroupCallErrorCode | null;
  /** Local screen share; Phase 4 Share / Stop control. */
  isScreensharing: boolean;
  /** Another participant is presenting — local share start is disabled. */
  remoteScreenshareActive?: boolean;
  /** Non-fatal display-capture error; does not end the call. */
  screenshareErrorCode: SpaceGroupCallErrorCode | null;
  /** Presenter started share without tab/window audio (WCUX-SHARE-AUDIO-2). */
  screenshareTabAudioMissing?: boolean;
  onDismissScreenshareTabAudioHint?: () => void;
  /** Re-open the browser picker and request tab/window audio. */
  onRetryScreenshareWithTabAudio?: () => void;
  /** Camera permission denied when unmuting video mid audio call. */
  cameraAccessBlocked?: boolean;
  onDismissCameraAccessBlocked?: () => void;
  /** #2789: a failed camera switch or an unplugged camera. */
  cameraDeviceNotice?: CallCameraDeviceNotice | null;
  onDismissCameraDeviceNotice?: () => void;
  /** #2797: a failed microphone switch or an unplugged microphone. */
  microphoneDeviceNotice?: CallMicrophoneDeviceNotice | null;
  onDismissMicrophoneDeviceNotice?: () => void;
  /** Matrix token refresh failed mid-call — blocking reconnect (WCUX-SESSION-3). */
  sessionRefreshFailedDuringCall?: boolean;
  onReconnectMatrixSession?: () => void;
  /** True when document is hidden during an active call (Phase 5.1). */
  tabBackgroundWhileInCall: boolean;
  isMicrophoneMuted: boolean;
  isLocalVideoMuted: boolean;
  /** Active devices in the room GroupCall (from Matrix). */
  participantCount: number;
  /** When >=1, show that others are in the call (not the local user—used for "Y others"). */
  othersInRoomCallCount: number;
  /** Others appear in Matrix state but remote video/audio feed never attached (WebRTC/signaling). */
  remoteMediaStall?: boolean;
  /** Remote feeds still warming (CSH-MESH-3). */
  remoteMediaWarming?: boolean;
  /** Homeserver returned no usable TURN relay ICE servers for this session. */
  turnServerUnavailable?: boolean;
  onDismissTurnServerUnavailable?: () => void;
  onDismissRemoteMediaStall?: () => void;
  onRetryRemoteMedia?: () => void;
  /** CSH-SCALE-2 — many participants may reduce mesh quality. */
  showScaleWarning?: boolean;
  onLeave: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onStartScreenshare: () => void;
  onStopScreenshare: () => void;
  voiceProcessingPreset: 'standard' | 'voice_isolation' | 'music';
  /** #2563: background effect control, forwarded to the in-call controls. */
  backgroundEffect?: CallBackgroundEffectControl | null;
  /** #2789: camera choice (Settings and More menus). */
  cameraDevice?: CallCameraDeviceControl | null;
  /** #2797: microphone choice (Settings and More menus). */
  microphoneDevice?: CallAudioDeviceControl | null;
  /** #2797: speaker choice; absent where the browser cannot choose the output. */
  speakerDevice?: CallAudioDeviceControl | null;
  onVoiceProcessingPresetChange: (
    preset: 'standard' | 'voice_isolation' | 'music',
  ) => void;
  unsupportedVoiceProcessingConstraints?: {
    autoGainControl: boolean;
    echoCancellation: boolean;
    noiseSuppression: boolean;
  } | null;
  captureMode: SpaceGroupCallCaptureMode;
  capturePreference: Exclude<SpaceGroupCallCaptureMode, 'none'>;
  capturePreferenceSelected: boolean;
  onCapturePreferenceChange: (
    mode: Exclude<SpaceGroupCallCaptureMode, 'none'>,
  ) => void;
  onStartCapture: (mode?: Exclude<SpaceGroupCallCaptureMode, 'none'>) => void;
  onPauseCapture: () => void;
  onResumeCapture: () => void;
  onStopCapture: () => void;
  recordingStatus: SpaceGroupCallRecordingStatus;
  recordingError: string | null;
  recordingWarning?:
    | import('@hypha-platform/core/client').CallRecordingCaptureWarning
    | null;
  canRetryRecordingUpload?: boolean;
  onRetryRecordingUpload?: () => void;
  /** The recording and transcript menu is offered (default true). */
  captureAvailable?: boolean;
  captureConsent: SpaceGroupCallCaptureConsent | null;
  roomId?: string | null;
  onDismissScreenshareError: () => void;
  /** Reconnect after a recoverable call error. */
  onRetryCall: () => void;
  onDismissCallError: () => void;
  /** #2456: reconnect this tab's own live session with a fresh identity. Only rendered in
   * `leave_only` mode, next to the hangup button. */
  onRefresh?: () => void;
  controlsMode?: 'full' | 'leave_only';
  /** Alerts and consent only — omit participant row and toolbar (e.g. floating dock footer). */
  alertsOnly?: boolean;
  /** Participant status text only — no in-banner controls (mobile dock footer). */
  participantRowOnly?: boolean;
  /** Tighter alert rows for Document PiP. */
  alertDensity?: 'default' | 'pip';
  canSendCallReactions?: boolean;
  localHandRaised?: boolean;
  localAway?: boolean;
  /** The own mood while it runs. */
  localMood?: CallMood | null;
  localEmojiCapped?: boolean;
  onSendReaction?: (emoji: string) => void | Promise<void>;
  onSendMood?: (mood: CallMood) => void | Promise<void>;
  onToggleRaiseHand?: () => void | Promise<void>;
  onToggleAway?: () => void;
  includeReactionsWhenLeaveOnly?: boolean;
};

function errorKey(code: SpaceGroupCallErrorCode): string {
  switch (code) {
    case 'PERMISSION_DENIED':
      return 'callErrorPermission';
    case 'DEVICE_NOT_FOUND':
      return 'callErrorDeviceNotFound';
    case 'NOT_READY':
      return 'callErrorNotReady';
    case 'CONNECT_STALL':
      return 'callErrorConnectStall';
    case 'NO_ROOM':
      return 'callErrorNoRoom';
    case 'NO_CLIENT':
      return 'callErrorNoClient';
    default:
      return 'callErrorGeneric';
  }
}

function screenshareErrorKey(code: SpaceGroupCallErrorCode): string {
  return code === 'PERMISSION_DENIED'
    ? 'callErrorPermission'
    : 'callErrorScreenshare';
}

/**
 * In-call strip: space-wide label, connection state, mute, camera, leave.
 */
export function HumanChatPanelCallBanner({
  callState,
  callKind,
  errorCode,
  isScreensharing,
  remoteScreenshareActive = false,
  screenshareErrorCode,
  screenshareTabAudioMissing = false,
  onDismissScreenshareTabAudioHint,
  onRetryScreenshareWithTabAudio,
  cameraAccessBlocked = false,
  onDismissCameraAccessBlocked,
  cameraDeviceNotice = null,
  onDismissCameraDeviceNotice,
  microphoneDeviceNotice = null,
  onDismissMicrophoneDeviceNotice,
  sessionRefreshFailedDuringCall = false,
  onReconnectMatrixSession,
  isMicrophoneMuted,
  isLocalVideoMuted,
  participantCount,
  othersInRoomCallCount,
  remoteMediaStall = false,
  remoteMediaWarming = false,
  turnServerUnavailable = false,
  onDismissTurnServerUnavailable,
  onDismissRemoteMediaStall,
  onRetryRemoteMedia,
  showScaleWarning = false,
  onLeave,
  onToggleMic,
  onToggleCamera,
  onStartScreenshare,
  onStopScreenshare,
  voiceProcessingPreset,
  onVoiceProcessingPresetChange,
  backgroundEffect = null,
  cameraDevice = null,
  microphoneDevice = null,
  speakerDevice = null,
  unsupportedVoiceProcessingConstraints = null,
  captureMode,
  capturePreference,
  capturePreferenceSelected,
  onCapturePreferenceChange,
  onStartCapture,
  onPauseCapture,
  onResumeCapture,
  onStopCapture,
  recordingStatus,
  recordingError,
  recordingWarning = null,
  canRetryRecordingUpload = false,
  onRetryRecordingUpload,
  captureAvailable = true,
  captureConsent,
  roomId = null,
  onDismissScreenshareError,
  tabBackgroundWhileInCall,
  onRetryCall,
  onDismissCallError,
  onRefresh,
  controlsMode = 'full',
  alertsOnly = false,
  participantRowOnly = false,
  alertDensity = 'default',
  canSendCallReactions = false,
  localHandRaised = false,
  localAway = false,
  localMood = null,
  localEmojiCapped = false,
  onSendReaction,
  onSendMood,
  onToggleRaiseHand,
  onToggleAway,
  includeReactionsWhenLeaveOnly = false,
}: HumanChatPanelCallBannerProps) {
  const t = useTranslations('HumanChatPanel');
  // Before the early returns below: hooks must run on every render.
  const cameraNoticeText = useCallCameraNoticeText();
  const microphoneNoticeText = useCallMicrophoneNoticeText();
  /** #2799: the member's own connection, debounced (nothing while it is good). */
  const localConnectionLevel = useLocalCallConnectionLevel();
  const isPipAlertDensity = alertDensity === 'pip';
  const alertRowClassName = isPipAlertDensity
    ? callAccentAlertCompactRowClassName
    : callAccentAlertRowClassName;
  const alertTextClassName = cn(
    isPipAlertDensity ? 'text-[10px] leading-tight' : 'text-xs leading-snug',
    callAccentAlertText,
  );
  const showRetryOnError =
    errorCode != null &&
    (errorCode === 'CONNECT_STALL' ||
      errorCode === 'WEBRTC_FAILED' ||
      errorCode === 'UNKNOWN');

  if (callState === 'error' && errorCode) {
    return (
      <div
        role="alert"
        className={callAccentAlertCompactRowClassName()}
        aria-live="assertive"
      >
        <p
          className={cn(
            'min-w-0 flex-1 text-xs leading-snug sm:text-sm',
            callAccentAlertText,
          )}
        >
          {t(errorKey(errorCode))}
          {errorCode === 'PERMISSION_DENIED' ? (
            <>
              {' '}
              <span className={callAccentAlertSecondaryText}>
                {t('callErrorPermissionGuidance')}
              </span>
            </>
          ) : null}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          {showRetryOnError ? (
            <button
              type="button"
              onClick={onRetryCall}
              className={callAccentAlertActionButtonClassName}
            >
              {t('callErrorRetry')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDismissCallError}
            className={callAccentAlertIconButtonClassName}
            title={t('callErrorDismiss')}
            aria-label={t('callErrorDismiss')}
          >
            <X className="h-4 w-4" strokeWidth={2.25} aria-hidden />
          </button>
        </div>
      </div>
    );
  }

  if (
    callState !== 'connecting' &&
    callState !== 'connected' &&
    callState !== 'awaiting_media' &&
    callState !== 'initializing' &&
    callState !== 'disconnecting'
  ) {
    return null;
  }

  const { isConnectingPhase, isDisconnecting } =
    getCallControlsPhase(callState);

  const showTabBackgroundHint =
    callState === 'connected' && tabBackgroundWhileInCall && !alertsOnly;
  const showRemoteMediaWarmingAlert =
    remoteMediaWarming && !remoteMediaStall && callState === 'connected';
  const showRemoteMediaStallAlert =
    remoteMediaStall && callState === 'connected';
  const showTurnServerUnavailableAlert =
    turnServerUnavailable && callState === 'connected';
  const showSessionRefreshAlert =
    sessionRefreshFailedDuringCall && callState === 'connected';
  const showScreenshareErrorAlert =
    screenshareErrorCode != null && callState === 'connected';
  const showScreenshareTabAudioAlert =
    !isPipAlertDensity &&
    screenshareTabAudioMissing &&
    isScreensharing &&
    callState === 'connected';
  const showCameraAccessBlockedAlert =
    cameraAccessBlocked && callState === 'connected';
  const showCameraDeviceNoticeAlert =
    cameraDeviceNotice != null && callState === 'connected';
  const showMicrophoneDeviceNoticeAlert =
    microphoneDeviceNotice != null && callState === 'connected';
  const showCaptureConsentAlert =
    callState === 'connected' && captureConsent != null;
  const showConnectionQualityAlert =
    localConnectionLevel !== 'ok' && callState === 'connected';

  if (alertsOnly) {
    const hasDockAlerts =
      showScaleWarning ||
      showRemoteMediaWarmingAlert ||
      showRemoteMediaStallAlert ||
      showTurnServerUnavailableAlert ||
      showSessionRefreshAlert ||
      showScreenshareErrorAlert ||
      showScreenshareTabAudioAlert ||
      showCameraAccessBlockedAlert ||
      showCameraDeviceNoticeAlert ||
      showMicrophoneDeviceNoticeAlert ||
      showConnectionQualityAlert ||
      showCaptureConsentAlert;
    if (!hasDockAlerts) {
      return null;
    }
  }

  return (
    <div className="border-b border-border bg-muted/30">
      <div
        role="status"
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        {isConnectingPhase
          ? t('callConnecting')
          : callState === 'connected'
          ? t('callActiveInSpace')
          : null}
      </div>
      {showTabBackgroundHint ? (
        <p className="border-b border-border/60 bg-muted/50 px-4 py-1.5 text-xs text-muted-foreground">
          {t('callTabBackgroundHint')}
        </p>
      ) : null}
      {showScaleWarning ? (
        <div role="status" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t('callScaleWarningMessage')}
          </p>
        </div>
      ) : null}
      {showRemoteMediaWarmingAlert ? (
        <div role="status" className={alertRowClassName()} aria-busy="true">
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t('callRemoteMediaWarmingHint')}
          </p>
          {onDismissRemoteMediaStall ? (
            <button
              type="button"
              onClick={onDismissRemoteMediaStall}
              className={callAccentAlertDismissClassName}
            >
              {t('callLeftBannerDismiss')}
            </button>
          ) : null}
        </div>
      ) : null}
      {showTurnServerUnavailableAlert ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t('callTurnServerUnavailableHint')}
          </p>
          {onDismissTurnServerUnavailable ? (
            <button
              type="button"
              onClick={onDismissTurnServerUnavailable}
              className={callAccentAlertDismissClassName}
            >
              {t('callLeftBannerDismiss')}
            </button>
          ) : null}
        </div>
      ) : null}
      {showRemoteMediaStallAlert ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t('callRemoteMediaStallHint')}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {onRetryRemoteMedia ? (
              <button
                type="button"
                onClick={onRetryRemoteMedia}
                className={callAccentAlertActionButtonClassName}
              >
                {t('callRemoteMediaStallRetry')}
              </button>
            ) : null}
            {onDismissRemoteMediaStall ? (
              <button
                type="button"
                onClick={onDismissRemoteMediaStall}
                className={callAccentAlertDismissClassName}
              >
                {t('callLeftBannerDismiss')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {showSessionRefreshAlert ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t('callSessionRefreshFailedDescription')}
          </p>
          {onReconnectMatrixSession ? (
            <button
              type="button"
              onClick={() => {
                void onReconnectMatrixSession();
              }}
              className={callAccentAlertDismissClassName}
            >
              {t('callSessionRefreshFailedReconnect')}
            </button>
          ) : null}
        </div>
      ) : null}
      {showScreenshareErrorAlert ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t(screenshareErrorKey(screenshareErrorCode))}
          </p>
          <button
            type="button"
            onClick={onDismissScreenshareError}
            className={callAccentAlertDismissClassName}
          >
            {t('callScreenshareDismiss')}
          </button>
        </div>
      ) : null}
      {showScreenshareTabAudioAlert ? (
        <div role="status" className={alertRowClassName()}>
          <p
            className={cn(
              'min-w-0 flex-1 text-xs leading-snug',
              callAccentAlertText,
            )}
          >
            {t('callShareTabAudioNotShared')}{' '}
            <span className={callAccentAlertSecondaryText}>
              {t('callShareTabAudioPickerHint')}
            </span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {onRetryScreenshareWithTabAudio ? (
              <button
                type="button"
                onClick={() => {
                  void onRetryScreenshareWithTabAudio();
                }}
                className={callAccentAlertActionButtonClassName}
              >
                {t('callShareTabAudioRetry')}
              </button>
            ) : null}
            {!isScreensharing && onDismissScreenshareTabAudioHint ? (
              <button
                type="button"
                onClick={onDismissScreenshareTabAudioHint}
                className={callAccentAlertDismissClassName}
              >
                {t('callScreenshareDismiss')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {showCameraAccessBlockedAlert ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {t('callErrorPermission')}{' '}
            <span className={callAccentAlertSecondaryText}>
              {t('callErrorPermissionGuidance')}
            </span>
          </p>
          {onDismissCameraAccessBlocked ? (
            <button
              type="button"
              onClick={onDismissCameraAccessBlocked}
              className={callAccentAlertDismissClassName}
            >
              {t('callScreenshareDismiss')}
            </button>
          ) : null}
        </div>
      ) : null}
      {showCameraDeviceNoticeAlert && cameraDeviceNotice ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {cameraNoticeText(cameraDeviceNotice)}
          </p>
          {onDismissCameraDeviceNotice ? (
            <button
              type="button"
              onClick={onDismissCameraDeviceNotice}
              className={callAccentAlertDismissClassName}
            >
              {t('callScreenshareDismiss')}
            </button>
          ) : null}
        </div>
      ) : null}
      {showMicrophoneDeviceNoticeAlert && microphoneDeviceNotice ? (
        <div role="alert" className={alertRowClassName()}>
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {microphoneNoticeText(microphoneDeviceNotice)}
          </p>
          {onDismissMicrophoneDeviceNotice ? (
            <button
              type="button"
              onClick={onDismissMicrophoneDeviceNotice}
              className={callAccentAlertDismissClassName}
            >
              {t('callScreenshareDismiss')}
            </button>
          ) : null}
        </div>
      ) : null}
      {showConnectionQualityAlert ? (
        <div
          role="status"
          className={alertRowClassName()}
          data-call-connection-quality={localConnectionLevel}
        >
          <p className={cn('min-w-0 flex-1', alertTextClassName)}>
            {localConnectionLevel === 'lost'
              ? t('callConnectionNoticeLost')
              : t('callConnectionNoticePoor')}
          </p>
        </div>
      ) : null}
      {showCaptureConsentAlert ? (
        <HumanChatPanelCaptureConsentBanner
          consent={captureConsent}
          roomId={roomId}
          variant="inCall"
        />
      ) : null}
      {alertsOnly ? null : controlsMode === 'leave_only' ? (
        /** #2456: shared with `HumanChatPanelCallJoinStrip`'s `isRefresh` mode — same conceptual
         * "In this call" state, same component, whether this tab holds the session or not. */
        <HumanChatPanelInCallStatusRow
          participantCount={participantCount}
          othersInRoomCallCount={othersInRoomCallCount}
          disabled={isDisconnecting}
          busy={isConnectingPhase || isDisconnecting}
          onLeave={onLeave}
          onRefresh={onRefresh ?? (() => undefined)}
        />
      ) : (
        <div className="flex min-h-[44px] flex-wrap items-center gap-2 px-4 py-2">
          <div className="min-w-0 flex-1 basis-0 pr-1 sm:pr-2">
            {callState === 'connected' ? (
              othersInRoomCallCount === 0 ? (
                <p className="text-xs font-medium leading-tight text-foreground">
                  <span className="block max-w-full">
                    {t('callBannerInCallSoloLine1', {
                      count: participantCount,
                    })}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground sm:text-xs">
                    {t('callBannerInCallSoloLine2')}
                  </span>
                </p>
              ) : (
                <p
                  className="text-xs font-medium leading-tight text-foreground"
                  title={t('callBannerInCallWithOthers', {
                    count: participantCount,
                    otherCount: othersInRoomCallCount,
                  })}
                >
                  {t('callBannerInCallWithOthers', {
                    count: participantCount,
                    otherCount: othersInRoomCallCount,
                  })}
                </p>
              )
            ) : (
              <p className="text-xs font-medium leading-tight text-foreground">
                {t('callActiveInSpace')}
              </p>
            )}
            {isDisconnecting && (
              <p className="text-xs text-muted-foreground">
                {t('callDisconnecting')}
              </p>
            )}
            {isConnectingPhase && (
              <p className="text-xs text-muted-foreground">
                {t('callConnecting')}
              </p>
            )}
          </div>
          {isConnectingPhase && (
            <Loader2
              className="h-4 w-4 shrink-0 motion-reduce:animate-none animate-spin text-muted-foreground"
              aria-hidden
            />
          )}
          {!participantRowOnly ? (
            <div className="shrink-0">
              <HumanChatPanelInCallControls
                callState={callState}
                isMicrophoneMuted={isMicrophoneMuted}
                isLocalVideoMuted={isLocalVideoMuted}
                isScreensharing={isScreensharing}
                remoteScreenshareActive={remoteScreenshareActive}
                onToggleMic={onToggleMic}
                onToggleCamera={onToggleCamera}
                onStartScreenshare={onStartScreenshare}
                onStopScreenshare={onStopScreenshare}
                voiceProcessingPreset={voiceProcessingPreset}
                onVoiceProcessingPresetChange={onVoiceProcessingPresetChange}
                backgroundEffect={backgroundEffect}
                cameraDevice={cameraDevice}
                microphoneDevice={microphoneDevice}
                speakerDevice={speakerDevice}
                unsupportedVoiceProcessingConstraints={
                  unsupportedVoiceProcessingConstraints
                }
                captureMode={captureMode}
                capturePreference={capturePreference}
                capturePreferenceSelected={capturePreferenceSelected}
                onCapturePreferenceChange={onCapturePreferenceChange}
                onStartCapture={onStartCapture}
                onPauseCapture={onPauseCapture}
                onResumeCapture={onResumeCapture}
                onStopCapture={onStopCapture}
                recordingStatus={recordingStatus}
                recordingError={recordingError}
                recordingWarning={recordingWarning}
                canRetryRecordingUpload={canRetryRecordingUpload}
                onRetryRecordingUpload={onRetryRecordingUpload}
                captureAvailable={captureAvailable}
                onLeave={onLeave}
                onRefresh={onRefresh}
                variant="inBanner"
                controlsMode={controlsMode}
                canSendCallReactions={canSendCallReactions}
                localHandRaised={localHandRaised}
                localAway={localAway}
                localMood={localMood}
                localEmojiCapped={localEmojiCapped}
                onSendReaction={onSendReaction}
                onSendMood={onSendMood}
                onToggleRaiseHand={onToggleRaiseHand}
                onToggleAway={onToggleAway}
                includeReactionsWhenLeaveOnly={includeReactionsWhenLeaveOnly}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
