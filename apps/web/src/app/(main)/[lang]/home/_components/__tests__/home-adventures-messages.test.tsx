// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  memberHomeAdventures,
  type MemberHomeAdventures,
} from '@hypha-platform/core/member-home-feed';

import de from '../../../../../../../../../packages/i18n/src/messages/de.json';
import en from '../../../../../../../../../packages/i18n/src/messages/en.json';
import es from '../../../../../../../../../packages/i18n/src/messages/es.json';
import fr from '../../../../../../../../../packages/i18n/src/messages/fr.json';
import mk from '../../../../../../../../../packages/i18n/src/messages/mk.json';
import nl from '../../../../../../../../../packages/i18n/src/messages/nl.json';
import no from '../../../../../../../../../packages/i18n/src/messages/no.json';
import pt from '../../../../../../../../../packages/i18n/src/messages/pt.json';
import {
  FIXED_NOW,
  MockLink,
  homeMilestone,
  homeQuest,
  homeTask,
} from './home-test-utils';

/**
 * The My adventures filters with the real messages of every language: the
 * filter names, which are the words of the kind tags on the rows, and the
 * line each filter shows when it has nothing. No text may be missing.
 */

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
vi.mock('@hypha-platform/core/client', () => ({
  spaceQuestDetailHref: (
    lang: string,
    space: string,
    quest: string,
    ...rest: string[]
  ) => [`/${lang}/dho/${space}/quests/quest/${quest}`, ...rest].join('/'),
}));

import { HomeAdventuresWidget } from '../home-adventures';

const MESSAGES = { de, en, es, fr, mk, nl, no, pt } as const;
type Lang = keyof typeof MESSAGES;

const FULL = memberHomeAdventures({
  quests: [homeQuest()],
  milestones: [homeMilestone()],
  tasks: [homeTask()],
});
const NONE = memberHomeAdventures({ quests: [], milestones: [], tasks: [] });
const KINDS = ['quest', 'milestone', 'task'] as const;

const intlErrors: string[] = [];

function renderIn(
  lang: Lang,
  adventures: MemberHomeAdventures,
  spaceFiltered = false,
) {
  return render(
    <NextIntlClientProvider
      locale={lang}
      messages={MESSAGES[lang]}
      now={FIXED_NOW}
      timeZone="UTC"
      onError={(error) => intlErrors.push(error.message)}
    >
      <HomeAdventuresWidget
        lang={lang}
        slot="main"
        adventures={adventures}
        failed={{ quests: false, milestones: false, tasks: false }}
        spaceFiltered={spaceFiltered}
        onClearSpaces={() => undefined}
        onRetry={() => undefined}
      />
    </NextIntlClientProvider>,
  );
}

const tab = (key: string) =>
  screen.getByTestId(`home-adventures-filter-${key}`);
const emptyLine = () =>
  screen.getByTestId('home-adventures-empty').querySelector('p')?.textContent;

describe('My adventures filters, in the real messages', () => {
  beforeEach(() => {
    intlErrors.length = 0;
  });
  afterEach(cleanup);

  it('reads All, Quest, Milestone and Task in English', () => {
    renderIn('en', FULL);
    expect(
      screen.getByTestId('home-adventures-filter').getAttribute('aria-label'),
    ).toBe('Show');
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual([
      'All(3)',
      'Quest(1)',
      'Milestone(1)',
      'Task(1)',
    ]);
    expect(intlErrors).toEqual([]);
  });

  it('says in English what each filter has none of', () => {
    const view = renderIn('en', NONE);
    fireEvent.click(tab('quest'));
    expect(emptyLine()).toBe("You're not part of any active quests right now.");
    fireEvent.click(tab('milestone'));
    expect(emptyLine()).toBe('No open milestones are yours right now.');
    fireEvent.click(tab('task'));
    expect(emptyLine()).toBe('No open tasks are assigned to you right now.');
    fireEvent.click(tab('all'));
    expect(emptyLine()).toBe(
      'No active quests, milestones or tasks assigned to you.',
    );
    view.unmount();

    renderIn('en', NONE, true);
    fireEvent.click(tab('task'));
    const empty = screen.getByTestId('home-adventures-empty');
    expect(empty.querySelector('p')?.textContent).toBe(
      'No quests, milestones or tasks for you in the selected spaces.',
    );
    expect(within(empty).getByRole('button').textContent).toBe('Clear filter');
    expect(intlErrors).toEqual([]);
  });

  it.each(Object.keys(MESSAGES) as Lang[])(
    'has every text in %s: the filters named as the tags, and the line of each empty filter',
    (lang) => {
      const home = MESSAGES[lang].HomeFeed;
      const list = renderIn(lang, FULL);
      expect(
        screen.getAllByRole('tab').map((item) => item.textContent),
      ).toEqual([
        `${home.filterAll}(3)`,
        `${home.kindQuest}(1)`,
        `${home.kindMilestone}(1)`,
        `${home.kindTask}(1)`,
      ]);
      for (const kind of KINDS) {
        fireEvent.click(tab(kind));
        const row = screen.getByTestId(`home-${kind}-row`);
        const tag = row.querySelector(`[data-tone="${kind}"]`);
        expect(`${tag?.textContent}(1)`).toBe(tab(kind).textContent);
      }
      list.unmount();

      renderIn(lang, NONE);
      const lines = KINDS.map((kind) => {
        fireEvent.click(tab(kind));
        return emptyLine();
      });
      expect(lines).toEqual([
        home.adventuresQuestsEmpty,
        home.milestonesResponsibleEmpty,
        home.tasksAssignedEmpty,
      ]);
      for (const line of lines) expect(line).toMatch(/\S/);
      if (lang !== 'en') {
        expect(home.adventuresQuestsEmpty).not.toBe(
          en.HomeFeed.adventuresQuestsEmpty,
        );
      }
      expect(intlErrors).toEqual([]);
    },
  );
});
