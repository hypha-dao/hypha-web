import { describe, expect, it } from 'vitest';

import {
  isCallBrowserFullscreenSupported,
  shouldKeepCallBrowserFullscreen,
  shouldRearmCallFullscreenOnInput,
} from '../call-browser-fullscreen';

describe('isCallBrowserFullscreenSupported', () => {
  const docWith = (fullscreenEnabled: boolean, requestFullscreen?: unknown) =>
    ({
      fullscreenEnabled,
      documentElement: { requestFullscreen },
    } as unknown as Document);

  it('needs fullscreenEnabled and requestFullscreen on the root', () => {
    expect(
      isCallBrowserFullscreenSupported(docWith(true, () => undefined)),
    ).toBe(true);
    expect(
      isCallBrowserFullscreenSupported(docWith(false, () => undefined)),
    ).toBe(false);
    expect(isCallBrowserFullscreenSupported(docWith(true, undefined))).toBe(
      false,
    );
    expect(isCallBrowserFullscreenSupported(undefined)).toBe(false);
  });
});

describe('shouldKeepCallBrowserFullscreen', () => {
  it('keeps fullscreen only while the call is maximized in this page', () => {
    expect(
      shouldKeepCallBrowserFullscreen({
        dockMaximized: true,
        inDocumentPip: false,
        callVisible: true,
      }),
    ).toBe(true);
    expect(
      shouldKeepCallBrowserFullscreen({
        dockMaximized: false,
        inDocumentPip: false,
        callVisible: true,
      }),
    ).toBe(false);
    expect(
      shouldKeepCallBrowserFullscreen({
        dockMaximized: true,
        inDocumentPip: true,
        callVisible: true,
      }),
    ).toBe(false);
    expect(
      shouldKeepCallBrowserFullscreen({
        dockMaximized: true,
        inDocumentPip: false,
        callVisible: false,
      }),
    ).toBe(false);
  });
});

describe('shouldRearmCallFullscreenOnInput', () => {
  it('re-enters on a click outside the view controls', () => {
    expect(
      shouldRearmCallFullscreenOnInput({ kind: 'click', skipTarget: false }),
    ).toBe(true);
    expect(
      shouldRearmCallFullscreenOnInput({ kind: 'click', skipTarget: true }),
    ).toBe(false);
  });

  it('re-enters on a key press, but not Escape, Tab or modifiers', () => {
    expect(
      shouldRearmCallFullscreenOnInput({
        kind: 'keydown',
        key: 'm',
        skipTarget: false,
      }),
    ).toBe(true);
    expect(
      shouldRearmCallFullscreenOnInput({
        kind: 'keydown',
        key: ' ',
        skipTarget: false,
      }),
    ).toBe(true);
    for (const key of [
      'Escape',
      'Tab',
      'Shift',
      'Control',
      'Alt',
      'Meta',
      '',
    ]) {
      expect(
        shouldRearmCallFullscreenOnInput({
          kind: 'keydown',
          key,
          skipTarget: false,
        }),
      ).toBe(false);
    }
  });
});
