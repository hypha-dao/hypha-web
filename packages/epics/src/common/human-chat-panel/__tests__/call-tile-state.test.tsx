// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CallTileSepia,
  CallTileStateBadges,
  CallTileStateRing,
  CallTileStateStyles,
  callTileBadgeColumnHeight,
  callTileStateLift,
  resolveCallTileStateKind,
  CallTileAwayShade,
} from '../call-tile-state';
import {
  NO_CALL_TILE_REACTIONS,
  type CallTileReactions,
} from '../use-call-reactions';

afterEach(cleanup);

const withMood = (
  kind: 'energized' | 'discouraged' | 'tension',
): CallTileReactions => ({
  ...NO_CALL_TILE_REACTIONS,
  mood: { id: 1, kind, startedAt: 0 },
});
const afterEmoji: CallTileReactions = {
  mood: null,
  emoji: [{ id: 7, emoji: '🎉', at: 0 }],
  flashId: 7,
};

const ring = (reactions: CallTileReactions, handRaised: boolean) =>
  render(
    <CallTileStateRing reactions={reactions} handRaised={handRaised} />,
  ).container.querySelector('.hypha-call-state-ring');

describe('the state ring', () => {
  it.each(['energized', 'discouraged', 'tension'] as const)(
    'is the %s mood while it runs, over Attention and over an emoji',
    (kind) => {
      expect(
        ring({ ...afterEmoji, mood: withMood(kind).mood }, true)?.getAttribute(
          'data-kind',
        ),
      ).toBe(kind);
    },
  );

  it('is Attention without a mood, also right after an emoji', () => {
    expect(ring(afterEmoji, true)?.getAttribute('data-kind')).toBe('attention');
  });

  it('is white right after an emoji when there is no state', () => {
    expect(ring(afterEmoji, false)?.getAttribute('data-kind')).toBe('emoji');
  });

  it('is not drawn once the flash is over, emoji or not', () => {
    expect(ring({ ...afterEmoji, flashId: null }, false)).toBeNull();
    expect(ring(NO_CALL_TILE_REACTIONS, false)).toBeNull();
  });

  it('is a new element for each emoji, so the flash plays again', () => {
    const view = render(
      <CallTileStateRing reactions={afterEmoji} handRaised={false} />,
    );
    const first = view.container.firstElementChild;
    view.rerender(
      <CallTileStateRing
        reactions={{ ...afterEmoji, flashId: 8 }}
        handRaised={false}
      />,
    );
    expect(view.container.firstElementChild).not.toBe(first);
  });

  it('is marked as beside the speaker ring only while the person speaks', () => {
    const view = render(
      <CallTileStateRing reactions={NO_CALL_TILE_REACTIONS} handRaised />,
    );
    expect(
      view.container.firstElementChild!.hasAttribute('data-speaking'),
    ).toBe(false);
    view.rerender(
      <CallTileStateRing
        reactions={NO_CALL_TILE_REACTIONS}
        handRaised
        speaking
      />,
    );
    expect(
      view.container.firstElementChild!.hasAttribute('data-speaking'),
    ).toBe(true);
  });
});

describe('the badge stack', () => {
  const t = (key: string, values?: Record<string, string | number>) =>
    values ? `${key}:${values.order}` : key;
  const badges = (
    reactions: CallTileReactions,
    handRaised: boolean,
    order: number | null = null,
  ) =>
    render(
      <CallTileStateBadges
        reactions={reactions}
        handRaised={handRaised}
        order={order}
        compact={false}
        t={t}
      />,
    ).container;

  it('goes Attention with its number, then the mood, then the emoji oldest first', () => {
    const container = badges(
      {
        ...withMood('tension'),
        emoji: [
          { id: 2, emoji: '👍', at: 0 },
          { id: 3, emoji: '🎉', at: 0 },
        ],
      },
      true,
      2,
    );
    const all = [...container.querySelectorAll('[data-badge]')];
    expect(all.map((badge) => badge.getAttribute('data-badge'))).toEqual([
      'attention',
      'mood',
      'emoji',
      'emoji',
    ]);
    expect(all[0]!.textContent).toBe('2');
    expect(all[0]!.getAttribute('aria-label')).toBe(
      'callRaiseHandBadgeOrder:2',
    );
    expect(all.slice(2).map((badge) => badge.textContent)).toEqual([
      '👍',
      '🎉',
    ]);
  });

  it.each([
    ['energized', 'callReactEnergized'],
    ['discouraged', 'callReactDiscouraged'],
    ['tension', 'callReactTension'],
  ] as const)('draws the %s icon and names it', (kind, label) => {
    const badge = badges(withMood(kind), false).querySelector('[data-badge]')!;
    expect(badge.getAttribute('aria-label')).toBe(label);
    expect(
      badge.querySelector('svg')!.getAttribute('data-call-state-icon'),
    ).toBe(kind);
  });

  it('renders nothing for a person with no state', () => {
    expect(badges(NO_CALL_TILE_REACTIONS, false).firstElementChild).toBeNull();
  });
});

describe('how far down the badges reach', () => {
  it('is nothing without badges, and counts every badge', () => {
    expect(callTileBadgeColumnHeight(NO_CALL_TILE_REACTIONS, false)).toBe(0);
    expect(callTileBadgeColumnHeight(NO_CALL_TILE_REACTIONS, true)).toBe(46);
    expect(
      callTileBadgeColumnHeight(
        { ...afterEmoji, mood: withMood('tension').mood },
        true,
      ),
    ).toBe(102);
  });
});

describe('badges on a short tile', () => {
  const full: CallTileReactions = {
    mood: { id: 1, kind: 'tension', startedAt: Date.now() },
    emoji: ['👍', '👏', '🎉'].map((emoji, i) => ({
      id: 10 + i,
      emoji,
      at: Date.now(),
    })),
    flashId: null,
  };
  const badges = (room?: number) =>
    Array.from(
      render(
        <CallTileStateBadges
          reactions={full}
          handRaised
          order={1}
          compact
          room={room}
          t={(key) => key}
        />,
      ).container.querySelectorAll('[data-badge]'),
    ).map((el) =>
      el.getAttribute('data-badge') === 'emoji'
        ? el.textContent
        : el.getAttribute('data-badge'),
    );

  it.each([
    [undefined, ['attention', 'mood', '👍', '👏', '🎉']],
    [200, ['attention', 'mood', '👍', '👏', '🎉']],
    [120, ['attention', 'mood', '👏', '🎉']],
    [96, ['attention', 'mood', '🎉']],
    [70, ['attention', '🎉']],
    [40, ['🎉']],
  ])('at %s px shows %j', (room, expected) => {
    expect(badges(room)).toEqual(expected);
  });
});

describe('a badge and its animations', () => {
  const animations = [{ currentTime: 0 }, { currentTime: 0 }];
  const proto = Element.prototype as unknown as { getAnimations?: unknown };
  afterEach(() => {
    delete proto.getAnimations;
    vi.useRealTimers();
  });

  const badge = (reactions: CallTileReactions) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    proto.getAnimations = () => animations;
    for (const animation of animations) animation.currentTime = 0;
    return render(
      <CallTileStateBadges
        reactions={reactions}
        handRaised={false}
        order={null}
        compact={false}
        t={(key) => key}
      />,
    ).container.querySelector<HTMLElement>('[data-badge]')!;
  };
  const times = () => animations.map((animation) => animation.currentTime);

  it('start where the mood is when the badge mounts late', () => {
    badge({
      ...NO_CALL_TILE_REACTIONS,
      mood: { id: 1, kind: 'tension', startedAt: 7_000 },
    });
    expect(times()).toEqual([3_000, 3_000]);
  });

  it('start where the emoji is when the badge is moved and CSS restarts them', () => {
    const node = badge({
      ...NO_CALL_TILE_REACTIONS,
      emoji: [{ id: 1, emoji: '🎉', at: 10_000 }],
    });
    expect(times()).toEqual([0, 0]);
    vi.setSystemTime(12_500);
    node.dispatchEvent(new Event('animationstart'));
    expect(times()).toEqual([2_500, 2_500]);
  });
});

describe('sepia', () => {
  it.each([
    ['discouraged', true],
    ['energized', false],
    ['tension', false],
  ] as const)('%s: on = %s', (kind, on) => {
    const { container } = render(<CallTileSepia reactions={withMood(kind)} />);
    expect(container.firstElementChild!.hasAttribute('data-on')).toBe(on);
  });
});

describe('reduced motion', () => {
  /** The rules inside `@media (prefers-reduced-motion: reduce)` of the stage's stylesheet. */
  const reducedRules = () => {
    const { container } = render(<CallTileStateStyles />);
    const style = document.createElement('style');
    style.textContent = container.querySelector('style')!.textContent;
    document.head.appendChild(style);
    const media = [...style.sheet!.cssRules].find(
      (rule): rule is CSSMediaRule => rule.type === CSSRule.MEDIA_RULE,
    )!;
    const rules = [...media.cssRules] as CSSStyleRule[];
    style.remove();
    return rules;
  };

  it('turns off the animations of badges and rings', () => {
    const still = reducedRules().find(
      (rule) => rule.style.animation === 'none',
    )!;
    for (const selector of [
      '.hypha-call-state-badge[data-badge]',
      '.hypha-call-state-ring[data-kind]',
      '.hypha-call-state-ring[data-kind]::before',
      '.hypha-call-state-ring[data-kind]::after',
    ]) {
      expect(still.selectorText).toContain(selector);
    }
  });

  it('keeps the badges, the ring and the sepia: nothing is hidden', () => {
    for (const rule of reducedRules()) {
      expect(rule.style.getPropertyValue('display')).toBe('');
      expect(rule.style.getPropertyValue('opacity')).toBe('');
      expect(rule.style.getPropertyValue('visibility')).toBe('');
    }
  });
});

describe('mycelium lift', () => {
  it.each([
    ['energized', 0.42],
    ['tension', 0.6],
    ['discouraged', 0.08],
    ['attention', 0.3],
  ] as const)('%s holds at %s where nothing may move', (kind, value) => {
    expect(callTileStateLift(kind, null)).toBe(value);
  });

  it('breathes for Energized and Tension', () => {
    expect(callTileStateLift('energized', Math.PI / 4.8)).toBeCloseTo(0.48);
    expect(callTileStateLift('tension', Math.PI / 4.2)).toBeCloseTo(0.66);
  });

  it('a mood lifts for itself and Attention is back after it', () => {
    expect(resolveCallTileStateKind(withMood('tension'), true)).toBe('tension');
    expect(resolveCallTileStateKind(NO_CALL_TILE_REACTIONS, true)).toBe(
      'attention',
    );
    expect(resolveCallTileStateKind(afterEmoji, false)).toBeNull();
  });
});

describe('an Away person’s tile', () => {
  it('has no ring, also with Attention in line or a mood running', () => {
    const view = render(
      <CallTileStateRing reactions={withMood('tension')} handRaised away />,
    );
    expect(view.container.firstChild).toBeNull();
  });

  it('shows the Away badge where Attention would be, without a number', () => {
    const view = render(
      <CallTileStateBadges
        reactions={withMood('energized')}
        handRaised={false}
        away
        order={2}
        compact={false}
        t={(key) => key}
      />,
    );
    expect(
      [...view.container.querySelectorAll('[data-badge]')].map((badge) => [
        badge.getAttribute('data-badge'),
        badge.textContent,
      ]),
    ).toEqual([
      ['away', ''],
      ['mood', ''],
    ]);
  });

  it('turns on both the grey and the dark layer', () => {
    const view = render(<CallTileAwayShade away />);
    expect(view.container.querySelectorAll('[data-on]')).toHaveLength(2);
    view.rerender(<CallTileAwayShade away={false} />);
    expect(view.container.querySelectorAll('[data-on]')).toHaveLength(0);
  });
});
