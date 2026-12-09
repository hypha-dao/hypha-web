import { describe, expect, it, vi } from 'vitest';

import {
  CALL_PIP_RETURN_CLOSE_WINDOW_MS,
  classifyCallPipClose,
  isCallAutoPipSupported,
  isSharePickerNeedsClickError,
  shouldOpenPipOnCallStart,
} from '../call-auto-pip';

const docPip = { requestWindow: () => Promise.resolve(null) };

describe('isCallAutoPipSupported', () => {
  it('is true when Document PiP exists and the action is accepted', () => {
    const setActionHandler = vi.fn();
    expect(
      isCallAutoPipSupported({
        mediaSession: { setActionHandler },
        documentPictureInPicture: docPip,
      }),
    ).toBe(true);
    // Probe handler set, then cleared again.
    expect(setActionHandler).toHaveBeenLastCalledWith(
      'enterpictureinpicture',
      null,
    );
  });

  it('is false when the browser does not know the action (TypeError)', () => {
    expect(
      isCallAutoPipSupported({
        mediaSession: {
          setActionHandler: () => {
            throw new TypeError('not a valid enum value');
          },
        },
        documentPictureInPicture: docPip,
      }),
    ).toBe(false);
  });

  it('is false without Document PiP or a media session', () => {
    expect(
      isCallAutoPipSupported({
        mediaSession: { setActionHandler: vi.fn() },
        documentPictureInPicture: null,
      }),
    ).toBe(false);
    expect(
      isCallAutoPipSupported({
        mediaSession: null,
        documentPictureInPicture: docPip,
      }),
    ).toBe(false);
  });
});

describe('shouldOpenPipOnCallStart', () => {
  it('starts docked where automatic PiP is available', () => {
    expect(shouldOpenPipOnCallStart({ autoPipSupported: true })).toBe(false);
  });

  it('keeps the call-start PiP elsewhere, or when the switch is off', () => {
    expect(shouldOpenPipOnCallStart({ autoPipSupported: false })).toBe(true);
    expect(
      shouldOpenPipOnCallStart({
        autoPipSupported: true,
        startDockedWhereAutoPip: false,
      }),
    ).toBe(true);
  });
});

describe('classifyCallPipClose', () => {
  it('a close right after the tab became visible is Chrome closing the automatic PiP', () => {
    expect(
      classifyCallPipClose({
        openedAutomatically: true,
        closedAt: 10_050,
        pageVisible: true,
        pageVisibleSince: 10_000,
      }),
    ).toBe('returned-to-tab');
  });

  it('a close while the member is on another tab is a dismissal', () => {
    expect(
      classifyCallPipClose({
        openedAutomatically: true,
        closedAt: 10_050,
        pageVisible: false,
        pageVisibleSince: null,
      }),
    ).toBe('dismissed');
  });

  it('a close long after returning (browser close control) is a dismissal', () => {
    expect(
      classifyCallPipClose({
        openedAutomatically: true,
        closedAt: 10_000 + CALL_PIP_RETURN_CLOSE_WINDOW_MS + 1,
        pageVisible: true,
        pageVisibleSince: 10_000,
      }),
    ).toBe('dismissed');
  });
});

describe('classifyCallPipClose for a PiP the member opened', () => {
  it('is always a dismissal, even right after returning to the tab', () => {
    expect(
      classifyCallPipClose({
        openedAutomatically: false,
        closedAt: 10_050,
        pageVisible: true,
        pageVisibleSince: 10_000,
      }),
    ).toBe('dismissed');
  });
});

describe('isSharePickerNeedsClickError', () => {
  it('recognises a share refused for lack of the click', () => {
    expect(isSharePickerNeedsClickError('InvalidStateError')).toBe(true);
  });

  it('does not treat a cancelled or failed picker as that', () => {
    expect(isSharePickerNeedsClickError('NotAllowedError')).toBe(false);
    expect(isSharePickerNeedsClickError('NotReadableError')).toBe(false);
    expect(isSharePickerNeedsClickError('Error')).toBe(false);
  });
});
