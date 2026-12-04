// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallNotice } from '../call-notice-queue';
import {
  type CallNoticeQueueView,
  useCallNoticeQueue,
} from '../use-call-notice-queue';

let latest: CallNoticeQueueView | null = null;
function Probe({
  notices,
  onExpire,
}: {
  notices: CallNotice[];
  onExpire?: (id: string) => void;
}) {
  latest = useCallNoticeQueue(notices, { onExpire });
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

  it('tells the source when a notice fades by itself, so the same event can show again', () => {
    const onExpire = vi.fn();
    const swapped: CallNotice = {
      id: 'cam',
      severity: 'info',
      title: 'Now using B',
    };
    const view = render(<Probe notices={[swapped]} onExpire={onExpire} />);
    expect(latest?.notice?.id).toBe('cam');
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(latest?.notice).toBeNull();
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(onExpire).toHaveBeenCalledWith('cam');
    // The source clears its state, then the same event happens again: shown again.
    act(() => {
      view.rerender(<Probe notices={[]} onExpire={onExpire} />);
    });
    act(() => {
      view.rerender(<Probe notices={[swapped]} onExpire={onExpire} />);
    });
    expect(latest?.notice?.id).toBe('cam');
  });

  it('does not report a notice the X closed or the source withdrew', () => {
    const onExpire = vi.fn();
    const view = render(
      <Probe notices={[warning('mic'), warning('cam')]} onExpire={onExpire} />,
    );
    act(() => {
      latest?.dismiss('mic');
    });
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    act(() => {
      view.rerender(<Probe notices={[]} onExpire={onExpire} />);
    });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onExpire).not.toHaveBeenCalled();
  });

  it('reports a notice that a source update settled, not only a timer tick', () => {
    const onExpire = vi.fn();
    const swapped: CallNotice = {
      id: 'cam',
      severity: 'info',
      title: 'Now using B',
    };
    const view = render(<Probe notices={[swapped]} onExpire={onExpire} />);
    // Overdue, and the next thing that happens is a source update with another notice.
    act(() => {
      vi.setSystemTime(Date.now() + 6_000);
    });
    act(() => {
      view.rerender(
        <Probe notices={[swapped, warning('mic')]} onExpire={onExpire} />,
      );
    });
    expect(onExpire).toHaveBeenCalledWith('cam');
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('does not report a withdrawal that waited for the swap floor as an expiry', () => {
    const onExpire = vi.fn();
    const view = render(
      <Probe notices={[warning('cam')]} onExpire={onExpire} />,
    );
    // Withdrawn at once: it stays on screen until the swap floor, then leaves.
    act(() => {
      view.rerender(<Probe notices={[]} onExpire={onExpire} />);
    });
    expect(latest?.notice?.id).toBe('cam');
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(latest?.notice).toBeNull();
    expect(onExpire).not.toHaveBeenCalled();
  });

  it('shows a faded recording card again on request', () => {
    const card: CallNotice = {
      id: 'recording',
      severity: 'recording',
      title: 'Ana is recording',
    };
    render(<Probe notices={[card]} />);
    expect(latest?.notice?.id).toBe('recording');
    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    expect(latest?.notice).toBeNull();
    act(() => latest?.reshow('recording'));
    expect(latest?.notice?.id).toBe('recording');
    act(() => latest?.reshow('gone'));
    expect(latest?.notice?.id).toBe('recording');
  });
});
