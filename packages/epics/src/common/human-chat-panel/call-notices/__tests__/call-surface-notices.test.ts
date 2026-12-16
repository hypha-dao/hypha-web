import { describe, expect, it, vi } from 'vitest';
import { callNoticeRules } from '../call-notice-queue';
import {
  buildCallSurfaceNotices,
  dismissCallSurfaceNoticeSource,
  type CallSurfaceNoticeInput,
  type CallSurfaceNoticeText,
} from '../call-surface-notices';

const text: CallSurfaceNoticeText = {
  camera: (n) => ({ title: `camera:${n.kind}` }),
  microphone: (n) => ({ title: `mic:${n.kind}` }),
  screenshareError: { title: 'share failed', detail: 'try again' },
  screenshareBlocked: { title: 'share blocked', detail: 'allow it' },
  tabAudioTitle: 'tab audio',
  tabAudioDetail: 'tick the box',
  tabAudioRetry: 'share again',
  cameraBlocked: { title: 'camera blocked' },
  callError: (code) => ({ title: `error:${code}` }),
  retry: 'Try again',
  sessionExpired: { title: 'session expired', detail: 'reconnect' },
  sessionReconnectFailed: 'could not reconnect',
  reconnect: 'Reconnect',
  recording: (c) => ({
    title: c.isLocalInitiator ? 'you record' : `${c.actorLabel} records`,
  }),
  recordingLimit: (code) => ({ title: `limit:${code}` }),
  recordingSaving: 'Saving',
  recordingSaveFailed: 'save failed',
  retryUpload: 'Retry upload',
  captureSaved: (saved) =>
    `${saved.kind} saved:${saved.spaceName ?? 'no name'}`,
};

const base: CallSurfaceNoticeInput = {
  visible: true,
  connected: true,
  errorCode: null,
  onRetryCall: () => undefined,
  sessionExpired: false,
  sessionReconnect: 'idle',
  onReconnectSession: () => undefined,
  cameraAccessBlocked: false,
  capture: null,
  recordingStatus: 'idle',
  recordingWarningCode: null,
  canRetryRecordingUpload: false,
  onRetryRecordingUpload: () => undefined,
  captureSaved: null,
  cameraDeviceNotice: null,
  microphoneDeviceNotice: null,
  screenshareErrorCode: null,
  isScreensharing: false,
  screenshareTabAudioMissing: false,
  onRetryScreenshareWithTabAudio: () => undefined,
};

function first(input: CallSurfaceNoticeInput, t: CallSurfaceNoticeText) {
  const [notice] = buildCallSurfaceNotices(input, t);
  if (!notice) throw new Error('expected a notice');
  return notice;
}

describe('buildCallSurfaceNotices', () => {
  it('shows nothing when idle or when the call is not connected', () => {
    expect(buildCallSurfaceNotices(base, text)).toEqual([]);
    expect(
      buildCallSurfaceNotices(
        {
          ...base,
          connected: false,
          cameraDeviceNotice: { kind: 'disconnected_off' },
        },
        text,
      ),
    ).toEqual([]);
  });

  it('maps a swapped device to information and a lost one to a warning', () => {
    const swapped = first(
      {
        ...base,
        cameraDeviceNotice: { kind: 'disconnected_switched', label: 'Desk' },
      },
      text,
    );
    expect(swapped).toMatchObject({ id: 'camera', severity: 'info' });
    for (const kind of ['switch_failed', 'switch_failed_off'] as const) {
      const n = first(
        { ...base, cameraDeviceNotice: { kind, label: 'x' } },
        text,
      );
      expect(n.severity).toBe('warning');
    }
    const mic = first(
      { ...base, microphoneDeviceNotice: { kind: 'disconnected_muted' } },
      text,
    );
    expect(mic).toMatchObject({
      id: 'microphone',
      severity: 'warning',
      title: 'mic:disconnected_muted',
    });
    const micSwap = first(
      {
        ...base,
        microphoneDeviceNotice: { kind: 'disconnected_switched', label: 'm' },
      },
      text,
    );
    expect(micSwap.severity).toBe('info');
  });

  it('words a denied share as blocked, any other as failed, and never holds the controls', () => {
    const denied = first(
      { ...base, screenshareErrorCode: 'PERMISSION_DENIED' },
      text,
    );
    expect(denied).toMatchObject({
      title: 'share blocked',
      detail: 'allow it',
    });
    const other = first({ ...base, screenshareErrorCode: 'UNKNOWN' }, text);
    expect(other).toMatchObject({ title: 'share failed', detail: 'try again' });
    expect(callNoticeRules(other).holdsControls).toBe(false);
  });

  it('offers the tab-audio retry only while sharing, as a warning that does not hold controls', () => {
    const retry = vi.fn();
    expect(
      buildCallSurfaceNotices(
        { ...base, screenshareTabAudioMissing: true },
        text,
      ),
    ).toEqual([]);
    const tab = first(
      {
        ...base,
        isScreensharing: true,
        screenshareTabAudioMissing: true,
        onRetryScreenshareWithTabAudio: retry,
      },
      text,
    );
    expect(tab).toMatchObject({ id: 'tab-audio', severity: 'warning' });
    tab.action?.onAction();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(callNoticeRules(tab)).toMatchObject({
      holdsControls: false,
      lifetimeMs: null,
    });
  });
});

describe('recording saved (#2857)', () => {
  it('confirms what was stored, as a success that fades', () => {
    const recording = first(
      { ...base, captureSaved: { kind: 'recording', spaceName: 'Rio' } },
      text,
    );
    expect(recording).toMatchObject({
      id: 'recording-saved',
      severity: 'success',
      title: 'recording saved:Rio',
    });
    expect(callNoticeRules(recording).lifetimeMs).toBe(5_000);
    expect(
      first(
        { ...base, captureSaved: { kind: 'transcript', spaceName: null } },
        text,
      ).title,
    ).toBe('transcript saved:no name');
  });

  it('is left to the closing screen once the call is over', () => {
    expect(
      buildCallSurfaceNotices(
        {
          ...base,
          connected: false,
          captureSaved: { kind: 'recording', spaceName: 'Rio' },
        },
        text,
      ),
    ).toEqual([]);
  });
});

describe('dismissCallSurfaceNoticeSource', () => {
  const sources = () => ({
    dismissCamera: vi.fn(),
    dismissMicrophone: vi.fn(),
    dismissShareError: vi.fn(),
    dismissTabAudio: vi.fn(),
    dismissCameraBlocked: vi.fn(),
    dismissCallError: vi.fn(),
    dismissCaptureSaved: vi.fn(),
  });

  it('clears only the source of the notice that was closed', () => {
    const cases = [
      ['camera', 'dismissCamera'],
      ['microphone', 'dismissMicrophone'],
      ['share-error', 'dismissShareError'],
      ['tab-audio', 'dismissTabAudio'],
      ['recording-saved', 'dismissCaptureSaved'],
    ] as const;
    for (const [id, expected] of cases) {
      const s = sources();
      expect(dismissCallSurfaceNoticeSource(id, s)).toBe(true);
      for (const [name, fn] of Object.entries(s)) {
        expect(fn).toHaveBeenCalledTimes(name === expected ? 1 : 0);
      }
    }
  });

  it('ignores an id from another source', () => {
    const s = sources();
    expect(dismissCallSurfaceNoticeSource('connection', s)).toBe(false);
    for (const fn of Object.values(s)) expect(fn).not.toHaveBeenCalled();
  });

  it('every id the builder raises is one it can clear', () => {
    const all = buildCallSurfaceNotices(
      {
        ...base,
        cameraDeviceNotice: { kind: 'disconnected_off' },
        microphoneDeviceNotice: { kind: 'disconnected_muted' },
        screenshareErrorCode: 'UNKNOWN',
        isScreensharing: true,
        screenshareTabAudioMissing: true,
      },
      text,
    );
    expect(all).toHaveLength(4);
    for (const notice of all) {
      expect(dismissCallSurfaceNoticeSource(notice.id, sources())).toBe(true);
    }
  });

  it('maps errors with an action, the session expiry and the recording states', () => {
    const retry = vi.fn();
    const call = first(
      {
        ...base,
        connected: false,
        errorCode: 'CONNECT_STALL',
        onRetryCall: retry,
      },
      text,
    );
    expect(call).toMatchObject({ id: 'call-error', severity: 'error' });
    expect(call.action?.label).toBe('Try again');
    expect(callNoticeRules(call).holdsControls).toBe(true);
    expect(
      first({ ...base, connected: false, errorCode: 'NO_ROOM' }, text).action,
    ).toBeUndefined();

    const session = first(
      { ...base, sessionExpired: true, sessionReconnect: 'busy' },
      text,
    );
    expect(session.action?.busy).toBe(true);
    expect(
      first({ ...base, sessionExpired: true, sessionReconnect: 'failed' }, text)
        .detail,
    ).toBe('could not reconnect');

    const rec = first(
      {
        ...base,
        capture: {
          mode: 'recording_with_transcript',
          actorLabel: 'Ana',
          isLocalInitiator: false,
        },
      },
      text,
    );
    expect(rec).toMatchObject({ severity: 'recording', title: 'Ana records' });

    const warn = first({ ...base, recordingWarningCode: 'size_warn' }, text);
    expect(warn.severity).toBe('warning');
    expect(
      first({ ...base, recordingWarningCode: 'duration_critical' }, text)
        .severity,
    ).toBe('error');
    expect(first({ ...base, recordingStatus: 'uploading' }, text).busy).toBe(
      true,
    );
    const failed = first(
      { ...base, recordingStatus: 'error', canRetryRecordingUpload: true },
      text,
    );
    expect(failed.action?.label).toBe('Retry upload');
  });
});
