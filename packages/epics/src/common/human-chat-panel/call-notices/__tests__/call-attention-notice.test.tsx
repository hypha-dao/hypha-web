// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CallAttentionChip } from '../call-attention-chip';
import {
  IDLE_CALL_ATTENTION,
  buildCallAttentionNotice,
  nextCallAttentionState,
  useCallAttentionNotice,
} from '../call-attention-notice';
import {
  CALL_NOTICE_RECORDING_CARD_MS,
  CALL_NOTICE_SWAP_MIN_MS,
  callNoticeRules,
} from '../call-notice-queue';
import { CallNoticeSlot } from '../call-notice-slot';
import { useCallNoticeQueue } from '../use-call-notice-queue';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

describe('nextCallAttentionState', () => {
  const quiet = (seen: string[]) => ({ seen, announcing: false });

  it('announces a first and a later hand', () => {
    expect(nextCallAttentionState(IDLE_CALL_ATTENTION, ['ana'])).toEqual({
      seen: ['ana'],
      announcing: true,
    });
    expect(nextCallAttentionState(quiet(['ana']), ['ana', 'ben'])).toEqual({
      seen: ['ana', 'ben'],
      announcing: true,
    });
  });

  it('does not announce a hand going down', () => {
    expect(nextCallAttentionState(quiet(['ana', 'ben']), ['ben'])).toEqual(
      quiet(['ben']),
    );
  });

  it('keeps a running announcement going when one of several goes down', () => {
    expect(
      nextCallAttentionState({ seen: ['ana', 'ben'], announcing: true }, [
        'ben',
      ]).announcing,
    ).toBe(true);
  });

  it('stops with the last hand', () => {
    expect(
      nextCallAttentionState({ seen: ['ana'], announcing: true }, []),
    ).toEqual(IDLE_CALL_ATTENTION);
  });

  it('returns the same state while nothing changed', () => {
    const state = quiet(['ana', 'ben']);
    expect(nextCallAttentionState(state, ['ana', 'ben'])).toBe(state);
  });
});

describe('buildCallAttentionNotice', () => {
  it('lists every name in order under one title', () => {
    expect(
      buildCallAttentionNotice(['Ana', 'Ben'], 'Raised hands'),
    ).toMatchObject({
      severity: 'attention',
      title: 'Raised hands',
      detail: '1. Ana · 2. Ben',
    });
    expect(buildCallAttentionNotice([], 'Raised hands')).toBeNull();
  });

  it('behaves like the recording card in the queue', () => {
    expect(
      callNoticeRules(buildCallAttentionNotice(['Ana'], 'Raised hands')!),
    ).toEqual({
      urgent: true,
      lifetimeMs: CALL_NOTICE_RECORDING_CARD_MS,
      holdsControls: false,
      announce: 'status',
    });
  });
});

describe('raised-hands notice in the slot', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function Harness({
    raised,
    inCall = true,
    connected = true,
    namesReady = true,
  }: {
    raised: string[];
    inCall?: boolean;
    connected?: boolean;
    namesReady?: boolean;
  }) {
    const attention = useCallAttentionNotice({
      inCall,
      connected,
      namesReady,
      raised,
      resolveName: (id) => id,
      title: 'Raised hands',
    });
    const queue = useCallNoticeQueue(
      attention.notice ? [attention.notice] : [],
      { onExpire: attention.onGone },
    );
    const view = {
      ...queue,
      dismiss: (id: string) => {
        queue.dismiss(id);
        attention.onGone(id);
      },
    };
    return (
      <>
        <CallNoticeSlot view={view} />
        <CallAttentionChip
          count={raised.length}
          onShowDetails={attention.announce}
        />
      </>
    );
  }

  const card = () => document.querySelector('[data-call-notice]');
  const chip = () =>
    document.querySelector('[data-call-attention-chip]')?.closest('button') ??
    null;
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const fade = () => wait(CALL_NOTICE_RECORDING_CARD_MS + 100);

  it('shows on a raised hand, fades, and leaves the chip', () => {
    const view = render(<Harness raised={[]} />);
    expect(card()).toBeNull();
    expect(chip()).toBeNull();
    view.rerender(<Harness raised={['Ana']} />);
    expect(card()?.textContent).toContain('1. Ana');
    expect(
      card()?.querySelector('[data-call-notice-icon="attention"]'),
    ).not.toBeNull();
    fade();
    expect(card()).toBeNull();
    expect(chip()).not.toBeNull();
  });

  it('shows once for hands already up when joining', () => {
    render(<Harness raised={['Ana', 'Ben']} />);
    expect(card()?.textContent).toContain('1. Ana · 2. Ben');
    fade();
    expect(card()).toBeNull();
  });

  it('is one notice: a second hand updates it in place', () => {
    const view = render(<Harness raised={['Ana']} />);
    view.rerender(<Harness raised={['Ana', 'Ben']} />);
    wait(CALL_NOTICE_SWAP_MIN_MS);
    expect(document.querySelectorAll('[data-call-notice]')).toHaveLength(1);
    expect(card()?.textContent).toContain('1. Ana · 2. Ben');
  });

  it('stays quiet when a hand goes down after it faded', () => {
    const view = render(<Harness raised={['Ana', 'Ben']} />);
    fade();
    view.rerender(<Harness raised={['Ben']} />);
    wait(CALL_NOTICE_SWAP_MIN_MS);
    expect(card()).toBeNull();
  });

  it('shows again for the same person raising again', () => {
    const view = render(<Harness raised={['Ana', 'Ben']} />);
    fade();
    view.rerender(<Harness raised={['Ana']} />);
    view.rerender(<Harness raised={['Ana', 'Ben']} />);
    expect(card()?.textContent).toContain('1. Ana · 2. Ben');
  });

  it('comes back on a chip click, with the current order', () => {
    const view = render(<Harness raised={['Ana', 'Ben']} />);
    fade();
    view.rerender(<Harness raised={['Ben']} />);
    fireEvent.click(chip()!);
    expect(card()?.textContent).toContain('1. Ben');
    expect(card()?.textContent).not.toContain('Ana');
  });

  it('comes back on a chip click after it was closed', () => {
    render(<Harness raised={['Ana']} />);
    fireEvent.click(document.querySelector('[data-call-notice-dismiss]')!);
    wait(100);
    expect(card()).toBeNull();
    fireEvent.click(chip()!);
    expect(card()?.textContent).toContain('1. Ana');
  });

  it('leaves with the last hand, and so does the chip', () => {
    const view = render(<Harness raised={['Ana']} />);
    view.rerender(<Harness raised={[]} />);
    wait(CALL_NOTICE_SWAP_MIN_MS);
    expect(card()).toBeNull();
    expect(chip()).toBeNull();
  });

  it('waits for the names instead of showing a placeholder that then swaps', () => {
    const view = render(<Harness raised={['Ana']} namesReady={false} />);
    expect(card()).toBeNull();
    expect(chip()).not.toBeNull();
    wait(CALL_NOTICE_RECORDING_CARD_MS + 100);
    view.rerender(<Harness raised={['Ana']} />);
    expect(card()?.textContent).toContain('1. Ana');
  });

  it('does not announce again after a reconnect, but does in the next call', () => {
    const view = render(<Harness raised={['Ana']} />);
    fade();
    view.rerender(<Harness raised={['Ana']} connected={false} />);
    view.rerender(<Harness raised={['Ana']} />);
    expect(card()).toBeNull();
    view.rerender(<Harness raised={[]} inCall={false} connected={false} />);
    view.rerender(<Harness raised={['Ana']} />);
    expect(card()?.textContent).toContain('1. Ana');
  });
});
