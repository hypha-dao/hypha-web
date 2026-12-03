import type {
  CallCameraDeviceNotice,
  CallMicrophoneDeviceNotice,
  SpaceGroupCallErrorCode,
} from '@hypha-platform/core/client';
import type { CallNotice } from './call-notice-queue';

/**
 * #2862 step 2: the call's simple notices, as `CallNotice`s for `useCallNoticeQueue`.
 * Camera and microphone notices (#2789, #2797), a non-fatal share error, and the tab-audio hint.
 * Pure: the wording comes in through `text`, so the mapping is testable without i18n.
 *
 * Severity (D13): a device that was swapped for another is information (fades); a device that
 * could not be opened, or left the camera off / the microphone muted, is a warning (stays until
 * closed). The share error has no action in the card (the toolbar's Share button is the retry), so
 * it never holds the controls (D19). Tab audio is a warning with its action (D13, D19).
 */
export interface CallSurfaceNoticeInput {
  connected: boolean;
  cameraDeviceNotice: CallCameraDeviceNotice | null;
  microphoneDeviceNotice: CallMicrophoneDeviceNotice | null;
  screenshareErrorCode: SpaceGroupCallErrorCode | null;
  isScreensharing: boolean;
  screenshareTabAudioMissing: boolean;
  onRetryScreenshareWithTabAudio: () => void;
}

/** One short bold line and at most one softer line (D17): no explaining. */
export interface CallSurfaceNoticeWording {
  title: string;
  detail?: string;
}

export interface CallSurfaceNoticeText {
  camera: (notice: CallCameraDeviceNotice) => CallSurfaceNoticeWording;
  microphone: (notice: CallMicrophoneDeviceNotice) => CallSurfaceNoticeWording;
  screenshareError: CallSurfaceNoticeWording;
  screenshareBlocked: CallSurfaceNoticeWording;
  tabAudioTitle: string;
  /** How to fix it in the browser's picker (the button opens it directly). */
  tabAudioDetail: string;
  tabAudioRetry: string;
}

export const CALL_NOTICE_ID_CAMERA = 'camera';
export const CALL_NOTICE_ID_MICROPHONE = 'microphone';
export const CALL_NOTICE_ID_SHARE_ERROR = 'share-error';
export const CALL_NOTICE_ID_TAB_AUDIO = 'tab-audio';

export function buildCallSurfaceNotices(
  input: CallSurfaceNoticeInput,
  text: CallSurfaceNoticeText,
): CallNotice[] {
  if (!input.connected) return [];
  const notices: CallNotice[] = [];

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
  return notices;
}

export interface CallSurfaceNoticeSources {
  dismissCamera: () => void;
  dismissMicrophone: () => void;
  dismissShareError: () => void;
  dismissTabAudio: () => void;
}

/**
 * Closing a card also clears the state behind it, so it does not linger (and so the source can
 * raise the same notice again later). Returns false for an id this module does not own.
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
    default:
      return false;
  }
}
