// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallNotice } from '../call-notice-queue';
import {
  type CallNoticeQueueView,
  useCallNoticeQueue,
} from '../use-call-notice-queue';

let latest: CallNoticeQueueView | null = null;
function Probe({ notices }: { notices: CallNotice[] }) {
  latest = useCallNoticeQueue(notices);
  return null;
}

const warning = (id: string): CallNotice => ({
  id,
  severity: 'warning',
  title: `${id} warning`,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T10:00:00Z'));
});

afterEach(() => {
  cleanup();
  latest = null;
  vi.useRealTimers();
});

describe('useCallNoticeQueue (#2862)', () => {
  it('removes a shown and a waiting notice withdrawn together, with nothing left on screen', () => {
    // Waiting listed first so a naive pass would withdraw the shown one first.
    const view = render(<Probe notices={[warning('mic'), warning('cam')]} />);
    expect(latest?.notice?.id).toBe('mic');
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    act(() => {
      view.rerender(<Probe notices={[]} />);
    });
    expect(latest?.waitingCount).toBe(0);
    expect(latest?.notice).toBeNull();
  });

  it('fades a notice even when the timer fires before its deadline', () => {
    render(
      <Probe notices={[{ id: 'cam', severity: 'info', title: 'Camera' }]} />,
    );
    expect(latest?.notice?.id).toBe('cam');
    // The wall clock steps back by half a second: the timer fires with nothing due.
    act(() => {
      vi.setSystemTime(Date.now() - 500);
    });
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(latest?.notice?.id).toBe('cam');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(latest?.notice).toBeNull();
  });
});

describe('useCallNoticeQueue: withdrawing everything at once (#2872 follow-up)', () => {
  it('leaves nothing on screen when the shown notice, a waiting one and an urgent one all go', () => {
    const recording: CallNotice = {
      id: 'recording',
      severity: 'recording',
      title: 'Ana Example is recording this call',
    };
    const view = render(
      <Probe notices={[warning('mic'), warning('cam'), recording]} />,
    );
    expect(latest?.notice?.id).toBe('mic');
    // Past the minimum stay, but before the hook's own timer ran.
    act(() => {
      vi.setSystemTime(Date.now() + 4_500);
    });
    act(() => {
      view.rerender(<Probe notices={[]} />);
    });
    expect(latest?.notice).toBeNull();
    expect(latest?.waitingCount).toBe(0);
  });
});
