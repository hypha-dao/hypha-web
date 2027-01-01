// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultHomeLayout,
  type HomeLayoutInput,
} from '@hypha-platform/core/home-layout';
import type { MemberHomeFeed } from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  closedChatPanel,
  homeCall,
  homeDrafts,
  homeFeed,
  homeMention,
  homeMilestone,
  homePlatformCall,
  homePlatformSignal,
  homeProposal,
  homeProposalDraft,
  homeQuest,
  homeQuestDraft,
  homeSignal,
  homeSignals,
  homeSpace,
  homeSuggestedSpaces,
  homeSuggestions,
  homeTask,
  homeWallet,
  homeWalletAsset,
  resetHomeDrafts,
  resetHomeSignals,
  resetHomeSuggestions,
  resetHomeWallet,
  translate,
} from './home-test-utils';

type MentionsStatus = 'loading' | 'ready' | 'unavailable';

const gate = vi.hoisted(() => ({
  phase: 'ready' as string,
  feed: null as MemberHomeFeed | null,
  saveLayout: null as null | ((layout: unknown) => Promise<void>),
}));
const mentions = vi.hoisted(() => ({
  enabled: [] as boolean[],
  status: 'ready' as 'loading' | 'ready' | 'unavailable',
  list: [] as unknown[],
  opened: [] as string[],
}));
const panel = vi.hoisted(() => ({
  current: {
    open: false,
    mode: 'space' as 'space' | 'coherence',
    coherenceRoomId: null as string | null,
  },
}));
const modal = vi.hoisted(() => ({ opened: [] as string[] }));

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useLocale: () => 'en',
  useFormatter: () => ({
    relativeTime: () => '12m ago',
    dateTime: () => '5:30 PM',
    dateTimeRange: () => '4:00–5:00 PM',
    number: (value: number) => String(value),
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock(
  '@hypha-platform/core/use-me',
  async () => (await import('./home-test-utils')).homeUseMeStubs,
);
vi.mock('@hypha-platform/epics/panel-context', () => ({
  useHumanChatPanel: () => panel.current,
}));
vi.mock('@hypha-platform/epics/safe-image-url', () => ({
  isSafeImageUrl: () => true,
}));
vi.mock('@hypha-platform/epics/member-home-mark', () => ({
  MemberHomeMark: () => <svg data-testid="member-home-mark" />,
}));
vi.mock('@hypha-platform/epics/member-home-closest', () => ({
  MemberHomeClosestSkeleton: () => (
    <div data-testid="sensing-skeleton">sensing-skeleton</div>
  ),
  MemberHomeClosest: ({
    people,
  }: {
    people: Array<{ id: number; name: string | null }>;
  }) => (
    <nav data-testid="sensing-row" aria-label="Sensing who is around">
      {people.map((person) => (
        <span key={person.id}>{person.name}</span>
      ))}
    </nav>
  ),
}));
vi.mock('next/dynamic', async () => {
  const closest = await import('@hypha-platform/epics/member-home-closest');
  return {
    default: () => closest.MemberHomeClosest,
  };
});
vi.mock('@hypha-platform/core/client', async () => ({
  ...(await import('./home-test-utils')).homeDraftTypeStubs,
  DOCUMENT_LABEL_BADGE_KEYS: {},
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
  isSignalDueOverdue: (due: Date, now: number) => due.getTime() < now,
  spaceQuestDetailHref: (
    lang: string,
    space: string,
    quest: string,
    ...rest: string[]
  ) => [`/${lang}/dho/${space}/quests/quest/${quest}`, ...rest].join('/'),
}));
vi.mock(
  '../use-home-signals',
  async () => (await import('./home-test-utils')).homeUseSignalsStubs,
);
vi.mock(
  '../use-home-drafts',
  async () => (await import('./home-test-utils')).homeUseDraftsStubs,
);
vi.mock('../home-shell', () => ({
  useHomeGate: () => ({
    phase: gate.phase,
    feed: gate.feed,
    retry: () => undefined,
    refreshFeed: () => undefined,
    markVoted: () => undefined,
    saveLayout: (layout: unknown) =>
      gate.saveLayout ? gate.saveLayout(layout) : Promise.resolve(),
    greetingName: 'Vlad',
  }),
  useHomeGreetingKey: () => 'greetingAfternoon',
  HomeShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="home-shell">{children}</div>
  ),
  HomeGateFallback: ({ phase }: { phase: string }) => (
    <div data-testid="home-gate">{phase}</div>
  ),
  useHomeOpenChat: () => async () => false,
}));
// The reader of the chat session is tested in epics; here it is whatever the
// test says: ready with mentions, still loading, or unavailable.
vi.mock('../home-mentions-loader', () => ({
  HOME_MENTIONS_LOADING: {
    status: 'loading',
    mentions: [],
    open: () => false,
  },
  useHomeMentions: (_lang: string, enabled: boolean) => {
    mentions.enabled.push(enabled);
    return {
      mentions: {
        status: mentions.status,
        mentions: mentions.list,
        open: (id: string) => {
          mentions.opened.push(id);
          return true;
        },
      },
      node: null,
    };
  },
}));
vi.mock('../home-proposal-modal', () => ({
  HomeProposalModal: ({ documentSlug }: { documentSlug: string }) => {
    modal.opened.push(documentSlug);
    return <div data-testid="home-proposal-modal">{documentSlug}</div>;
  },
}));
vi.mock(
  '../use-home-feed',
  async () => (await import('./home-test-utils')).homeUseRecommendationsStubs,
);
vi.mock(
  '../use-home-adventures',
  async () => (await import('./home-test-utils')).homeUseAdventuresStubs,
);

import { HomeFeedPage } from '../home-feed-page';
import { HomeAdventuresAll } from '../home-see-all';

function sectionIds() {
  return screen
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.id)
    .filter(Boolean);
}

/** Widget keys in a column, top to bottom. */
function widgetsIn(column: 'home-main-column' | 'home-rail-column') {
  const node = screen.queryByTestId(column);
  if (!node) return null;
  return Array.from(node.querySelectorAll('[data-testid^="home-widget-"]')).map(
    (widget) => widget.getAttribute('data-testid')!.replace('home-widget-', ''),
  );
}

const widget = (key: string) => screen.getByTestId(`home-widget-${key}`);
const titlesIn = (key: string) =>
  within(widget(key))
    .queryAllByTestId('home-row-title')
    .map((title) => title.textContent);
const columns = () =>
  screen.getByTestId('home-widgets').getAttribute('data-home-columns');

function setLayout(homeLayout: HomeLayoutInput | null, feed = homeFeed()) {
  gate.feed = { ...feed, homeLayout };
}

/** A phone: the desktop media query does not match. */
function onPhone() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
}

/** A desktop whose Home column was measured at `width` (chat drawer open). */
function withColumnWidth(width: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(
        private readonly callback: (
          entries: Array<{ contentRect: { width: number } }>,
        ) => void,
      ) {}
      observe() {
        this.callback([{ contentRect: { width } }]);
      }
      disconnect() {}
    },
  );
}

/** The layout of a person who turned Across the platform on. */
const PLATFORM_ON: HomeLayoutInput = { ...defaultHomeLayout(), hidden: [] };

const ALTERNATE: HomeLayoutInput = {
  order: [
    'my-adventures',
    'calls',
    'across-the-platform',
    'waiting-on-you',
    'relevant-signals',
  ],
  hidden: ['relevant-signals'],
  rail: ['waiting-on-you'],
  hiddenMobile: [],
};

describe('HomeFeedPage', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    gate.phase = 'ready';
    gate.feed = homeFeed();
    gate.saveLayout = null;
    mentions.enabled = [];
    mentions.status = 'ready';
    mentions.list = [];
    mentions.opened = [];
    panel.current = closedChatPanel();
    modal.opened = [];
    resetHomeWallet();
    resetHomeSignals();
    resetHomeDrafts();
    resetHomeSuggestions();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', window.location.pathname);
  });

  describe('layout', () => {
    it('renders the default layout of a member: four widgets in the main column, My wallet on top of Calls in the rail, Featured spaces and Across the platform off', () => {
      render(<HomeFeedPage lang="en" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'greetingAfternoon:{"name":"Vlad"}',
      );
      expect(columns()).toBe('two');
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual(['my-wallet', 'calls']);
      expect(widget('my-wallet').getAttribute('data-home-slot')).toBe('rail');
      expect(widget('calls').getAttribute('data-home-slot')).toBe('rail');
      expect(widget('waiting-on-you').getAttribute('data-home-slot')).toBe(
        'main',
      );
      expect(sectionIds()).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
      ]);
      expect(
        screen.queryByTestId('home-widget-across-the-platform'),
      ).toBeNull();
      // The member is in a space: Featured spaces is for a person in none.
      expect(screen.queryByTestId('home-widget-spaces-for-you')).toBeNull();
    });

    it('keeps Across the platform on, last in the rail, for a person who turned it on', () => {
      setLayout(PLATFORM_ON);
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual([
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
    });

    it('keeps Across the platform on in a layout saved while it was on by default', () => {
      // What the earlier default looked like once a person saved a change to
      // it: Featured spaces fifth, Across the platform on.
      setLayout({
        order: [
          'waiting-on-you',
          'my-adventures',
          'my-drafts',
          'relevant-signals',
          'spaces-for-you',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
        hidden: ['my-drafts'],
        rail: ['my-wallet', 'calls', 'across-the-platform'],
        hiddenMobile: [],
      });
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'relevant-signals',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual([
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
    });

    it('has no subtitle under the greeting and no jump links', () => {
      render(<HomeFeedPage lang="en" />);
      const header = screen
        .getByRole('heading', { level: 1 })
        .closest('header')!;
      expect(header.querySelector('p')).toBeNull();
      expect(screen.queryByText('greetingSubtitle')).toBeNull();
      expect(document.querySelector('a[href^="#"]')).toBeNull();
    });

    it("applies the member's saved order, columns and hidden widgets", () => {
      setLayout(ALTERNATE);
      render(<HomeFeedPage lang="en" />);
      // Saved before My wallet and My drafts existed, with Calls in the main
      // column: My wallet joins it there, right above, and My drafts follows
      // My adventures. Across the platform is in the saved order, so it
      // stays on.
      expect(widgetsIn('home-main-column')).toEqual([
        'my-adventures',
        'my-drafts',
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual(['waiting-on-you']);
      expect(screen.queryByTestId('home-widget-relevant-signals')).toBeNull();
      expect(widget('calls').getAttribute('data-home-slot')).toBe('main');
      expect(widget('waiting-on-you').getAttribute('data-home-slot')).toBe(
        'rail',
      );
    });

    it('drops the rail and gives the main column the width when the rail is empty', () => {
      setLayout({ order: null, hidden: [], rail: [], hiddenMobile: [] });
      render(<HomeFeedPage lang="en" />);
      expect(columns()).toBe('one');
      expect(screen.queryByTestId('home-rail-column')).toBeNull();
      // Every widget but Featured spaces, which a member does not have.
      expect(widgetsIn('home-main-column')).toHaveLength(7);
    });

    it('drops the rail when every rail widget is hidden', () => {
      setLayout({
        order: null,
        hidden: ['my-wallet', 'calls', 'across-the-platform'],
        rail: ['my-wallet', 'calls', 'across-the-platform'],
        hiddenMobile: [],
      });
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-rail-column')).toBeNull();
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ]);
    });

    it('stacks a phone in the saved order, without the widgets hidden on mobile', () => {
      onPhone();
      setLayout({
        order: [
          'calls',
          'waiting-on-you',
          'across-the-platform',
          'my-adventures',
          'relevant-signals',
        ],
        hidden: [],
        rail: ['calls', 'across-the-platform'],
        hiddenMobile: ['across-the-platform'],
      });
      render(<HomeFeedPage lang="en" />);
      expect(columns()).toBe('one');
      expect(screen.queryByTestId('home-rail-column')).toBeNull();
      expect(widgetsIn('home-main-column')).toEqual([
        'my-wallet',
        'calls',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ]);
      // A rail widget is laid out for the full width when it stacks.
      expect(widget('calls').getAttribute('data-home-slot')).toBe('main');
      expect(widget('my-wallet').getAttribute('data-home-slot')).toBe('main');
    });

    it('stacks a desktop column narrowed by the chat drawer, keeping mobile-only hides on screen', () => {
      withColumnWidth(640);
      setLayout({
        order: null,
        hidden: [],
        rail: ['my-wallet', 'calls', 'across-the-platform'],
        hiddenMobile: ['across-the-platform'],
      });
      render(<HomeFeedPage lang="en" />);
      expect(columns()).toBe('one');
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
    });

    it('keeps two columns on a desktop column that is wide enough', () => {
      withColumnWidth(1100);
      render(<HomeFeedPage lang="en" />);
      expect(columns()).toBe('two');
      expect(widgetsIn('home-rail-column')).toEqual(['my-wallet', 'calls']);
    });

    it('falls back to the default layout when the saved one is unreadable', () => {
      setLayout('garbage' as unknown as HomeLayoutInput);
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual(['my-wallet', 'calls']);
      cleanup();
      // Nothing readable was saved, so what is on is the default too.
      setLayout({ order: ['retired-widget'], rail: ['nope'] });
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
      ]);
    });

    it('says how to bring widgets back when all of them are hidden', () => {
      setLayout({
        order: null,
        hidden: [
          'waiting-on-you',
          'my-adventures',
          'my-drafts',
          'relevant-signals',
          'spaces-for-you',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
        rail: null,
        hiddenMobile: [],
      });
      render(<HomeFeedPage lang="en" />);
      expect(screen.getByTestId('home-all-hidden').textContent).toBe(
        'allWidgetsHidden',
      );
      expect(screen.queryByTestId('home-main-column')).toBeNull();
      expect(screen.getByTestId('home-customize-open')).toBeTruthy();
    });
  });

  describe('Customize Home', () => {
    it('opens the sheet from the greeting header', () => {
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-customize-sheet')).toBeNull();
      const open = screen.getByTestId('home-customize-open');
      expect(open.closest('header')).not.toBeNull();
      expect(open.textContent).toBe('customizeHome');
      fireEvent.click(open);
      expect(screen.getByTestId('home-customize-sheet')).toBeTruthy();
    });

    it('does not change Home until the layout is saved', async () => {
      const saved: unknown[] = [];
      gate.saveLayout = async (layout) => {
        saved.push(layout);
        // The feed hook puts the saved layout in the feed.
        gate.feed = { ...homeFeed(), homeLayout: layout as HomeLayoutInput };
      };
      const view = render(<HomeFeedPage lang="en" />);
      fireEvent.click(screen.getByTestId('home-customize-open'));
      fireEvent.click(
        within(screen.getByTestId('home-customize-row-calls')).getByRole(
          'switch',
        ),
      );
      // Still a draft: Calls is on Home, and nothing was sent.
      expect(screen.getByTestId('home-widget-calls')).toBeTruthy();
      expect(saved).toEqual([]);

      fireEvent.click(screen.getByTestId('home-customize-save'));
      await waitFor(() => expect(saved).toHaveLength(1));
      // Across the platform is off by default and stays off in what is saved.
      expect(saved[0]).toMatchObject({
        hidden: ['across-the-platform', 'calls'],
      });
      view.rerender(<HomeFeedPage lang="en" />);
      await waitFor(() =>
        expect(screen.queryByTestId('home-customize-sheet')).toBeNull(),
      );
      expect(screen.queryByTestId('home-widget-calls')).toBeNull();
      expect(widgetsIn('home-rail-column')).toEqual(['my-wallet']);
    });

    it('puts Across the platform on Home once it is turned on and saved', async () => {
      const saved: unknown[] = [];
      gate.saveLayout = async (layout) => {
        saved.push(layout);
        gate.feed = { ...homeFeed(), homeLayout: layout as HomeLayoutInput };
      };
      const view = render(<HomeFeedPage lang="en" />);
      expect(
        screen.queryByTestId('home-widget-across-the-platform'),
      ).toBeNull();
      fireEvent.click(screen.getByTestId('home-customize-open'));
      fireEvent.click(
        within(
          screen.getByTestId('home-customize-row-across-the-platform'),
        ).getByRole('switch'),
      );
      fireEvent.click(screen.getByTestId('home-customize-save'));
      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0]).toEqual(PLATFORM_ON);
      view.rerender(<HomeFeedPage lang="en" />);
      await waitFor(() =>
        expect(screen.queryByTestId('home-customize-sheet')).toBeNull(),
      );
      expect(widgetsIn('home-rail-column')).toEqual([
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
    });

    it('is offered to a person in no space too', () => {
      gate.feed = homeFeed({ spaces: [] });
      render(<HomeFeedPage lang="en" />);
      fireEvent.click(screen.getByTestId('home-customize-open'));
      expect(screen.getByTestId('home-customize-sheet')).toBeTruthy();
    });
  });

  describe('space filter', () => {
    const feed = () =>
      homeFeed({
        spaces: [
          homeSpace(),
          homeSpace({
            id: 502,
            slug: 'hypha-tokenomics',
            title: 'Hypha Tokenomics',
          }),
          homeSpace({ id: 503, slug: 'hypha-energy', title: 'Hypha Energy' }),
        ],
        proposals: [
          homeProposal({
            id: 1,
            slug: 'p-tokenomics',
            title: 'Tokenomics vote',
          }),
          homeProposal({
            id: 2,
            slug: 'p-platform',
            title: 'Platform vote',
            spaceSlug: 'hypha-platform',
            spaceTitle: 'Hypha Platform',
          }),
        ],
        quests: [homeQuest({ name: 'Platform quest' })],
        tasks: [homeTask({ title: 'Energy task' })],
        calls: [
          homeCall({ id: 'platform-call', title: 'Platform call' }),
          homeCall({
            id: 'energy-call',
            title: 'Energy call',
            spaceSlug: 'hypha-energy',
            spaceTitle: 'Hypha Energy',
          }),
        ],
        acrossPlatform: [homePlatformSignal()],
      });
    /** The server's part: the signals of the spaces asked for. */
    function signalsBySpace() {
      const all = [
        homeSignal({
          id: 1,
          slug: 's-platform',
          title: 'Platform signal',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
        }),
        homeSignal({
          id: 2,
          slug: 's-energy',
          title: 'Energy signal',
          spaceSlug: 'hypha-energy',
          spaceTitle: 'Hypha Energy',
        }),
      ];
      homeSignals.answer = ({ spaces = [] }) => ({
        signals:
          spaces.length === 0
            ? all
            : all.filter((signal) => spaces.includes(signal.spaceSlug)),
      });
    }
    const tile = (slug: string) =>
      screen
        .getAllByTestId('home-space-tile')
        .find((item) => item.getAttribute('data-space') === slug)!;
    const callTitles = () =>
      within(widget('calls'))
        .queryAllByTestId('home-call-row')
        .map((row) => row.querySelector('p')?.textContent);

    it('replaces the Your spaces cards with one tile per space', () => {
      gate.feed = feed();
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-space-card')).toBeNull();
      expect(document.getElementById('your-spaces')).toBeNull();
      expect(screen.getByTestId('home-space-filter-all').textContent).toBe(
        'allSpacesCount:{"count":3}',
      );
      expect(screen.getAllByTestId('home-space-tile')).toHaveLength(3);
    });

    it('narrows the member widgets to the chosen space, and leaves Across the platform alone', () => {
      setLayout(PLATFORM_ON, feed());
      signalsBySpace();
      mentions.list = [
        homeMention({ id: '$platform', text: 'Platform mention' }),
        homeMention({
          id: '$dm',
          text: 'Direct mention',
          spaceSlug: null,
          spaceTitle: null,
          spaceLogo: null,
        }),
      ];
      render(<HomeFeedPage lang="en" />);
      expect(titlesIn('waiting-on-you')).toHaveLength(3);

      fireEvent.click(tile('hypha-energy'));
      expect(titlesIn('waiting-on-you')).toEqual([]);
      expect(
        within(widget('waiting-on-you')).getByTestId('home-nothing-waiting')
          .textContent,
      ).toContain('waitingEmptyFiltered');
      expect(titlesIn('my-adventures')).toEqual(['Energy task']);
      // Latest signals asks the server for the chosen space.
      expect(homeSignals.asked.at(-1)?.spaces).toEqual(['hypha-energy']);
      expect(titlesIn('relevant-signals')).toEqual(['Energy signal']);
      expect(document.getElementById('relevant-signals')?.textContent).toBe(
        'relevantSignalsTitle',
      );
      expect(callTitles()).toEqual(['Energy call']);
      expect(titlesIn('across-the-platform')).toEqual([
        'SEEDS Migration and coordination space',
      ]);
      // The wallet is the person's, not a space's: the filter leaves it.
      expect(
        within(widget('my-wallet')).getAllByTestId('home-wallet-row'),
      ).toHaveLength(4);

      fireEvent.click(tile('hypha-platform'));
      expect(titlesIn('waiting-on-you').sort()).toEqual([
        'Platform mention',
        'Platform vote',
      ]);
      expect(titlesIn('my-adventures').sort()).toEqual([
        'Energy task',
        'Platform quest',
      ]);
      expect(callTitles()).toHaveLength(2);
    });

    it('asks for the signals of every chosen space, in one order whatever the order of the clicks', () => {
      gate.feed = feed();
      signalsBySpace();
      render(<HomeFeedPage lang="en" />);
      expect(homeSignals.asked.at(-1)?.spaces).toEqual([]);
      fireEvent.click(tile('hypha-platform'));
      fireEvent.click(tile('hypha-energy'));
      expect(homeSignals.asked.at(-1)?.spaces).toEqual([
        'hypha-energy',
        'hypha-platform',
      ]);
      expect(titlesIn('relevant-signals').sort()).toEqual([
        'Energy signal',
        'Platform signal',
      ]);
      fireEvent.click(screen.getByTestId('home-space-filter-all'));
      expect(homeSignals.asked.at(-1)?.spaces).toEqual([]);
    });

    it('clears the filter from Latest signals when it left no signal', () => {
      gate.feed = feed();
      signalsBySpace();
      render(<HomeFeedPage lang="en" />);
      fireEvent.click(tile('hypha-tokenomics'));
      const signals = widget('relevant-signals');
      expect(
        within(signals).getByTestId('home-signals-empty').textContent,
      ).toContain('signalsEmptyFiltered');
      fireEvent.click(
        within(signals).getByRole('button', { name: 'clearFilter' }),
      );
      expect(titlesIn('relevant-signals')).toHaveLength(2);
      expect(
        screen
          .getByTestId('home-space-filter-all')
          .getAttribute('aria-pressed'),
      ).toBe('true');
    });

    it('clears the filter from a widget that it emptied', () => {
      gate.feed = feed();
      render(<HomeFeedPage lang="en" />);
      fireEvent.click(tile('hypha-tokenomics'));
      expect(callTitles()).toEqual([]);
      fireEvent.click(
        within(widget('calls')).getByRole('button', { name: 'clearFilter' }),
      );
      expect(callTitles()).toHaveLength(2);
      expect(
        screen
          .getByTestId('home-space-filter-all')
          .getAttribute('aria-pressed'),
      ).toBe('true');
    });
  });

  describe('Waiting on you', () => {
    it('lists proposals and mentions, and nothing else', () => {
      mentions.list = [homeMention()];
      render(<HomeFeedPage lang="en" />);
      const waiting = widget('waiting-on-you');
      expect(
        within(waiting).getByRole('heading', { level: 2 }).textContent,
      ).toBe('waitingOnYouTitle:{"count":2}');
      expect(within(waiting).getAllByTestId('home-proposal-row')).toHaveLength(
        1,
      );
      expect(within(waiting).getAllByTestId('home-mention-row')).toHaveLength(
        1,
      );
      expect(within(waiting).queryByTestId('home-signal-row')).toBeNull();
      expect(waiting.textContent).not.toMatch(/pressing/i);
    });

    it('opens the proposal modal from a proposal row', () => {
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-proposal-modal')).toBeNull();
      fireEvent.click(screen.getByTestId('home-proposal-row'));
      expect(screen.getByTestId('home-proposal-modal').textContent).toBe(
        'seasonal-rewards',
      );
    });

    it('opens the chat drawer at the message from a mention row', () => {
      mentions.list = [homeMention()];
      render(<HomeFeedPage lang="en" />);
      fireEvent.click(screen.getByTestId('home-mention-row'));
      expect(mentions.opened).toEqual(['$mention-1']);
      expect(screen.queryByTestId('home-proposal-modal')).toBeNull();
    });

    it('removes a mention once it was answered, with the rest of Home as it was', () => {
      mentions.list = [homeMention()];
      const view = render(<HomeFeedPage lang="en" />);
      fireEvent.click(screen.getByTestId('home-mention-row'));
      panel.current = {
        open: true,
        mode: 'coherence',
        coherenceRoomId: '!core:hypha.earth',
      };
      mentions.list = [];
      view.rerender(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-mention-row')).toBeNull();
      expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
      expect(panel.current.open).toBe(true);
    });

    it.each<[MentionsStatus]>([['unavailable'], ['loading']])(
      'renders every widget while mentions are %s',
      (status) => {
        mentions.status = status;
        render(<HomeFeedPage lang="en" />);
        expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
        expect(sectionIds()).toEqual([
          'waiting-on-you',
          'my-adventures',
          'my-drafts',
          'relevant-signals',
          'my-wallet',
          'calls',
        ]);
        expect(screen.queryByTestId('home-mentions-unavailable') !== null).toBe(
          status === 'unavailable',
        );
      },
    );

    it('reads mentions only for a member with spaces', () => {
      render(<HomeFeedPage lang="en" />);
      expect(mentions.enabled.at(-1)).toBe(true);
    });
  });

  describe('My adventures', () => {
    it('counts the same on Home and on SEE ALL: active quests only, no proposed, paused or completed one', () => {
      gate.feed = homeFeed({
        quests: [
          homeQuest({ id: 411, name: 'Active led quest', role: 'lead' }),
          homeQuest({ id: 412, name: 'Active member quest', role: 'member' }),
          homeQuest({
            id: 413,
            name: 'Proposed quest',
            status: 'proposed',
            role: 'lead',
          }),
          homeQuest({
            id: 414,
            name: 'Completed quest',
            status: 'completed',
            role: 'lead',
          }),
          homeQuest({ id: 415, name: 'Paused quest', status: 'paused' }),
        ],
        milestones: [
          homeMilestone(),
          homeMilestone({ id: 512, name: 'Second milestone' }),
        ],
        tasks: [homeTask()],
      });
      const left = ['Proposed quest', 'Completed quest', 'Paused quest'];
      const questTitles = (root: HTMLElement) =>
        within(root)
          .getAllByTestId('home-quest-row')
          .map((row) => within(row).getByTestId('home-row-title').textContent);

      // Home: the widget's count, and its Quest, Milestone and Task tabs.
      const home = render(<HomeFeedPage lang="en" />);
      const adventures = widget('my-adventures');
      const onHome = {
        all: within(adventures).getByRole('heading', { level: 2 }).textContent,
        tabs: ['all', 'quest', 'milestone', 'task'].map(
          (key) =>
            within(adventures)
              .getByTestId(`home-adventures-filter-${key}`)
              .textContent?.match(/\((\d+)\)/)?.[1],
        ),
        quests: questTitles(adventures),
      };
      expect(onHome.all).toBe('myAdventuresTitle:{"count":5}');
      expect(onHome.tabs).toEqual(['5', '2', '2', '1']);
      expect(onHome.quests).toEqual([
        'Active led quest',
        'Active member quest',
      ]);
      for (const name of left) {
        expect(within(adventures).queryByText(name)).toBeNull();
      }
      home.unmount();

      // SEE ALL, from the same feed: the same numbers and the same quests.
      const all = render(<HomeAdventuresAll lang="en" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'adventuresPageTitle:{"count":5}',
      );
      expect(
        ['all', 'quests', 'milestones', 'tasks'].map(
          (key) =>
            screen
              .getByTestId(`home-adventures-kind-${key}`)
              .textContent?.match(/\((\d+)\)/)?.[1],
        ),
      ).toEqual(onHome.tabs);
      expect(questTitles(all.container)).toEqual(onHome.quests);
      for (const name of left) {
        expect(screen.queryByText(name)).toBeNull();
      }
      expect(all.container.textContent).not.toMatch(
        /statusProposed|statusCompleted|statusPaused/,
      );
    });

    it('is one list of clickable rows with no buttons or Open quest links', () => {
      gate.feed = homeFeed({
        quests: [homeQuest()],
        milestones: [homeMilestone()],
        tasks: [homeTask()],
      });
      render(<HomeFeedPage lang="en" />);
      const adventures = widget('my-adventures');
      expect(
        within(adventures).getByRole('heading', { level: 2 }).textContent,
      ).toBe('myAdventuresTitle:{"count":3}');
      expect(
        within(adventures).queryAllByRole('heading', { level: 3 }),
      ).toEqual([]);
      expect(within(adventures).queryAllByRole('button')).toEqual([]);
      expect(adventures.textContent).not.toMatch(
        /openQuest|viewQuest|openTask|markDone|updateProgress/,
      );
      const rows = within(adventures)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('data-testid'));
      expect(
        rows.map((row) => [
          row.getAttribute('data-testid'),
          row.getAttribute('href'),
        ]),
      ).toEqual([
        // Due 17 Nov, then two due 20 Nov: the milestone above its own task.
        ['home-quest-row', '/en/dho/hypha-platform/quests/quest/waiting-feed'],
        ['home-milestone-row', '/en/dho/hypha-energy/quests/quest/solar-pilot'],
        [
          'home-task-row',
          '/en/dho/hypha-energy/quests/quest/solar-pilot/tasks/meter-survey',
        ],
      ]);
      for (const row of rows) {
        expect(row.className).toContain('craft-card-interactive');
        expect(row.querySelector('a, button')).toBeNull();
      }
    });

    it('names each row a task, a milestone or a quest, with one date and a bar only where it counts', () => {
      gate.feed = homeFeed({
        quests: [homeQuest()],
        milestones: [homeMilestone()],
        tasks: [homeTask()],
      });
      render(<HomeFeedPage lang="en" />);
      const task = screen.getByTestId('home-task-row');
      const milestone = screen.getByTestId('home-milestone-row');
      const quest = screen.getByTestId('home-quest-row');
      expect(task.textContent).toContain('kindTask');
      expect(milestone.textContent).toContain('kindMilestone');
      expect(quest.textContent).toContain('kindQuest');
      for (const row of [task, milestone, quest]) {
        expect(within(row).getAllByTestId('home-adventure-date')).toHaveLength(
          1,
        );
        expect(row.textContent?.match(/questDue|questTarget/g)).toHaveLength(1);
      }
      expect(within(task).queryByRole('progressbar')).toBeNull();
      expect(
        within(milestone).getByRole('progressbar').getAttribute('aria-label'),
      ).toBe('milestoneTasksDone:{"done":1,"total":4}');
      expect(
        within(quest).getByRole('progressbar').getAttribute('aria-label'),
      ).toBe('milestoneProgress:{"current":2,"total":3}');
    });

    it('gives the quest, milestone and task pills a colour each, and leaves the other pills neutral', () => {
      gate.feed = homeFeed({
        quests: [homeQuest()],
        milestones: [homeMilestone()],
        tasks: [homeTask()],
      });
      render(<HomeFeedPage lang="en" />);
      const pill = (row: HTMLElement, text: string) =>
        within(row).getByText(text, { selector: 'span' });
      const kinds = [
        ['home-quest-row', 'kindQuest', 'quest', 'info'],
        ['home-milestone-row', 'kindMilestone', 'milestone', 'warning'],
        ['home-task-row', 'kindTask', 'task', 'success'],
      ] as const;
      for (const [testId, label, tone, scale] of kinds) {
        const row = screen.getByTestId(testId);
        const kind = pill(row, label);
        expect(kind.getAttribute('data-tone')).toBe(tone);
        expect(kind.className).toContain(`text-${scale}-11`);
        expect(kind.className).toContain(`border-${scale}-8/70`);
        // One coloured pill in a row: the kind. No other tone leaks in.
        expect(row.querySelectorAll('[data-tone]')).toHaveLength(1);
      }
      const quest = screen.getByTestId('home-quest-row');
      const role = pill(quest, 'roleLead');
      expect(role.getAttribute('data-tone')).toBeNull();
      expect(role.className).toContain('text-muted-foreground');
      expect(role.className).not.toMatch(/info|warning|success/);
    });

    it('puts a milestone above its tasks and a quest above its tasks when they share a date', () => {
      gate.feed = homeFeed({
        quests: [
          homeQuest({
            id: 441,
            slug: 'solar-pilot',
            name: 'Solar pilot',
            spaceSlug: 'hypha-energy',
            spaceTitle: 'Hypha Energy',
            targetDate: '2026-11-20',
            milestones: [],
          }),
        ],
        milestones: [homeMilestone({ id: 501, name: 'Pilot milestone' })],
        tasks: [
          homeTask({ id: 641, title: 'Task of the milestone' }),
          homeTask({
            id: 642,
            slug: 'other',
            title: 'Task of the quest only',
            milestoneId: 777,
          }),
          homeTask({
            id: 643,
            slug: 'elsewhere',
            title: 'Task of another quest',
            milestoneId: 778,
            questSlug: 'wind-pilot',
          }),
        ],
      });
      render(<HomeFeedPage lang="en" />);
      fireEvent.click(
        within(widget('my-adventures')).getByTestId('home-load-more'),
      );
      expect(titlesIn('my-adventures')).toEqual([
        'Solar pilot',
        'Pilot milestone',
        'Task of the milestone',
        'Task of the quest only',
        'Task of another quest',
      ]);
    });

    it('shows only active quests, with the LEAD or MEMBER pill and no status tag', () => {
      gate.feed = homeFeed({
        quests: [
          homeQuest({ id: 431, name: 'Active lead', role: 'lead' }),
          homeQuest({ id: 432, name: 'Paused quest', status: 'paused' }),
          homeQuest({ id: 433, name: 'Completed quest', status: 'completed' }),
          homeQuest({ id: 434, name: 'Active member', role: 'member' }),
        ],
      });
      render(<HomeFeedPage lang="en" />);
      const rows = screen.getAllByTestId('home-quest-row');
      expect(
        rows.map(
          (row) => within(row).getByTestId('home-row-title').textContent,
        ),
      ).toEqual(['Active lead', 'Active member']);
      expect(rows[0]?.textContent).toContain('roleLead');
      expect(rows[1]?.textContent).toContain('roleMember');
      for (const row of rows) {
        expect(row.textContent).not.toContain('statusActive');
      }
    });

    it('puts whatever is due soonest first, and what has no date last', () => {
      gate.feed = homeFeed({
        quests: [
          homeQuest({
            id: 421,
            name: 'Quest later',
            targetDate: '2026-12-20',
            milestones: [],
          }),
          homeQuest({
            id: 422,
            name: 'Quest undated',
            targetDate: null,
            milestones: [],
          }),
        ],
        milestones: [
          homeMilestone({
            id: 523,
            name: 'Milestone overdue',
            dueDate: '2026-11-01',
          }),
        ],
        tasks: [
          homeTask({
            id: 623,
            title: 'Task soon',
            milestoneDueDate: '2026-11-17',
          }),
          homeTask({ id: 622, title: 'Task undated', milestoneDueDate: null }),
        ],
      });
      render(<HomeFeedPage lang="en" />);
      expect(titlesIn('my-adventures')).toEqual([
        'Milestone overdue',
        'Task soon',
        'Quest later',
      ]);
      fireEvent.click(
        within(widget('my-adventures')).getByTestId('home-load-more'),
      );
      expect(titlesIn('my-adventures')).toEqual([
        'Milestone overdue',
        'Task soon',
        'Quest later',
        'Task undated',
        'Quest undated',
      ]);
    });

    it('shows one empty line, with no Browse quests and nothing marked as coming', () => {
      gate.feed = homeFeed({ quests: [], milestones: [], tasks: [] });
      render(<HomeFeedPage lang="en" />);
      const adventures = widget('my-adventures');
      expect(
        within(adventures).getByTestId('home-adventures-empty').textContent,
      ).toBe('adventuresEmpty');
      expect(screen.queryByTestId('home-coming-soon')).toBeNull();
      expect(
        within(adventures)
          .queryAllByRole('link')
          .map((link) => link.getAttribute('href')),
      ).toEqual(['/en/home/adventures']);
    });

    it('keeps the widget when another one is empty', () => {
      gate.feed = homeFeed({
        proposals: [],
        quests: [],
        milestones: [homeMilestone()],
        tasks: [],
      });
      resetHomeSignals({ signals: [] });
      render(<HomeFeedPage lang="en" />);
      expect(screen.getByTestId('home-nothing-waiting').textContent).toBe(
        'waitingEmpty',
      );
      expect(screen.getByTestId('home-signals-empty')).toBeTruthy();
      expect(screen.getAllByTestId('home-milestone-row')).toHaveLength(1);
    });
  });

  describe('My drafts', () => {
    const after = (list: readonly string[] | null, key: string) =>
      list?.[list.indexOf(key) + 1];
    const draftRows = () =>
      within(widget('my-drafts')).queryAllByTestId('home-draft-row');

    it('sits directly after My adventures on a desktop, in the main column', () => {
      render(<HomeFeedPage lang="en" />);
      expect(columns()).toBe('two');
      expect(after(widgetsIn('home-main-column'), 'my-adventures')).toBe(
        'my-drafts',
      );
      expect(widget('my-drafts').getAttribute('data-home-slot')).toBe('main');
      expect(after(sectionIds(), 'my-adventures')).toBe('my-drafts');
    });

    it('sits directly after My adventures on a phone', () => {
      onPhone();
      render(<HomeFeedPage lang="en" />);
      expect(columns()).toBe('one');
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
      ]);
    });

    it('follows My adventures in a layout saved before it existed, on a desktop and on a phone', () => {
      const saved: HomeLayoutInput = {
        order: [
          'relevant-signals',
          'my-adventures',
          'waiting-on-you',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
        hidden: [],
        rail: ['my-adventures', 'calls'],
        hiddenMobile: ['calls'],
      };
      setLayout(saved);
      render(<HomeFeedPage lang="en" />);
      // My adventures is in the rail: My drafts is right under it there.
      expect(widgetsIn('home-rail-column')).toEqual([
        'my-adventures',
        'my-drafts',
        'calls',
      ]);
      expect(widgetsIn('home-main-column')).toEqual([
        'relevant-signals',
        'waiting-on-you',
        'my-wallet',
        'across-the-platform',
      ]);
      cleanup();

      onPhone();
      setLayout(saved);
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'relevant-signals',
        'my-adventures',
        'my-drafts',
        'waiting-on-you',
        'my-wallet',
        'across-the-platform',
      ]);
    });

    it("lists the person's quest drafts and proposal drafts, each a link to its own create form", () => {
      resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
      render(<HomeFeedPage lang="en" />);
      expect(document.getElementById('my-drafts')?.textContent).toBe(
        'myDraftsTitle:{"count":2}',
      );
      expect(titlesIn('my-drafts')).toEqual([
        'Pay the hosting invoice',
        'Map the watershed',
      ]);
      expect(draftRows().map((row) => row.getAttribute('href'))).toEqual([
        '/en/dho/hypha-energy/agreements/create/pay-for-expenses?draft=77',
        '/en/dho/hypha-platform/quests/new?draft=41',
      ]);
      // Asked in the language of the page, so each address opens in it.
      expect(homeDrafts.asked.at(-1)).toBe('en');
    });

    it('says so in one line when there are no drafts', () => {
      render(<HomeFeedPage lang="en" />);
      const empty = within(widget('my-drafts')).getByTestId(
        'home-drafts-empty',
      );
      expect(empty.textContent).toBe('draftsEmpty');
      expect(draftRows()).toEqual([]);
    });

    it('narrows to the chosen space, and clears the filter from its empty state', () => {
      gate.feed = homeFeed({
        spaces: [
          homeSpace(),
          homeSpace({ id: 502, slug: 'hypha-energy', title: 'Hypha Energy' }),
          homeSpace({ id: 503, slug: 'hypha-tokenomics', title: 'Tokenomics' }),
        ],
      });
      resetHomeDrafts({ drafts: [homeProposalDraft(), homeQuestDraft()] });
      render(<HomeFeedPage lang="en" />);
      const tile = (slug: string) =>
        screen
          .getAllByTestId('home-space-tile')
          .find((item) => item.getAttribute('data-space') === slug)!;

      expect(homeDrafts.askedSpaces.at(-1)).toEqual([]);

      fireEvent.click(tile('hypha-energy'));
      // My drafts asks the server for the chosen space.
      expect(homeDrafts.askedSpaces.at(-1)).toEqual(['hypha-energy']);
      expect(titlesIn('my-drafts')).toEqual(['Pay the hosting invoice']);
      expect(document.getElementById('my-drafts')?.textContent).toBe(
        'myDraftsTitle:{"count":1}',
      );

      fireEvent.click(tile('hypha-energy'));
      fireEvent.click(tile('hypha-tokenomics'));
      expect(homeDrafts.askedSpaces.at(-1)).toEqual(['hypha-tokenomics']);
      expect(titlesIn('my-drafts')).toEqual([]);
      expect(
        within(widget('my-drafts')).getByTestId('home-drafts-empty')
          .textContent,
      ).toContain('draftsEmptyFiltered');
      fireEvent.click(
        within(widget('my-drafts')).getByRole('button', {
          name: 'clearFilter',
        }),
      );
      expect(titlesIn('my-drafts')).toHaveLength(2);
      expect(homeDrafts.askedSpaces.at(-1)).toEqual([]);
    });

    it('stays off, and asks for nothing, for a person who hid it', () => {
      setLayout({
        order: null,
        hidden: ['my-drafts'],
        rail: null,
        hiddenMobile: [],
      });
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-my-drafts')).toBeNull();
      expect(after(widgetsIn('home-main-column'), 'my-adventures')).toBe(
        'relevant-signals',
      );
      expect(homeDrafts.asked).toEqual([]);
    });

    it('keeps every other widget when the drafts cannot be read', () => {
      resetHomeDrafts({ error: new Error('drafts down') });
      render(<HomeFeedPage lang="en" />);
      expect(
        within(widget('my-drafts')).getByRole('alert').textContent,
      ).toContain('couldNotLoad:{"section":"sectionDrafts"}');
      expect(sectionIds()).toHaveLength(6);
      expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
      expect(titlesIn('my-adventures').length).toBeGreaterThan(0);
    });
  });

  describe('Latest signals', () => {
    const sortTabs = () =>
      within(widget('relevant-signals')).getByTestId('home-signals-sort');
    const chosenSort = () =>
      sortTabs().closest('[data-value]')?.getAttribute('data-value');
    const page = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        homeSignal({
          id: index + 1,
          slug: `s-${index + 1}`,
          title: `Signal ${index + 1}`,
        }),
      );

    it('has no count in the heading, and counts every signal in the footer', () => {
      // The server counted 258; the first page holds 20 of them.
      resetHomeSignals({ signals: page(20), total: 258 });
      render(<HomeFeedPage lang="en" />);
      const signals = widget('relevant-signals');
      expect(
        within(signals).getByRole('heading', { level: 2 }).textContent,
      ).toBe('relevantSignalsTitle');
      expect(
        within(signals).getByTestId('home-load-more-count').textContent,
      ).toBe('showingCount:{"shown":2,"total":258}');
    });

    it('opens on latest activity and lists the signals in the order the server gave', () => {
      resetHomeSignals({ signals: page(3) });
      render(<HomeFeedPage lang="en" />);
      const signals = widget('relevant-signals');
      expect(
        within(sortTabs())
          .getAllByRole('tab')
          .map((tab) => tab.textContent),
      ).toEqual(['signalsSortActivity', 'signalsSortNewest']);
      expect(chosenSort()).toBe('activity');
      expect(homeSignals.asked.at(-1)).toEqual({
        sort: 'activity',
        spaces: [],
      });
      fireEvent.click(within(signals).getByTestId('home-load-more'));
      expect(titlesIn('relevant-signals')).toEqual([
        'Signal 1',
        'Signal 2',
        'Signal 3',
      ]);
    });

    it('asks for the newest raised on the switch, and remembers the choice', () => {
      render(<HomeFeedPage lang="en" />);
      const signals = widget('relevant-signals');
      fireEvent.click(within(signals).getByTestId('home-signals-sort-newest'));
      expect(chosenSort()).toBe('newest');
      expect(homeSignals.asked.at(-1)?.sort).toBe('newest');
      // The SEE ALL page reads the same stored choice.
      expect(window.sessionStorage.getItem('hypha.home.signal-sort')).toBe(
        'newest',
      );
    });

    it('starts on the order chosen earlier in this tab, on SEE ALL for one', () => {
      window.sessionStorage.setItem('hypha.home.signal-sort', 'newest');
      render(<HomeFeedPage lang="en" />);
      expect(chosenSort()).toBe('newest');
      expect(homeSignals.asked.at(-1)?.sort).toBe('newest');
    });

    it('reaches past the first page: LOAD MORE asks the server for the next one', () => {
      resetHomeSignals({ signals: page(20), total: 130 });
      render(<HomeFeedPage lang="en" />);
      const signals = widget('relevant-signals');
      const more = () => within(signals).getByTestId('home-load-more');
      fireEvent.click(more());
      expect(titlesIn('relevant-signals')).toHaveLength(12);
      expect(homeSignals.loadedMore).toBe(0);
      fireEvent.click(more());
      expect(titlesIn('relevant-signals')).toHaveLength(20);
      expect(homeSignals.loadedMore).toBe(1);
      expect(
        within(signals).getByTestId('home-load-more-count').textContent,
      ).toBe('showingCount:{"shown":20,"total":130}');
    });

    it('keeps the order when the space filter narrows the list', () => {
      gate.feed = homeFeed({
        spaces: [
          homeSpace(),
          homeSpace({ id: 2, slug: 'hypha-energy', title: 'Hypha Energy' }),
        ],
      });
      render(<HomeFeedPage lang="en" />);
      fireEvent.click(
        within(widget('relevant-signals')).getByTestId(
          'home-signals-sort-newest',
        ),
      );
      fireEvent.click(
        screen
          .getAllByTestId('home-space-tile')
          .find((item) => item.getAttribute('data-space') === 'hypha-energy')!,
      );
      expect(homeSignals.asked.at(-1)).toEqual({
        sort: 'newest',
        spaces: ['hypha-energy'],
      });
    });

    it('keeps the rest of Home when the signals fail to load', () => {
      resetHomeSignals({ signals: [], error: new Error('boom') });
      render(<HomeFeedPage lang="en" />);
      const signals = widget('relevant-signals');
      expect(within(signals).getByRole('alert').textContent).toContain(
        'couldNotLoad:{"section":"sectionSignals"}',
      );
      fireEvent.click(
        within(within(signals).getByRole('alert')).getByRole('button'),
      );
      expect(homeSignals.refreshed).toBe(1);
      expect(titlesIn('waiting-on-you')).toHaveLength(1);
      expect(titlesIn('my-adventures').length).toBeGreaterThan(0);
      expect(
        within(widget('my-wallet')).getAllByTestId('home-wallet-row'),
      ).toHaveLength(4);
    });

    it('does not ask for signals while the widget is hidden', () => {
      setLayout({ ...ALTERNATE, hidden: ['relevant-signals'] });
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-relevant-signals')).toBeNull();
      expect(homeSignals.asked).toEqual([]);
    });
  });

  describe('Calls', () => {
    it("lists this week's calls, today first, without the ones that ended", () => {
      gate.feed = homeFeed({
        calls: [
          homeCall({
            id: 'wednesday',
            title: 'Wednesday sync',
            startsAt: '2026-11-18T09:00:00.000Z',
            endsAt: '2026-11-18T10:00:00.000Z',
          }),
          homeCall({
            id: 'ended-today',
            title: 'Ended this morning',
            startsAt: '2026-11-15T09:00:00.000Z',
            endsAt: '2026-11-15T10:00:00.000Z',
          }),
          homeCall({
            id: 'tonight',
            title: 'Tonight call',
            startsAt: '2026-11-15T19:00:00.000Z',
            endsAt: '2026-11-15T20:00:00.000Z',
          }),
        ],
      });
      render(<HomeFeedPage lang="en" />);
      expect(document.getElementById('calls')?.textContent).toContain(
        'callsTitle:{"count":2}',
      );
      expect(
        screen
          .getAllByTestId('home-call-row')
          .map((row) => row.querySelector('p')?.textContent),
      ).toEqual(['Tonight call', 'Wednesday sync']);
    });
  });

  describe('My wallet', () => {
    it("shows the signed-in person's balances, HYPHA with what it is worth", () => {
      render(<HomeFeedPage lang="en" />);
      const rows = within(widget('my-wallet')).getAllByTestId(
        'home-wallet-row',
      );
      expect(rows.map((row) => row.getAttribute('data-symbol'))).toEqual([
        'USDC',
        'EURC',
        'ETH',
        'HYPHA',
      ]);
      const hypha = within(rows[3]!);
      expect(hypha.getByTestId('home-wallet-balance').textContent).toBe(
        '1,200.00',
      );
      expect(hypha.getByTestId('home-wallet-worth').textContent).toBe(
        '$300.00',
      );
      // Asked for the person Home belongs to, and for nobody else.
      expect(
        new Set(homeWallet.asked.map((asked) => asked.personSlug)),
      ).toEqual(new Set(['vlad']));
    });

    it('sits above Calls in a layout saved before it existed, with the saved widgets as they were', () => {
      setLayout({
        order: [
          'relevant-signals',
          'waiting-on-you',
          'my-adventures',
          'across-the-platform',
          'calls',
        ],
        hidden: ['my-adventures'],
        rail: ['calls', 'across-the-platform'],
        hiddenMobile: [],
      });
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'relevant-signals',
        'waiting-on-you',
        'my-drafts',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual([
        'across-the-platform',
        'my-wallet',
        'calls',
      ]);
    });

    it('stays off for a person who hid it', () => {
      setLayout({
        order: null,
        hidden: ['my-wallet'],
        rail: null,
        hiddenMobile: [],
      });
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-my-wallet')).toBeNull();
      expect(widgetsIn('home-rail-column')).toEqual([
        'calls',
        'across-the-platform',
      ]);
      // A hidden widget asks for nothing.
      expect(homeWallet.asked).toEqual([]);
    });

    it('keeps every other widget when the wallet cannot be read', () => {
      resetHomeWallet({ assets: [], error: new Error('rpc down') });
      render(<HomeFeedPage lang="en" />);
      expect(
        within(widget('my-wallet')).getByRole('alert').textContent,
      ).toContain('couldNotLoad:{"section":"sectionWallet"}');
      expect(sectionIds()).toEqual([
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
      ]);
      expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
      expect(
        within(widget('calls')).getAllByTestId('home-call-row'),
      ).toHaveLength(1);
      expect(within(widget('calls')).queryByRole('alert')).toBeNull();
    });

    it('keeps every other widget while the wallet is loading', () => {
      resetHomeWallet({ assets: [], isLoading: true });
      render(<HomeFeedPage lang="en" />);
      expect(
        within(widget('my-wallet')).getByTestId('home-wallet-loading'),
      ).toBeTruthy();
      expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
      expect(
        within(widget('calls')).getAllByTestId('home-call-row'),
      ).toHaveLength(1);
    });
  });

  describe('Across the platform', () => {
    it('is not on Home until the person turns it on, whatever the feed holds', () => {
      gate.feed = homeFeed({
        acrossPlatform: [homePlatformCall(), homePlatformSignal()],
      });
      render(<HomeFeedPage lang="en" />);
      expect(
        screen.queryByTestId('home-widget-across-the-platform'),
      ).toBeNull();
      expect(sectionIds()).not.toContain('across-the-platform');
      expect(screen.queryAllByTestId('home-platform-row')).toEqual([]);
    });

    it('lists what the feed says is public, each row a link', () => {
      setLayout(
        PLATFORM_ON,
        homeFeed({
          acrossPlatform: [homePlatformCall(), homePlatformSignal()],
        }),
      );
      render(<HomeFeedPage lang="en" />);
      const rows = within(widget('across-the-platform')).getAllByTestId(
        'home-platform-row',
      );
      expect(rows.map((row) => row.getAttribute('href'))).toEqual([
        '/en/dho/hypha-collective/calendar',
        '/en/dho/seeds-migration/signals/seeds-migration',
      ]);
      expect(rows[0]?.textContent).toContain('platformOpenCall');
      expect(rows[1]?.textContent).toContain('platformSignal');
    });

    it('shows its empty state on a feed without the list', () => {
      setLayout(PLATFORM_ON);
      expect(gate.feed?.acrossPlatform).toBeUndefined();
      render(<HomeFeedPage lang="en" />);
      expect(
        within(widget('across-the-platform')).getByTestId(
          'home-platform-empty',
        ),
      ).toBeTruthy();
    });

    it('keeps the widget with a retry when only its read failed', () => {
      setLayout(PLATFORM_ON, homeFeed({ failed: ['platform'] }));
      render(<HomeFeedPage lang="en" />);
      expect(
        within(widget('across-the-platform')).getByRole('alert').textContent,
      ).toContain('couldNotLoad:{"section":"sectionPlatform"}');
      expect(screen.getAllByTestId('home-proposal-row')).toHaveLength(1);
    });
  });

  it('shows the production greeting mark and sensing row from feed.connections', async () => {
    gate.feed = homeFeed({
      connections: [
        {
          id: 21,
          slug: 'ada',
          name: 'Ada',
          surname: 'Lovelace',
          nickname: null,
          avatarUrl: null,
          sharedSpaceCount: 2,
        },
        {
          id: 22,
          slug: 'grace',
          name: 'Grace',
          surname: 'Hopper',
          nickname: null,
          avatarUrl: null,
          sharedSpaceCount: 1,
        },
      ],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByTestId('home-greeting-mark')).toBeTruthy();
    expect(screen.getByTestId('member-home-mark')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId('sensing-row')).toBeTruthy();
    });
    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('Grace')).toBeTruthy();
  });

  it('marks My adventures, Latest signals, My wallet and Calls with the nav icons', () => {
    setLayout(PLATFORM_ON);
    render(<HomeFeedPage lang="en" />);
    const header = (id: string) => document.getElementById(id)!.closest('h2')!;
    expect(
      within(header('my-adventures')).getByTestId('section-icon-quests'),
    ).toBeTruthy();
    expect(
      within(header('relevant-signals')).getByTestId('section-icon-coherence'),
    ).toBeTruthy();
    expect(
      within(header('my-wallet')).getByTestId('section-icon-wallet'),
    ).toBeTruthy();
    expect(
      within(header('calls')).getByTestId('section-icon-calendar'),
    ).toBeTruthy();
    expect(
      header('across-the-platform').querySelector('svg.lucide-globe'),
    ).not.toBeNull();
  });

  it('ignores a malformed hash and opens old section links on their widget', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this.id);
    };
    window.history.replaceState(null, '', '#%E0');
    render(<HomeFeedPage lang="en" />);
    expect(sectionIds()).toContain('my-adventures');
    cleanup();

    const renamed: Array<[string, string]> = [
      ['my-quests', 'my-adventures'],
      ['calls-today', 'calls'],
      ['calls-this-week', 'calls'],
      ['new-signals', 'relevant-signals'],
      ['proposals', 'waiting-on-you'],
      ['across-the-platform', 'across-the-platform'],
    ];
    // Across the platform is reached only where it is on.
    setLayout(PLATFORM_ON);
    for (const [hash, id] of renamed) {
      scrolled.length = 0;
      window.history.replaceState(null, '', `#${hash}`);
      render(<HomeFeedPage lang="en" />);
      await waitFor(() => expect(scrolled).toEqual([id]));
      cleanup();
    }
  });

  describe('a person in no space', () => {
    const newcomer = () =>
      homeFeed({
        spaces: [],
        proposals: [],
        calls: [],
        quests: [],
        milestones: [],
        tasks: [],
        chatSpaceSlug: null,
      });

    beforeEach(() => {
      gate.feed = newcomer();
      resetHomeSignals({ signals: [] });
      resetHomeDrafts({ drafts: [] });
    });

    it('gets the regular Home at once: the same greeting and every widget', () => {
      render(<HomeFeedPage lang="en" />);
      // The greeting every member gets, not "Welcome to Hypha".
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'greetingAfternoon:{"name":"Vlad"}',
      );
      expect(columns()).toBe('two');
      expect(widgetsIn('home-main-column')).toEqual([
        'spaces-for-you',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ]);
      expect(widgetsIn('home-rail-column')).toEqual(['my-wallet', 'calls']);
    });

    it('shows each widget with its one-line explanation and its own empty state', () => {
      render(<HomeFeedPage lang="en" />);
      const says = (key: string) => widget(key).textContent ?? '';
      expect(says('waiting-on-you')).toContain('waitingSubtitle');
      expect(says('waiting-on-you')).toContain('waitingEmpty');
      expect(says('my-adventures')).toContain('adventuresSubtitle');
      expect(
        within(widget('my-adventures')).getByTestId('home-adventures-empty')
          .textContent,
      ).toBe('adventuresEmpty');
      // The My drafts explanation Vlad asked for stays.
      expect(says('my-drafts')).toContain('draftsSubtitle');
      expect(
        within(widget('my-drafts')).getByTestId('home-drafts-empty')
          .textContent,
      ).toBe('draftsEmpty');
      expect(says('relevant-signals')).toContain('relevantSignalsSubtitle');
      expect(says('relevant-signals')).toContain('signalsEmpty');
      expect(says('calls')).toContain('callsSubtitle');
      expect(says('calls')).toContain('callsWidgetEmpty');
      expect(says('spaces-for-you')).toContain('spacesSubtitle');
      expect(says('my-wallet')).toContain('walletSubtitle');
    });

    it('has the empty wallet, with Open wallet once, in the header, and no error', () => {
      // What the server answers for a wallet that holds nothing yet: the
      // tokens, each at zero.
      resetHomeWallet({
        assets: [
          homeWalletAsset('HYPHA', 0, 0.25),
          homeWalletAsset('USDC', 0, 1),
          homeWalletAsset('EURC', 0, 1.1),
          homeWalletAsset('WETH', 0, 3000),
        ],
      });
      render(<HomeFeedPage lang="en" />);
      const empty = within(widget('my-wallet')).getByTestId(
        'home-wallet-empty',
      );
      expect(empty.textContent).toBe('walletEmpty');
      expect(within(empty).queryByRole('link')).toBeNull();
      expect(
        within(widget('my-wallet'))
          .getAllByRole('link', { name: /walletOpen/ })
          .map((link) => link.getAttribute('href')),
      ).toEqual(['/en/my-wallet']);
      expect(within(widget('my-wallet')).queryByRole('alert')).toBeNull();
    });

    it('has Across the platform with its explanation and empty state once it is turned on', () => {
      setLayout(PLATFORM_ON, newcomer());
      render(<HomeFeedPage lang="en" />);
      const says = (key: string) => widget(key).textContent ?? '';
      expect(says('across-the-platform')).toContain('platformSubtitle');
      expect(says('across-the-platform')).toContain('platformEmpty');
    });

    it('has no getting-started cards, no Quests for you and nothing marked as coming', () => {
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryAllByTestId('home-getting-started-step')).toEqual([]);
      expect(screen.queryByTestId('home-coming-soon')).toBeNull();
      expect(sectionIds()).not.toContain('quests-for-you');
      const page = document.body.textContent ?? '';
      for (const gone of [
        'newUserGreeting',
        'gettingStarted',
        'stepProfileTitle',
        'stepSpaceTitle',
        'stepQuestsTitle',
        'questsForYou',
        'questsComingSoonTitle',
        'comingSoon',
        'ComingSoon',
      ]) {
        expect(page).not.toContain(gone);
      }
    });

    it('is suggested the three spaces, in order, under Featured spaces', () => {
      render(<HomeFeedPage lang="en" />);
      const spaces = widget('spaces-for-you');
      expect(
        within(spaces).getByRole('heading', { level: 2 }).textContent,
      ).toBe('spacesForYou:{"count":3}');
      expect(
        within(spaces)
          .getAllByRole('heading', { level: 3 })
          .map((title) => title.textContent),
      ).toEqual(['Hypha Platform', 'Hypha Energy', 'Hypha Flywheel']);
    });

    it('has no space filter, and can customize Home', () => {
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-space-filter')).toBeNull();
      expect(screen.getByTestId('home-customize-open')).toBeTruthy();
    });

    it('has its mentions read, like every member', () => {
      render(<HomeFeedPage lang="en" />);
      expect(mentions.enabled.length).toBeGreaterThan(0);
      expect(mentions.enabled.every(Boolean)).toBe(true);
    });
  });

  describe('Featured spaces', () => {
    const joined = (...slugs: string[]) =>
      homeFeed({
        spaces: slugs.map((slug, index) =>
          homeSpace({ id: 900 + index, slug, title: slug }),
        ),
      });
    /** A person who is in no space yet. */
    const inNoSpace = () => joined();
    const suggested = () =>
      within(widget('spaces-for-you'))
        .getAllByRole('heading', { level: 3 })
        .map((title) => title.textContent);
    const MEMBER_MAIN_COLUMN = [
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
    ];

    it('is the first widget of Home for a person in no space, above Waiting on you, with its subtitle and SEE ALL to the network', () => {
      gate.feed = inNoSpace();
      render(<HomeFeedPage lang="en" />);
      expect(sectionIds().slice(0, 2)).toEqual([
        'spaces-for-you',
        'waiting-on-you',
      ]);
      expect(widgetsIn('home-main-column')).toEqual([
        'spaces-for-you',
        ...MEMBER_MAIN_COLUMN,
      ]);
      const spaces = widget('spaces-for-you');
      expect(spaces.getAttribute('data-home-slot')).toBe('main');
      expect(spaces.textContent).toContain('spacesSubtitle');
      expect(
        within(spaces)
          .getByRole('link', { name: /seeAll/ })
          .getAttribute('href'),
      ).toBe('/en/network');
    });

    it('is first on a phone too', () => {
      onPhone();
      gate.feed = inNoSpace();
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')?.slice(0, 2)).toEqual([
        'spaces-for-you',
        'waiting-on-you',
      ]);
    });

    it('suggests all three to a person in no space', () => {
      gate.feed = inNoSpace();
      render(<HomeFeedPage lang="en" />);
      expect(suggested()).toEqual([
        'Hypha Platform',
        'Hypha Energy',
        'Hypha Flywheel',
      ]);
      expect(
        within(widget('spaces-for-you')).getByRole('heading', { level: 2 })
          .textContent,
      ).toBe('spacesForYou:{"count":3}');
    });

    it.each<[string, string[]]>([
      ['one space that is not one of the three', ['vault-test']],
      ['other spaces only', ['vault-test', 'space-q']],
      ['one of the three', ['hypha-platform']],
      ['another of the three', ['hypha-energy']],
      [
        'two of the three and another space',
        ['hypha-flywheel', 'space-q', 'hypha-energy'],
      ],
      [
        'all three',
        ['hypha-flywheel', 'space-q', 'hypha-platform', 'hypha-energy'],
      ],
    ])(
      'is not on Home, and is not asked for, for a member of %s',
      (_case, slugs) => {
        gate.feed = joined(...slugs);
        render(<HomeFeedPage lang="en" />);
        expect(screen.queryByTestId('home-widget-spaces-for-you')).toBeNull();
        expect(sectionIds()).not.toContain('spaces-for-you');
        expect(homeSuggestions.asked).toEqual([]);
        // The other widgets keep their columns.
        expect(widgetsIn('home-main-column')).toEqual(MEMBER_MAIN_COLUMN);
        expect(widgetsIn('home-rail-column')).toEqual(['my-wallet', 'calls']);
      },
    );

    it('leaves Home as soon as the person joins a space, any space', () => {
      gate.feed = inNoSpace();
      const view = render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')?.[0]).toBe('spaces-for-you');

      // They join one space, and not one of the three.
      gate.feed = joined('vault-test');
      view.rerender(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-spaces-for-you')).toBeNull();
      expect(widgetsIn('home-main-column')).toEqual(MEMBER_MAIN_COLUMN);
    });

    it('is not on Home right after joining, whatever the answer on hand still lists', () => {
      // Right after joining: the member's spaces are newer than the answer.
      gate.feed = joined('hypha-energy');
      resetHomeSuggestions({ spaces: homeSuggestedSpaces() });
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-spaces-for-you')).toBeNull();
      expect(screen.queryAllByTestId('home-suggested-space')).toEqual([]);
    });

    it('is not on Home for a member, wherever their saved layout has it', () => {
      setLayout(
        {
          order: null,
          hidden: [],
          rail: ['spaces-for-you'],
          hiddenMobile: [],
        },
        joined('vault-test'),
      );
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-spaces-for-you')).toBeNull();
      // The rail it was alone in is gone with it.
      expect(screen.queryByTestId('home-rail-column')).toBeNull();
    });

    it('does not count as a widget that is on, for a member who hid the rest', () => {
      gate.feed = {
        ...joined('vault-test'),
        homeLayout: {
          order: null,
          hidden: [
            'waiting-on-you',
            'my-adventures',
            'my-drafts',
            'relevant-signals',
            'my-wallet',
            'calls',
            'across-the-platform',
          ],
          rail: null,
          hiddenMobile: [],
        },
      };
      render(<HomeFeedPage lang="en" />);
      expect(screen.getByTestId('home-all-hidden')).toBeTruthy();
      expect(screen.queryByTestId('home-main-column')).toBeNull();
    });

    it('is where the saved layout of a person in no space has it, and opens the column in a layout saved before it existed', () => {
      // Saved with Featured spaces third.
      setLayout(
        {
          order: [
            'waiting-on-you',
            'my-adventures',
            'spaces-for-you',
            'my-drafts',
            'relevant-signals',
            'my-wallet',
            'calls',
            'across-the-platform',
          ],
          hidden: ['across-the-platform'],
          rail: ['my-wallet', 'calls', 'across-the-platform'],
          hiddenMobile: [],
        },
        inNoSpace(),
      );
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'waiting-on-you',
        'my-adventures',
        'spaces-for-you',
        'my-drafts',
        'relevant-signals',
      ]);
      cleanup();

      // Saved before Featured spaces existed.
      setLayout(ALTERNATE, inNoSpace());
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-main-column')).toEqual([
        'spaces-for-you',
        'my-adventures',
        'my-drafts',
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
    });

    it('moves to the rail and can be hidden, like any widget, for a person in no space', () => {
      setLayout(
        {
          order: null,
          hidden: [],
          rail: ['spaces-for-you'],
          hiddenMobile: [],
        },
        inNoSpace(),
      );
      render(<HomeFeedPage lang="en" />);
      expect(widgetsIn('home-rail-column')).toEqual(['spaces-for-you']);
      expect(widget('spaces-for-you').getAttribute('data-home-slot')).toBe(
        'rail',
      );
      cleanup();
      setLayout(
        {
          order: null,
          hidden: ['spaces-for-you'],
          rail: null,
          hiddenMobile: [],
        },
        inNoSpace(),
      );
      render(<HomeFeedPage lang="en" />);
      expect(screen.queryByTestId('home-widget-spaces-for-you')).toBeNull();
    });
  });

  it('hands a signed-out visitor to the gate instead of Home', () => {
    gate.phase = 'signed-out';
    gate.feed = null;
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByTestId('home-gate').textContent).toBe('signed-out');
    expect(screen.queryByTestId('home-shell')).toBeNull();
  });
});
