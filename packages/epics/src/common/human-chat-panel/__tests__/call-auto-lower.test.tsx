// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { shouldAutoLowerHand, useCallAutoLower } from '../call-auto-lower';

const ME = '@me:x';
const OTHER = '@other:x';

const base = {
  callState: 'connected' as const,
  handRaised: true,
  away: false,
  othersPresent: false,
};

describe('shouldAutoLowerHand', () => {
  it.each([
    ['alone', {}, true],
    ['another present hand', { othersPresent: true }, false],
    ['Away ourselves', { away: true }, false],
    ['no hand up', { handRaised: false }, false],
    ['reconnecting', { callState: 'connecting' as const }, false],
  ])('%s', (_, patch, expected) => {
    expect(shouldAutoLowerHand({ ...base, ...patch })).toBe(expected);
  });
});

describe('useCallAutoLower', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function mount(speaker: string | null, state: Partial<typeof base> = {}) {
    const lower = vi.fn();
    const room = { speaking: true, lineKnown: true };
    const hook = renderHook(
      (props: { speaker: string | null; handRaised: boolean }) =>
        useCallAutoLower({
          ...base,
          ...state,
          handRaised: props.handRaised,
          activeSpeakerKey: props.speaker,
          currentUserId: ME,
          isSpeakingNow: () => room.speaking,
          lineKnown: room.lineKnown,
          lower,
        }),
      { initialProps: { speaker, handRaised: state.handRaised ?? true } },
    );
    const speak = (next: string | null, handRaised = true) =>
      hook.rerender({ speaker: next, handRaised });
    return { lower, speak, room };
  }

  it('lowers on becoming the main speaker', () => {
    const { lower, speak } = mount(OTHER);
    speak(ME);
    expect(lower).toHaveBeenCalledTimes(1);
  });

  it('keeps a hand raised while already the main speaker', () => {
    const { lower, speak } = mount(ME, { handRaised: false });
    speak(ME, true);
    vi.advanceTimersByTime(2_000);
    expect(lower).not.toHaveBeenCalled();
  });

  it('waits, with no speaker before, for us to still be it', () => {
    const { lower, speak } = mount(null);
    speak(ME);
    vi.advanceTimersByTime(300);
    speak(OTHER);
    vi.advanceTimersByTime(2_000);
    expect(lower).not.toHaveBeenCalled();
  });

  it('does not lower when we are the first speaker for only 300 ms', () => {
    const { lower, speak } = mount(null);
    speak(ME);
    vi.advanceTimersByTime(300);
    speak(null);
    vi.advanceTimersByTime(2_000);
    expect(lower).not.toHaveBeenCalled();
  });

  it('does not lower on a cough, which keeps the main speaker, until they really talk', () => {
    const { lower, speak, room } = mount(null);
    speak(ME);
    vi.advanceTimersByTime(300);
    room.speaking = false;
    vi.advanceTimersByTime(10_000);
    expect(lower).not.toHaveBeenCalled();
    room.speaking = true;
    vi.advanceTimersByTime(1_200);
    expect(lower).toHaveBeenCalledTimes(1);
  });

  it('keeps a hand raised, or raised again, after becoming the first speaker', () => {
    const late = mount(null, { handRaised: false });
    late.speak(ME, false);
    late.speak(ME, true);
    const again = mount(null);
    again.speak(ME);
    again.speak(ME, false);
    again.speak(ME, true);
    vi.advanceTimersByTime(5_000);
    expect(late.lower).not.toHaveBeenCalled();
    expect(again.lower).not.toHaveBeenCalled();
  });

  it('waits until everyone’s hands are known', () => {
    const { lower, speak, room } = mount(OTHER);
    room.lineKnown = false;
    speak(ME);
    vi.advanceTimersByTime(5_000);
    expect(lower).not.toHaveBeenCalled();
    room.lineKnown = true;
    speak(ME);
    vi.advanceTimersByTime(300);
    expect(lower).toHaveBeenCalledTimes(1);
  });

  it('lowers after a second as the first speaker', () => {
    const { lower, speak } = mount(null);
    speak(ME);
    expect(lower).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(lower).toHaveBeenCalledTimes(1);
  });
});
