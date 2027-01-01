// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  homeProposalDraft,
  homeQuestDraft,
  homeSpace,
  resetHomeDrafts,
} from './home-test-utils';

/**
 * My drafts with the real messages of every language: the widget's own texts,
 * and the ones it takes from the space's draft lists (untitled, edited) and
 * from the proposal types. No text may be missing in any of them.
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
vi.mock(
  '../use-home-drafts',
  async () => (await import('./home-test-utils')).homeUseDraftsStubs,
);
vi.mock('@hypha-platform/core/client', async () => ({
  ...(await import(
    '../../../../../../../../../packages/core/src/proposal-drafts/registry'
  )),
}));

import { PROPOSAL_DRAFT_TYPE_KEYS } from '../../../../../../../../../packages/core/src/proposal-drafts/types';
import { HomeDraftsWidget } from '../home-drafts';

const MESSAGES = { de, en, es, fr, mk, nl, no, pt } as const;
type Lang = keyof typeof MESSAGES;

const intlErrors: string[] = [];

function renderIn(lang: Lang, chosenSpaces: string[] = []) {
  return render(
    <NextIntlClientProvider
      locale={lang}
      messages={MESSAGES[lang]}
      now={FIXED_NOW}
      timeZone="UTC"
      onError={(error) => intlErrors.push(error.message)}
    >
      <HomeDraftsWidget
        lang={lang}
        slot="main"
        spaces={[homeSpace()]}
        chosenSpaces={new Set(chosenSpaces)}
        onClearSpaces={() => undefined}
      />
    </NextIntlClientProvider>,
  );
}

describe('My drafts, in the real messages', () => {
  beforeEach(() => {
    intlErrors.length = 0;
    resetHomeDrafts();
  });
  afterEach(cleanup);

  it('reads as written in English', () => {
    resetHomeDrafts({
      drafts: [
        homeProposalDraft({ title: '' }),
        homeQuestDraft({ title: '' }),
        homeQuestDraft({ key: 'quest:42', id: 42 }),
      ],
    });
    renderIn('en');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'My drafts (3)',
    );
    expect(
      screen.getByTestId('home-widget-my-drafts').querySelector('p')
        ?.textContent,
    ).toBe(
      "Quest and proposal drafts you've started: open one to continue and publish.",
    );
    expect(screen.getByRole('list').getAttribute('aria-label')).toBe(
      'Your drafts',
    );
    const [proposal, quest, titled] = screen.getAllByTestId('home-draft-row');
    expect(within(proposal!).getByText('Expenses')).toBeTruthy();
    expect(within(proposal!).getByTestId('home-row-title').textContent).toBe(
      'Untitled proposal',
    );
    expect(
      within(proposal!).getByTestId('home-draft-updated').textContent,
    ).toMatch(/^Edited \S/);
    expect(within(quest!).getByText('Quest')).toBeTruthy();
    expect(within(quest!).getByTestId('home-row-title').textContent).toBe(
      'Untitled quest',
    );
    expect(
      within(quest!).getByTestId('home-draft-updated').textContent,
    ).toMatch(/^Edited \S/);
    expect(within(titled!).getByTestId('home-row-title').textContent).toBe(
      'Map the watershed',
    );
    expect(intlErrors).toEqual([]);
  });

  it('has its empty line, and the one under a space filter, in English', () => {
    const view = renderIn('en');
    expect(screen.getByTestId('home-drafts-empty').textContent).toBe(
      'No drafts.',
    );
    view.unmount();
    resetHomeDrafts({ drafts: [homeQuestDraft()] });
    renderIn('en', ['another-space']);
    const empty = screen.getByTestId('home-drafts-empty');
    expect(empty.querySelector('p')?.textContent).toBe(
      'No drafts in the selected spaces.',
    );
    expect(within(empty).getByRole('button').textContent).toBe('Clear filter');
    expect(intlErrors).toEqual([]);
  });

  it.each(Object.keys(MESSAGES) as Lang[])(
    'has every text in %s: the list, a draft of each proposal type, the empty line and the failure',
    (lang) => {
      resetHomeDrafts({
        drafts: [
          homeQuestDraft({ title: '' }),
          ...PROPOSAL_DRAFT_TYPE_KEYS.map((proposalType, index) =>
            homeProposalDraft({
              key: `proposal:${index}`,
              id: index + 1,
              proposalType,
              title: '',
            }),
          ),
        ],
      });
      const list = renderIn(lang);
      expect(screen.getAllByTestId('home-draft-row').length).toBeGreaterThan(0);
      // What the widget is, in one short sentence of the language's own.
      const line = MESSAGES[lang].HomeFeed.draftsSubtitle;
      expect(
        screen.getByTestId('home-widget-my-drafts').querySelector('p')
          ?.textContent,
      ).toBe(line);
      expect(line).toMatch(/^\S.*\.$/);
      expect(line.slice(0, -1)).not.toMatch(/[.!?]/);
      expect(line.length).toBeLessThanOrEqual(120);
      if (lang !== 'en') expect(line).not.toBe(en.HomeFeed.draftsSubtitle);
      list.unmount();

      resetHomeDrafts({ drafts: [homeQuestDraft()] });
      const filtered = renderIn(lang, ['another-space']);
      filtered.unmount();

      resetHomeDrafts();
      const empty = renderIn(lang);
      empty.unmount();

      resetHomeDrafts({ drafts: undefined });
      const loading = renderIn(lang);
      loading.unmount();

      resetHomeDrafts({ error: new Error('drafts down') });
      renderIn(lang);
      expect(screen.getByRole('alert')).toBeTruthy();

      expect(intlErrors).toEqual([]);
    },
  );
});
