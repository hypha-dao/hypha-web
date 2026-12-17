import type {
  CallCameraDeviceNotice,
  CallMicrophoneDeviceNotice,
  SpaceGroupCallCaptureMode,
  SpaceGroupCallErrorCode,
} from '@hypha-platform/core/client';
import type { CallNotice } from './call-notice-queue';

/**
 * #2862: every notice of the call window, as `CallNotice`s for `useCallNoticeQueue`. Pure: the
 * wording comes in through `text`, so the mapping is testable without i18n.
 *
 * Severity (D12, D13, D19): a device that was swapped for another is information (fades); a device
 * that could not be opened, or left the camera off / the microphone muted, is a warning (stays).
 * A call error, the session expiry and a recording that could not be saved are errors with their
 * action in the card: they hold the controls and take the focus. A share error and a blocked
 * camera have no action in the card, so they do not. Tab audio is a warning with its action.
 */

/** One short bold line and at most one softer line (D17): no explaining. */
export interface CallSurfaceNoticeWording {
  title: string;
  detail?: string;
}

export interface CallSurfaceCaptureInput {
  mode: Exclude<SpaceGroupCallCaptureMode, 'none'>;
  /** The member who started it, already a readable name (never an id). */
  actorLabel: string;
  isLocalInitiator: boolean;
}

export type CallSurfaceRecordingWarningCode =
  | 'duration_warn'
  | 'duration_critical'
  | 'size_warn'
  | 'size_critical';

export interface CallSurfaceNoticeInput {
  /** The call window can show notices at all (the dock is up for this room). */
  visible: boolean;
  connected: boolean;
  errorCode: SpaceGroupCallErrorCode | null;
  onRetryCall: () => void;
  sessionExpired: boolean;
  /** The Reconnect action is running / did not work. */
  sessionReconnect: 'idle' | 'busy' | 'failed';
  onReconnectSession: () => void;
  cameraAccessBlocked: boolean;
  cameraDeviceNotice: CallCameraDeviceNotice | null;
  microphoneDeviceNotice: CallMicrophoneDeviceNotice | null;
  screenshareErrorCode: SpaceGroupCallErrorCode | null;
  isScreensharing: boolean;
  screenshareTabAudioMissing: boolean;
  onRetryScreenshareWithTabAudio: () => void;
  capture: CallSurfaceCaptureInput | null;
  recordingStatus:
    | 'idle'
    | 'recording'
    | 'paused'
    | 'uploading'
    | 'error'
    | string;
  recordingWarningCode: CallSurfaceRecordingWarningCode | null;
  canRetryRecordingUpload: boolean;
  onRetryRecordingUpload: () => void;
  /** A recording or transcript was just stored, with the space's name resolved. */
  captureSaved: CallSurfaceCaptureSavedInput | null;
}

export interface CallSurfaceCaptureSavedInput {
  kind: 'recording' | 'transcript';
  /** The call's own space; null when its name could not be loaded. */
  spaceName: string | null;
}

export interface CallSurfaceNoticeText {
  camera: (notice: CallCameraDeviceNotice) => CallSurfaceNoticeWording;
  microphone: (notice: CallMicrophoneDeviceNotice) => CallSurfaceNoticeWording;
  screenshareError: CallSurfaceNoticeWording;
  screenshareBlocked: CallSurfaceNoticeWording;
  cameraBlocked: CallSurfaceNoticeWording;
  tabAudioTitle: string;
  /** How to fix it in the browser's picker (the button opens it directly). */
  tabAudioDetail: string;
  tabAudioRetry: string;
  callError: (code: SpaceGroupCallErrorCode) => CallSurfaceNoticeWording;
  retry: string;
  sessionExpired: CallSurfaceNoticeWording;
  sessionReconnectFailed: string;
  reconnect: string;
  recording: (capture: CallSurfaceCaptureInput) => CallSurfaceNoticeWording;
  recordingLimit: (
    code: CallSurfaceRecordingWarningCode,
  ) => CallSurfaceNoticeWording;
  recordingSaving: string;
  recordingSaveFailed: string;
  retryUpload: string;
  captureSaved: (saved: CallSurfaceCaptureSavedInput) => string;
}

export const CALL_NOTICE_ID_CAMERA = 'camera';
export const CALL_NOTICE_ID_MICROPHONE = 'microphone';
export const CALL_NOTICE_ID_SHARE_ERROR = 'share-error';
export const CALL_NOTICE_ID_TAB_AUDIO = 'tab-audio';
export const CALL_NOTICE_ID_CAMERA_BLOCKED = 'camera-blocked';
export const CALL_NOTICE_ID_CALL_ERROR = 'call-error';
export const CALL_NOTICE_ID_SESSION = 'session';
export const CALL_NOTICE_ID_RECORDING = 'recording';
export const CALL_NOTICE_ID_RECORDING_LIMIT = 'recording-limit';
export const CALL_NOTICE_ID_RECORDING_UPLOAD = 'recording-upload';
export const CALL_NOTICE_ID_RECORDING_SAVED = 'recording-saved';
export const CALL_NOTICE_ID_CONNECTION = 'connection';

/** Errors that a second try can fix: the card offers "Try again". */
function callErrorCanRetry(code: SpaceGroupCallErrorCode): boolean {
  // A missing room is not fixed by trying again; everything else can be (after allowing access,
  // plugging in a device, or once chat is ready), and the wording points to the button.
  return code !== 'NO_ROOM';
}

export function buildCallSurfaceNotices(
  input: CallSurfaceNoticeInput,
  text: CallSurfaceNoticeText,
): CallNotice[] {
  if (!input.visible) return [];
  const notices: CallNotice[] = [];

  // The call itself failed (it never reached `connected`).
  if (input.errorCode != null) {
    notices.push({
      id: CALL_NOTICE_ID_CALL_ERROR,
      severity: 'error',
      ...text.callError(input.errorCode),
      action: callErrorCanRetry(input.errorCode)
        ? { label: text.retry, onAction: input.onRetryCall }
        : undefined,
    });
  }

  if (!input.connected) return notices;

  if (input.sessionExpired) {
    const failed = input.sessionReconnect === 'failed';
    notices.push({
      id: CALL_NOTICE_ID_SESSION,
      severity: 'error',
      title: text.sessionExpired.title,
      detail: failed ? text.sessionReconnectFailed : text.sessionExpired.detail,
      action: {
        label: text.reconnect,
        onAction: input.onReconnectSession,
        busy: input.sessionReconnect === 'busy',
      },
    });
  }

  if (input.cameraAccessBlocked) {
    notices.push({
      id: CALL_NOTICE_ID_CAMERA_BLOCKED,
      severity: 'error',
      ...text.cameraBlocked,
    });
  }

  const camera = input.cameraDeviceNotice;
  if (camera) {
    notices.push({
      id: CALL_NOTICE_ID_CAMERA,
      severity: camera.kind === 'disconnected_switched' ? 'info' : 'warning',
      ...text.camera(camera),
    });
  }
  const microphone = input.microphoneDeviceNotice;
  if (microphone) {
    notices.push({
      id: CALL_NOTICE_ID_MICROPHONE,
      severity:
        microphone.kind === 'disconnected_switched' ? 'info' : 'warning',
      ...text.microphone(microphone),
    });
  }
  if (input.screenshareErrorCode != null) {
    notices.push({
      id: CALL_NOTICE_ID_SHARE_ERROR,
      severity: 'error',
      ...(input.screenshareErrorCode === 'PERMISSION_DENIED'
        ? text.screenshareBlocked
        : text.screenshareError),
    });
  }
  if (input.isScreensharing && input.screenshareTabAudioMissing) {
    notices.push({
      id: CALL_NOTICE_ID_TAB_AUDIO,
      severity: 'warning',
      title: text.tabAudioTitle,
      detail: text.tabAudioDetail,
      action: {
        label: text.tabAudioRetry,
        onAction: input.onRetryScreenshareWithTabAudio,
      },
    });
  }

  // Recording: the card shows once, the chip (placed by the caller) stays (D6).
  if (input.capture) {
    notices.push({
      id: CALL_NOTICE_ID_RECORDING,
      severity: 'recording',
      ...text.recording(input.capture),
    });
  }
  if (input.recordingWarningCode) {
    notices.push({
      id: CALL_NOTICE_ID_RECORDING_LIMIT,
      severity: input.recordingWarningCode.endsWith('_critical')
        ? 'error'
        : 'warning',
      ...text.recordingLimit(input.recordingWarningCode),
    });
  }
  if (input.recordingStatus === 'uploading') {
    notices.push({
      id: CALL_NOTICE_ID_RECORDING_UPLOAD,
      severity: 'info',
      title: text.recordingSaving,
      busy: true,
    });
  } else if (input.recordingStatus === 'error') {
    notices.push({
      id: CALL_NOTICE_ID_RECORDING_UPLOAD,
      severity: 'error',
      title: text.recordingSaveFailed,
      action: input.canRetryRecordingUpload
        ? { label: text.retryUpload, onAction: input.onRetryRecordingUpload }
        : undefined,
    });
  }
  if (input.captureSaved) {
    notices.push({
      id: CALL_NOTICE_ID_RECORDING_SAVED,
      severity: 'success',
      title: text.captureSaved(input.captureSaved),
      keepWhileWaiting: true,
    });
  }
  return notices;
}

export interface CallSurfaceNoticeSources {
  dismissCamera: () => void;
  dismissMicrophone: () => void;
  dismissShareError: () => void;
  dismissTabAudio: () => void;
  dismissCameraBlocked: () => void;
  dismissCallError: () => void;
  dismissCaptureSaved: () => void;
}

/**
 * Closing a card (or a fade) also clears the state behind it, so it does not linger and so the
 * source can raise the same notice again later. The notices whose truth lives elsewhere (the
 * session, the recording, the connection) are not cleared by the card. Returns false for those.
 */
export function dismissCallSurfaceNoticeSource(
  id: string,
  sources: CallSurfaceNoticeSources,
): boolean {
  switch (id) {
    case CALL_NOTICE_ID_CAMERA:
      sources.dismissCamera();
      return true;
    case CALL_NOTICE_ID_MICROPHONE:
      sources.dismissMicrophone();
      return true;
    case CALL_NOTICE_ID_SHARE_ERROR:
      sources.dismissShareError();
      return true;
    case CALL_NOTICE_ID_TAB_AUDIO:
      sources.dismissTabAudio();
      return true;
    case CALL_NOTICE_ID_CAMERA_BLOCKED:
      sources.dismissCameraBlocked();
      return true;
    case CALL_NOTICE_ID_CALL_ERROR:
      sources.dismissCallError();
      return true;
    case CALL_NOTICE_ID_RECORDING_SAVED:
      sources.dismissCaptureSaved();
      return true;
    default:
      return false;
  }
}
