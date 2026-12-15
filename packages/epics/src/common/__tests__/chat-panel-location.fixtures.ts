/**
 * What the chat side panel knows about the page it is on, for each kind of
 * main-app address. Shared by the characterization test (the panel's own
 * reading of the address) and the location contract test, so both prove the
 * same table.
 */
export type ChatPanelPageFacts = {
  locale: string;
  /** The Space the chat panel shows (`''` when none). */
  routeSpaceSlug: string;
  /** The Space a Context section or a quest draft must belong to. */
  contextSpaceSlug: string;
  /** The member's Messages page (or its earlier `connections` address). */
  isConnectionsPage: boolean;
  /** Home, Messages, Wallet, My Spaces and Network: the shared network room. */
  onNetworkShell: boolean;
  /** The Network page itself. */
  onNetworkPage: boolean;
  /** A signal's own page. */
  signalPageSlug: string | null;
  /** The Space's coherence board (signal pages included). */
  onCoherenceBoard: boolean;
};

export type ChatPanelLinkFacts = {
  /** Overview of the route Space, or null when there is none. */
  spaceOverview: string | null;
  /** Signal `sig-1` of the route Space, or null when there is none. */
  signal: string | null;
  /** Copied link of message `$evt` in room `!room` (no origin). */
  messageLink: string | null;
  /** The same message inside signal `sig-1`'s thread (no origin). */
  signalMessageLink: string | null;
};

export type ChatPanelLocationCase = {
  name: string;
  pathname: string;
  paramId?: string | null;
  page: ChatPanelPageFacts;
  links: ChatPanelLinkFacts;
};

const noSpaceLinks: ChatPanelLinkFacts = {
  spaceOverview: null,
  signal: null,
  messageLink: null,
  signalMessageLink: null,
};

const memberShell = (
  locale: string,
): Omit<ChatPanelPageFacts, 'isConnectionsPage' | 'onNetworkPage'> => ({
  locale,
  routeSpaceSlug: '',
  contextSpaceSlug: '',
  onNetworkShell: true,
  signalPageSlug: null,
  onCoherenceBoard: false,
});

const spaceLinks = (locale: string, slug: string): ChatPanelLinkFacts => ({
  spaceOverview: `/${locale}/dho/${slug}/overview`,
  signal: `/${locale}/dho/${slug}/coherence/signal/sig-1`,
  messageLink: `/${locale}/dho/${slug}?msg=%24evt`,
  signalMessageLink: `/${locale}/dho/${slug}/coherence/signal/sig-1?msg=%24evt`,
});

const spacePage = (
  locale: string,
  slug: string,
  extra: Partial<ChatPanelPageFacts> = {},
): ChatPanelPageFacts => ({
  locale,
  routeSpaceSlug: slug,
  contextSpaceSlug: slug,
  isConnectionsPage: false,
  onNetworkShell: false,
  onNetworkPage: false,
  signalPageSlug: null,
  onCoherenceBoard: false,
  ...extra,
});

export const CHAT_PANEL_LOCATION_CASES: ChatPanelLocationCase[] = [
  {
    name: 'Space overview',
    pathname: '/en/dho/alpha/overview',
    paramId: 'alpha',
    page: spacePage('en', 'alpha'),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Space Messages',
    pathname: '/en/dho/alpha/messages',
    paramId: 'alpha',
    page: spacePage('en', 'alpha'),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Space root, no tab',
    pathname: '/en/dho/alpha',
    paramId: 'alpha',
    page: spacePage('en', 'alpha'),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Space coherence board',
    pathname: '/en/dho/alpha/coherence',
    paramId: 'alpha',
    page: spacePage('en', 'alpha', { onCoherenceBoard: true }),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Signal page',
    pathname: '/en/dho/alpha/coherence/signal/sig-1',
    paramId: 'alpha',
    page: spacePage('en', 'alpha', {
      onCoherenceBoard: true,
      signalPageSlug: 'sig-1',
    }),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Signal page, encoded slug',
    pathname: '/en/dho/alpha/coherence/signal/a%20b',
    paramId: 'alpha',
    page: spacePage('en', 'alpha', {
      onCoherenceBoard: true,
      signalPageSlug: 'a b',
    }),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Space whose slug starts with "coherence"',
    pathname: '/de/dho/coherence-team/members',
    paramId: 'coherence-team',
    page: spacePage('de', 'coherence-team'),
    links: spaceLinks('de', 'coherence-team'),
  },
  {
    name: 'Space named "network"',
    pathname: '/en/dho/network/overview',
    paramId: 'network',
    page: spacePage('en', 'network'),
    links: spaceLinks('en', 'network'),
  },
  {
    name: 'Space page with no params yet',
    pathname: '/en/dho/alpha/agreements',
    paramId: null,
    page: spacePage('en', 'alpha'),
    links: spaceLinks('en', 'alpha'),
  },
  {
    name: 'Messages',
    pathname: '/en/messages',
    page: {
      ...memberShell('en'),
      isConnectionsPage: true,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Messages, archived',
    pathname: '/en/messages/archived',
    page: {
      ...memberShell('en'),
      isConnectionsPage: true,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Connections (earlier address)',
    pathname: '/fr/connections',
    page: {
      ...memberShell('fr'),
      isConnectionsPage: true,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Network',
    pathname: '/en/network',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: true,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Network section, stale Space param',
    pathname: '/en/network/map',
    paramId: 'alpha',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: true,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Home',
    pathname: '/en/home',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Home (earlier address)',
    pathname: '/en/my-dashboard',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'My wallet',
    pathname: '/en/my-wallet',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'My spaces',
    pathname: '/en/my-spaces',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Member profile',
    pathname: '/en/profile/someone',
    page: {
      locale: 'en',
      routeSpaceSlug: '',
      contextSpaceSlug: '',
      isConnectionsPage: false,
      onNetworkShell: false,
      onNetworkPage: false,
      signalPageSlug: null,
      onCoherenceBoard: false,
    },
    links: noSpaceLinks,
  },
  {
    name: 'Unknown locale falls back to en',
    pathname: '/xx/home',
    page: {
      ...memberShell('en'),
      isConnectionsPage: false,
      onNetworkPage: false,
    },
    links: noSpaceLinks,
  },
];

/** Drops the origin a browser-side link builder may prepend. */
export function withoutOrigin(href: string | null): string | null {
  if (!href) return href;
  return href.replace(/^https?:\/\/[^/]+/, '');
}
