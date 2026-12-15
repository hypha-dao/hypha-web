import { describe, expect, it } from 'vitest';
import { resolvePanelCallSpaceSlug } from '../human-chat-panel/resolve-panel-call-space-slug';

type Input = Parameters<typeof resolvePanelCallSpaceSlug>[0];
const base: Input = {
  mode: 'space',
  isDirectConversation: false,
  isNetworkSpaceChat: false,
  coherenceSpaceSlug: null,
  routeSpaceSlug: null,
  coherencePublic: false,
};

describe('resolvePanelCallSpaceSlug', () => {
  const cases: Array<[string, Partial<Input>, string | null]> = [
    ['space page, space mode: the route space', { routeSpaceSlug: 'b' }, 'b'],
    [
      'space mode keeps route first over a leftover channel slug',
      { routeSpaceSlug: 'b', coherenceSpaceSlug: 'a' },
      'b',
    ],
    [
      'Messages channel of A on B page: the channel space, not the route',
      { mode: 'coherence', routeSpaceSlug: 'b', coherenceSpaceSlug: 'a' },
      'a',
    ],
    [
      'Messages channel of A on a shell page without route space',
      { mode: 'coherence', coherenceSpaceSlug: 'a' },
      'a',
    ],
    [
      'coherence mode without a channel space falls back to the route',
      { mode: 'coherence', routeSpaceSlug: 'b' },
      'b',
    ],
    [
      'direct conversation has no space even with route and channel slugs',
      {
        mode: 'coherence',
        isDirectConversation: true,
        routeSpaceSlug: 'b',
        coherenceSpaceSlug: 'a',
      },
      null,
    ],
    [
      'network shell space chat: no route space',
      { isNetworkSpaceChat: true, routeSpaceSlug: 'b' },
      null,
    ],
    [
      'network shell space chat: no leftover channel space either',
      { isNetworkSpaceChat: true, coherenceSpaceSlug: 'a' },
      null,
    ],
    [
      'public chat prefers the opened space',
      {
        mode: 'coherence',
        coherencePublic: true,
        routeSpaceSlug: 'b',
        coherenceSpaceSlug: 'a',
      },
      'a',
    ],
    ['nothing known', {}, null],
    [
      'whitespace slugs are ignored',
      { routeSpaceSlug: '  ', coherenceSpaceSlug: ' a ', mode: 'coherence' },
      'a',
    ],
  ];
  it.each(cases)('%s', (_name, overrides, expected) => {
    expect(resolvePanelCallSpaceSlug({ ...base, ...overrides })).toBe(expected);
  });
});
