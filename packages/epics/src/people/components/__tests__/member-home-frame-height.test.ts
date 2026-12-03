import { describe, expect, it } from 'vitest';

import {
  INITIAL_HOME_FRAME_STATE,
  memberHomeMobileFrameHeight,
  type HomeFrameMeasure,
  type HomeFrameState,
} from '../member-home-frame-height';

function measure(overrides: Partial<HomeFrameMeasure> = {}): HomeFrameMeasure {
  return {
    visualHeight: 700,
    visualOffsetTop: 0,
    layoutInnerHeight: 700,
    frameTop: 70,
    tabOffset: 102,
    composerFocused: false,
    ...overrides,
  };
}

function step(
  input: HomeFrameMeasure,
  state: HomeFrameState = INITIAL_HOME_FRAME_STATE,
) {
  return memberHomeMobileFrameHeight(input, state);
}

describe('memberHomeMobileFrameHeight', () => {
  it('ends the frame at the tab bar while the keyboard is closed', () => {
    const { height } = step(measure());
    expect(height).toBe(700 - 70 - 102);
  });

  it('grows when the Safari toolbar collapses', () => {
    const closed = step(measure({ visualHeight: 700, layoutInnerHeight: 780 }));
    const open = step(
      measure({ visualHeight: 780, layoutInnerHeight: 780 }),
      closed.state,
    );
    expect(open.height).toBe(780 - 70 - 102);
  });

  it('sits the composer on the keyboard without reserving the tab bar', () => {
    const resting = step(measure());
    const typing = step(
      measure({
        visualHeight: 400,
        visualOffsetTop: 0,
        layoutInnerHeight: 700,
        composerFocused: true,
      }),
      resting.state,
    );
    expect(typing.height).toBe(400 - 70);
  });

  it('keeps the resting height when iOS leaves the visual viewport short', () => {
    const resting = step(measure({ visualHeight: 700 }));
    const typing = step(
      measure({
        visualHeight: 400,
        layoutInnerHeight: 700,
        composerFocused: true,
      }),
      resting.state,
    );
    const stuck = step(
      measure({
        visualHeight: 632,
        layoutInnerHeight: 700,
        frameTop: 20,
        composerFocused: false,
      }),
      typing.state,
    );
    expect(stuck.height).toBe(700 - 70 - 102);
    expect(stuck.state.keyboardSession).toBe(true);
  });

  it('follows the visual viewport again once it recovers', () => {
    const resting = step(measure({ visualHeight: 700 }));
    const typing = step(
      measure({
        visualHeight: 400,
        layoutInnerHeight: 700,
        composerFocused: true,
      }),
      resting.state,
    );
    const recovered = step(measure({ visualHeight: 700 }), typing.state);
    expect(recovered.height).toBe(700 - 70 - 102);
    expect(recovered.state.keyboardSession).toBe(false);
  });

  it('adopts the landscape height after typing in portrait', () => {
    const resting = step(
      measure({ visualHeight: 700, layoutInnerHeight: 700 }),
    );
    const typing = step(
      measure({
        visualHeight: 400,
        layoutInnerHeight: 700,
        composerFocused: true,
      }),
      resting.state,
    );
    const landscape = step(
      measure({
        visualHeight: 390,
        layoutInnerHeight: 390,
        frameTop: 50,
        tabOffset: 80,
        composerFocused: false,
      }),
      typing.state,
    );
    expect(landscape.state.keyboardSession).toBe(false);
    expect(landscape.height).toBe(390 - 50 - 80);
  });

  it('applies a keyboard frame shorter than the old 280px floor', () => {
    const resting = step(measure());
    const typing = step(
      measure({
        visualHeight: 320,
        layoutInnerHeight: 700,
        frameTop: 70,
        composerFocused: true,
      }),
      resting.state,
    );
    expect(typing.height).toBe(250);
  });

  it('ignores a collapsed or hidden viewport', () => {
    expect(step(measure({ visualHeight: 0 })).height).toBeNull();
    expect(step(measure({ visualHeight: Number.NaN })).height).toBeNull();
  });
});
