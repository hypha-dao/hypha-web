// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CallAttentionChip } from '../call-attention-chip';
import {
  IDLE_CALL_ATTENTION,
  type CallAttentionHand,
  type CallAttentionState,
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

/** A hand as the line has it; the same name is the same raise unless told. */
const hand = (
  userId: string,
  extra: Partial<CallAttentionHand> = {},
): CallAttentionHand => ({ userId, raisedAt: 1, away: false, ...extra });
const hands = (...ids: string[]) => ids.map((id) => hand(id));

describe('nextCallAttentionState', () => {
  const after = (...lines: CallAttentionHand[][]) =>
    lines.reduce(nextCallAttentionState, IDLE_CALL_ATTENTION);
  /** The card has left the slot. */
  const faded = (state: CallAttentionState) => ({
    ...state,
    announcing: false,
  });
  const then = (state: CallAttentionState, line: CallAttentionHand[]) =>
    nextCallAttentionState(faded(state), line);

  it('announces a first and a later hand', () => {
    const first = after(hands('ana'));
    expect(first.announcing).toBe(true);
    expect(then(first, hands('ana', 'ben')).announcing).toBe(true);
  });

  it('does not announce a hand going down', () => {
    expect(then(after(hands('ana', 'ben')), hands('ben')).announcing).toBe(
      false,
    );
  });

  it('keeps a running announcement going when one of several goes down', () => {
    expect(after(hands('ana', 'ben'), hands('ben')).announcing).toBe(true);
  });

  it('stops with the last hand', () => {
    expect(after(hands('ana'), []).announcing).toBe(false);
  });

  it('returns the same state while nothing changed', () => {
    const state = after(hands('ana', 'ben'));
    expect(nextCallAttentionState(state, hands('ana', 'ben'))).toBe(state);
  });

  it('does not announce the same raise again, after a gap too', () => {
    const state = after(hands('ana'), []);
    expect(then(state, hands('ana')).announcing).toBe(false);
  });

  it('announces the same person raising at a new time', () => {
    const state = after(hands('ana'), []);
    expect(then(state, [hand('ana', { raisedAt: 2 })]).announcing).toBe(true);
  });

  it('takes the server’s time for our own raise without announcing twice', () => {
    const state = after([hand('ana', { raisedAt: 5, pending: true })]);
    const confirmed = then(state, [hand('ana', { raisedAt: 9 })]);
    expect(confirmed.announcing).toBe(false);
    expect(then(confirmed, [hand('ana', { raisedAt: 9 })]).announcing).toBe(
      false,
    );
  });

  it('announces our next raise after one withdrawn before the server confirmed it', () => {
    const state = after([hand('ana', { raisedAt: 5, pending: true })], []);
    expect(
      then(state, [hand('ana', { raisedAt: 7, pending: true })]).announcing,
    ).toBe(true);
  });

  it('does not announce going Away or coming back', () => {
    const state = after(hands('ana'));
    const away = then(state, [hand('ana', { away: true })]);
    expect(away.announcing).toBe(false);
    expect(then(away, hands('ana')).announcing).toBe(false);
  });

  it('does not announce to a late joiner when every hand is Away', () => {
    const state = after([hand('ana', { away: true })]);
    expect(state.announcing).toBe(false);
    expect(then(state, hands('ana')).announcing).toBe(false);
  });
});

describe('buildCallAttentionNotice', () => {
  it('lists every name in order under one title', () => {
    expect(
      buildCallAttentionNotice(
        [{ name: 'Ana' }, { name: 'Ben', away: true }],
        'Raised hands',
        '(away)',
      ),
    ).toMatchObject({
      severity: 'attention',
      title: 'Raised hands',
      detail: '1. Ana · 2. Ben (away)',
      detailParts: [
        { text: '1. Ana' },
        { text: ' · ' },
        { text: '2. Ben (away)', dim: true },
      ],
    });
    expect(buildCallAttentionNotice([], 'Raised hands')).toBeNull();
  });

  it('behaves like the recording card in the queue', () => {
    expect(
      callNoticeRules(
        buildCallAttentionNotice([{ name: 'Ana' }], 'Raised hands')!,
      ),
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
    raised: (string | CallAttentionHand)[];
    inCall?: boolean;
    connected?: boolean;
    namesReady?: boolean;
  }) {
    const attention = useCallAttentionNotice({
      inCall,
      connected,
      namesReady,
      raised: raised.map((entry) =>
        typeof entry === 'string' ? hand(entry) : entry,
      ),
      resolveName: (id) => id,
      title: 'Raised hands',
      awaySuffix: '(away)',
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
    view.rerender(<Harness raised={['Ana', hand('Ben', { raisedAt: 2 })]} />);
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
