// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberHomeFeed } from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homeCall,
  homeFeed,
  homeProposal,
  homeQuest,
  homeSignal,
  homeSpace,
  translate,
} from './home-test-utils';

const gate = vi.hoisted(() => ({
  feed: null as MemberHomeFeed | null,
}));

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useLocale: () => 'en',
  useFormatter: () => ({
    relativeTime: () => '12m ago',
    dateTime: () => '5:30 PM',
    dateTimeRange: () => '4:00–5:00 PM',
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/epics', () => ({
  resolveSpaceDisplayLogoUrl: () => null,
}));
vi.mock('@hypha-platform/core/client', () => ({
  DOCUMENT_LABEL_BADGE_KEYS: {},
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
  spaceQuestDetailHref: (lang: string, space: string, quest: string) =>
    `/${lang}/dho/${space}/quests/quest/${quest}`,
}));

type StubOption = { value: string; label: string; count?: number };

/** The toolbar search and space picker, reduced to native controls. */
vi.mock('@hypha-platform/ui', () => ({
  ExpandableToolbarSearch: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
  }) => (
    <input
      aria-label={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  Combobox: ({
    options,
    initialValue,
    onChange,
  }: {
    options: StubOption[];
    initialValue: string;
    onChange: (value: string) => void;
  }) => (
    <select
      aria-label="space-picker"
      value={initialValue}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {`${option.label} ${option.count}`}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('../home-shell', () => ({
  useHomeGate: () => ({
    phase: 'ready',
    feed: gate.feed,
    retry: () => undefined,
    refreshFeed: () => undefined,
    markVoted: () => undefined,
    greetingName: 'Vlad',
    personSlug: 'vlad',
  }),
  useHomeGreetingKey: () => 'greetingAfternoon',
  HomeShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  HomeGateFallback: () => null,
}));
vi.mock('../home-signals', () => ({
  HomeSignalList: ({ signals }: { signals: Array<{ title: string }> }) => (
    <ul>
      {signals.map((signal) => (
        <li key={signal.title}>{signal.title}</li>
      ))}
    </ul>
  ),
}));
vi.mock('../home-proposal-modal', () => ({ HomeProposalModal: () => null }));

import {
  HomeCallsAll,
  HomeProposalsAll,
  HomeQuestsAll,
  HomeSignalsAll,
} from '../home-see-all';

const ROADMAP = 'Publish the Q4 platform roadmap';
const REWARDS = 'Open a seasonal contributor rewards window';

const spaces = [
  homeSpace(),
  homeSpace({ id: 502, slug: 'hypha-tokenomics', title: 'Hypha Tokenomics' }),
  homeSpace({ id: 503, slug: 'zeta-lab', title: 'Zeta Lab' }),
];

function pickerOptions() {
  const picker = screen.getByRole('combobox', { name: 'space-picker' });
  return Array.from((picker as HTMLSelectElement).options).map(
    (option) => option.textContent,
  );
}

function search(placeholder: string, text: string) {
  fireEvent.change(screen.getByRole('textbox', { name: placeholder }), {
    target: { value: text },
  });
}

function pickSpace(slug: string) {
  fireEvent.change(screen.getByRole('combobox', { name: 'space-picker' }), {
    target: { value: slug },
  });
}

describe('SEE ALL search and space filter', () => {
  beforeEach(() => {
    gate.feed = homeFeed({
      spaces,
      proposals: [
        homeProposal(),
        homeProposal({
          id: 702,
          slug: 'roadmap',
          title: ROADMAP,
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
        }),
      ],
    });
  });
  afterEach(cleanup);

  it('lists All spaces and every member space with its count on 04a', () => {
    render(<HomeProposalsAll lang="en" />);
    expect(screen.getByTestId('home-see-all-toolbar')).toBeTruthy();
    expect(pickerOptions()).toEqual([
      'allSpaces 2',
      'Hypha Platform 1',
      'Hypha Tokenomics 1',
      'Zeta Lab 0',
    ]);
  });

  it('narrows 04a by proposal title or space name, and recounts spaces', () => {
    render(<HomeProposalsAll lang="en" />);
    search('searchProposals', 'roadmap');
    expect(screen.getByText(ROADMAP)).toBeTruthy();
    expect(screen.queryByText(REWARDS)).toBeNull();
    expect(pickerOptions()).toEqual([
      'allSpaces 1',
      'Hypha Platform 1',
      'Hypha Tokenomics 0',
      'Zeta Lab 0',
    ]);

    search('searchProposals', 'tokenomics');
    expect(screen.getByText(REWARDS)).toBeTruthy();
    expect(screen.queryByText(ROADMAP)).toBeNull();
  });

  it('narrows 04a to the chosen space and says when nothing matches', () => {
    render(<HomeProposalsAll lang="en" />);
    pickSpace('hypha-tokenomics');
    expect(screen.getByText(REWARDS)).toBeTruthy();
    expect(screen.queryByText(ROADMAP)).toBeNull();

    pickSpace('zeta-lab');
    expect(screen.getByText('listEmptyFiltered')).toBeTruthy();

    pickSpace('__all-spaces__');
    expect(screen.getByText(REWARDS)).toBeTruthy();
    expect(screen.getByText(ROADMAP)).toBeTruthy();
  });

  it('offers all of 85 member spaces', () => {
    gate.feed = homeFeed({
      spaces: Array.from({ length: 85 }, (_, index) =>
        homeSpace({
          id: 1000 + index,
          slug: `space-${index}`,
          title: `Space ${String(index).padStart(2, '0')}`,
        }),
      ),
      proposals: [],
    });
    render(<HomeProposalsAll lang="en" />);
    expect(pickerOptions()).toHaveLength(86);
  });

  it('applies the same filter to 04b calls', () => {
    gate.feed = homeFeed({
      spaces,
      calls: [
        homeCall(),
        homeCall({
          id: '902',
          itemId: 902,
          title: 'Token Working Group',
          spaceSlug: 'hypha-tokenomics',
          spaceTitle: 'Hypha Tokenomics',
        }),
      ],
    });
    render(<HomeCallsAll lang="en" />);
    expect(pickerOptions()[0]).toBe('allSpaces 2');
    search('searchCalls', 'token');
    expect(screen.getByText('Token Working Group')).toBeTruthy();
    expect(screen.queryByText('Build Council')).toBeNull();
  });

  it('applies the same filter to 04c signals', () => {
    gate.feed = homeFeed({
      spaces,
      signals: {
        total: 2,
        items: [
          homeSignal(),
          homeSignal({
            id: 302,
            slug: 'zeta',
            title: 'Zeta onboarding',
            spaceSlug: 'zeta-lab',
            spaceTitle: 'Zeta Lab',
          }),
        ],
      },
    });
    render(<HomeSignalsAll lang="en" />);
    pickSpace('zeta-lab');
    expect(screen.getByText('Zeta onboarding')).toBeTruthy();
    expect(
      screen.queryByText('Open office hours for space stewards'),
    ).toBeNull();
  });

  it('counts the same 7-day signals in the 04c heading and All spaces', () => {
    gate.feed = homeFeed({
      spaces,
      signals: {
        total: 2,
        items: [
          homeSignal(),
          homeSignal({ id: 302, slug: 'second', title: 'Second signal' }),
        ],
      },
    });
    render(<HomeSignalsAll lang="en" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'signalsPageTitle:{"count":2}',
    );
    expect(pickerOptions()[0]).toBe('allSpaces 2');
    expect(screen.getByText('signalsPageSubtitle')).toBeTruthy();
  });

  it('says how many 04c shows when the 7-day window outgrows the list', () => {
    gate.feed = homeFeed({
      spaces,
      signals: {
        total: 137,
        items: [
          homeSignal(),
          homeSignal({ id: 302, slug: 'second', title: 'Second signal' }),
        ],
      },
    });
    render(<HomeSignalsAll lang="en" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'signalsPageTitle:{"count":2}',
    );
    expect(pickerOptions()[0]).toBe('allSpaces 2');
    expect(
      screen.getByText(
        'signalsPageSubtitle signalsTruncated:{"shown":2,"total":137}',
      ),
    ).toBeTruthy();
  });

  it('says there were no signals in the last 7 days on an empty 04c', () => {
    gate.feed = homeFeed({ spaces, signals: { total: 0, items: [] } });
    render(<HomeSignalsAll lang="en" />);
    expect(screen.getByText('signalsEmpty')).toBeTruthy();
  });

  it('applies the same filter to 04d quests, searching quest names', () => {
    gate.feed = homeFeed({
      spaces,
      quests: [
        homeQuest(),
        homeQuest({
          id: 402,
          slug: 'treasury',
          name: 'Rebalance the treasury',
          spaceSlug: 'hypha-tokenomics',
          spaceTitle: 'Hypha Tokenomics',
        }),
      ],
    });
    render(<HomeQuestsAll lang="en" />);
    search('searchQuests', 'treasury');
    expect(screen.getByText('Rebalance the treasury')).toBeTruthy();
    expect(screen.queryByText('Ship the waiting-on-you home feed')).toBeNull();
  });
});
