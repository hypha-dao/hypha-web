// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  MEMBER_HOME_SUGGESTED_SPACE_SLUGS,
  memberHomeSuggestedSpaceSlugs,
} from '@hypha-platform/core/member-home-feed';

import {
  MockLink,
  homeSuggestedSpace,
  homeSuggestedSpaces,
  homeSuggestions,
  resetHomeSuggestions,
  translate,
} from './home-test-utils';

vi.mock('next-intl', () => ({ useTranslations: () => translate }));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock('@hypha-platform/epics/safe-image-url', () => ({
  isSafeImageUrl: (url: string) => url.startsWith('https://'),
}));
vi.mock(
  '../use-home-feed',
  async () => (await import('./home-test-utils')).homeUseRecommendationsStubs,
);

import { HomeSpacesWidget, SPACES_FOR_YOU_ID } from '../home-spaces';

/** The widget as Home renders it for a member of `joined`. */
function renderWidget(
  joined: string[] = [],
  { slot = 'main' }: { slot?: HomeWidgetSlot } = {},
) {
  return render(
    <HomeSpacesWidget
      lang="en"
      slot={slot}
      suggested={memberHomeSuggestedSpaceSlugs(joined)}
    />,
  );
}

const widget = () => screen.queryByTestId('home-widget-spaces-for-you');
const cards = () => screen.queryAllByTestId('home-suggested-space');
const titles = () =>
  cards().map((card) => within(card).getByRole('heading').textContent);
const heading = () => screen.getByRole('heading', { level: 2 });

describe('HomeSpacesWidget', () => {
  beforeEach(() => resetHomeSuggestions());
  afterEach(cleanup);

  it('suggests Hypha Platform, Hypha Energy and Hypha Flywheel to a person in no space', () => {
    renderWidget();
    expect(MEMBER_HOME_SUGGESTED_SPACE_SLUGS).toEqual([
      'hypha-platform',
      'hypha-energy',
      'hypha-flywheel',
    ]);
    expect(heading().id).toBe(SPACES_FOR_YOU_ID);
    expect(heading().textContent).toBe('spacesForYou:{"count":3}');
    expect(titles()).toEqual([
      'Hypha Platform',
      'Hypha Energy',
      'Hypha Flywheel',
    ]);
  });

  it('opens each space from its card', () => {
    renderWidget();
    expect(
      cards().map((card) => {
        const link = within(card).getByRole('link');
        return [link.textContent, link.getAttribute('href')];
      }),
    ).toEqual([
      ['viewSpace', '/en/dho/hypha-platform/overview'],
      ['viewSpace', '/en/dho/hypha-energy/overview'],
      ['viewSpace', '/en/dho/hypha-flywheel/overview'],
    ]);
  });

  it('says how many members a space has, and nothing about open quests', () => {
    renderWidget();
    expect(cards()[1]?.textContent).toContain('memberCount:{"count":36}');
    const text = widget()?.textContent ?? '';
    expect(text).not.toContain('openQuestCount');
    expect(text.toLowerCase()).not.toContain('quest');
  });

  it('sends SEE ALL to Network', () => {
    renderWidget();
    const seeAll = within(widget()!).getByRole('link', { name: 'seeAll' });
    expect(seeAll.getAttribute('href')).toBe('/en/network');
  });

  it('has its one-line subtitle under the title, and no other text of its own', () => {
    renderWidget();
    // The header: the title, SEE ALL, and the subtitle under them.
    const header = screen.getByTestId('home-widget-spaces-for-you')
      .firstElementChild!;
    const lines = header.querySelectorAll('p');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.textContent).toBe('spacesSubtitle');
    expect(header.textContent).toBe(
      'spacesForYou:{"count":3}seeAllspacesSubtitle',
    );
  });

  it.each<[string, string[], string[]]>([
    ['Hypha Platform', ['hypha-platform'], ['Hypha Energy', 'Hypha Flywheel']],
    ['Hypha Energy', ['hypha-energy'], ['Hypha Platform', 'Hypha Flywheel']],
    [
      'two of them',
      ['hypha-flywheel', 'hypha-platform', 'vault-test'],
      ['Hypha Energy'],
    ],
  ])('leaves out %s for a member who joined it', (_case, joined, left) => {
    // The server already leaves out the joined spaces.
    resetHomeSuggestions({
      spaces: homeSuggestedSpaces().filter(
        (space) => !joined.includes(space.slug),
      ),
    });
    renderWidget(joined);
    expect(titles()).toEqual(left);
    expect(heading().textContent).toBe(`spacesForYou:{"count":${left.length}}`);
  });

  it('does not show a joined space even when the answer on hand still lists it', () => {
    renderWidget(['hypha-energy']);
    expect(titles()).toEqual(['Hypha Platform', 'Hypha Flywheel']);
  });

  it('keeps suggesting all three to a member of other spaces', () => {
    renderWidget(['vault-test', 'hypha-collective', 'hypha-energy-capital']);
    expect(titles()).toEqual([
      'Hypha Platform',
      'Hypha Energy',
      'Hypha Flywheel',
    ]);
  });

  it('is not there, and asks nothing, once the member is in all three', () => {
    const { container } = renderWidget([
      'hypha-energy',
      'hypha-platform',
      'space-q',
      'hypha-flywheel',
    ]);
    expect(container.innerHTML).toBe('');
    expect(homeSuggestions.asked).toEqual([false]);
  });

  it('is not there when none of the suggested spaces can be listed', () => {
    resetHomeSuggestions({ spaces: [] });
    const { container } = renderWidget();
    expect(container.innerHTML).toBe('');
  });

  it('never lists a space that is not one of the three', () => {
    resetHomeSuggestions({
      spaces: [
        homeSuggestedSpace({
          id: 94,
          slug: 'hypha-collective',
          title: 'Hypha Collective',
        }),
        homeSuggestedSpace(),
      ],
    });
    renderWidget();
    expect(titles()).toEqual(['Hypha Energy']);
  });

  it('holds a place for each space still to suggest while they load', () => {
    resetHomeSuggestions({ pending: true });
    renderWidget(['hypha-platform']);
    expect(heading().textContent).toBe('spacesForYou:{"count":2}');
    const loading = screen.getByTestId('home-suggested-spaces-loading');
    expect(loading.getAttribute('aria-busy')).toBe('true');
    expect(loading.children).toHaveLength(2);
    expect(cards()).toEqual([]);
  });

  it('says so and retries when the spaces cannot be read', () => {
    resetHomeSuggestions({ error: new Error('recommendations down') });
    renderWidget();
    const alert = within(widget()!).getByRole('alert');
    expect(alert.textContent).toContain(
      'couldNotLoad:{"section":"sectionRecommendations"}',
    );
    fireEvent.click(within(alert).getByRole('button', { name: 'retry' }));
    expect(homeSuggestions.retried).toBe(1);
  });

  it('puts the cards side by side in the main column and one under another in the rail', () => {
    renderWidget([], { slot: 'main' });
    expect(cards()[0]?.parentElement?.className).toContain('md:grid-cols-3');
    expect(widget()?.getAttribute('data-home-slot')).toBe('main');
    cleanup();
    renderWidget([], { slot: 'rail' });
    expect(cards()[0]?.parentElement?.className).not.toContain('grid-cols-3');
    expect(widget()?.getAttribute('data-home-slot')).toBe('rail');
  });
});
