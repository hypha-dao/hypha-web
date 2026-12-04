// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallOwnStatusLevel } from '@hypha-platform/core/client';
import { useCallConnectionNotice } from '../use-call-connection-notice';

const text = { lost: 'Lost', disconnected: 'Gone', restored: 'Back' };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup(level: CallOwnStatusLevel | null) {
  return renderHook(
    ({ l }: { l: CallOwnStatusLevel | null }) =>
      useCallConnectionNotice(l, false, text),
    { initialProps: { l: level } },
  );
}

describe('useCallConnectionNotice (#2862 D11)', () => {
  it('stays quiet for a short blip', () => {
    const h = setup('good');
    h.rerender({ l: 'reconnecting' });
    act(() => void vi.advanceTimersByTime(2_000));
    h.rerender({ l: 'good' });
    act(() => void vi.advanceTimersByTime(5_000));
    expect(h.result.current.notice).toBeNull();
  });

  it('counts reconnecting and lost flips as one outage, then says reconnected', () => {
    const h = setup('good');
    h.rerender({ l: 'reconnecting' });
    act(() => void vi.advanceTimersByTime(1_500));
    h.rerender({ l: 'lost' });
    act(() => void vi.advanceTimersByTime(1_600));
    expect(h.result.current.notice).toMatchObject({
      id: 'connection',
      severity: 'error',
      title: 'Lost',
      busy: true,
    });
    h.rerender({ l: 'good' });
    expect(h.result.current.notice).toMatchObject({
      id: 'connection',
      severity: 'success',
      title: 'Back',
    });
    act(() => h.result.current.onExpire('connection'));
    expect(h.result.current.notice).toBeNull();
  });

  it('keeps weak icon-only', () => {
    const h = setup('good');
    h.rerender({ l: 'weak' });
    act(() => void vi.advanceTimersByTime(10_000));
    expect(h.result.current.notice).toBeNull();
  });

  it('after the person closes the outage card, still says disconnected and reconnected', () => {
    const h = renderHook(
      ({ l, gaveUp }: { l: CallOwnStatusLevel; gaveUp: boolean }) =>
        useCallConnectionNotice(l, gaveUp, text),
      { initialProps: { l: 'good' as CallOwnStatusLevel, gaveUp: false } },
    );
    h.rerender({ l: 'reconnecting', gaveUp: false });
    act(() => void vi.advanceTimersByTime(3_100));
    expect(h.result.current.notice).toMatchObject({
      title: 'Lost',
      urgent: true,
    });
    act(() => h.result.current.onExpire('connection'));
    expect(h.result.current.notice).toBeNull();
    h.rerender({ l: 'lost', gaveUp: true });
    expect(h.result.current.notice?.title).toBe('Gone');
    act(() => h.result.current.onExpire('connection'));
    expect(h.result.current.notice).toBeNull();
    h.rerender({ l: 'good', gaveUp: false });
    expect(h.result.current.notice?.title).toBe('Back');
  });
});
