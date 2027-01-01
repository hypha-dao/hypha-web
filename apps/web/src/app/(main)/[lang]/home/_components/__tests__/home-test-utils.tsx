import * as React from 'react';
import type { MyDraftItem } from '@hypha-platform/core/client';
import type {
  MemberHomeAdventureDirectory,
  MemberHomeCall,
  MemberHomeFeed,
  MemberHomeMention,
  MemberHomeMilestone,
  MemberHomePlatformItem,
  MemberHomeProposal,
  MemberHomeQuest,
  MemberHomeSignal,
  MemberHomeSignalFacets,
  MemberHomeSignalSort,
  MemberHomeSignalTimeFilter,
  MemberHomeRecommendedSpace,
  MemberHomeSpace,
  MemberHomeTask,
} from '@hypha-platform/core/member-home-feed';

export const FIXED_NOW = new Date('2026-11-15T16:20:00.000Z');

/** Renders `key` or `key:{"count":2}` so tests can assert on keys and values. */
export function translate(key: string, values?: Record<string, unknown>) {
  return values ? `${key}:${JSON.stringify(values)}` : key;
}

export function MockLink({
  href,
  children,
  ...rest
}: {
  href: string;
  children: React.ReactNode;
} & Record<string, unknown>) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

const logo = {
  logoUrl: null,
  ecosystemLogoUrlLight: null,
  ecosystemLogoUrlDark: null,
};

export function homeSpace(overrides: Partial<MemberHomeSpace> = {}) {
  return {
    id: 501,
    slug: 'hypha-platform',
    title: 'Hypha Platform',
    logo,
    web3SpaceId: 7,
    lastActivityAt: '2026-11-15T16:08:00.000Z',
    viewerInteractedAt: null,
    ...overrides,
  } satisfies MemberHomeSpace;
}

export function homeProposal(overrides: Partial<MemberHomeProposal> = {}) {
  return {
    id: 701,
    slug: 'seasonal-rewards',
    title: 'Open a seasonal contributor rewards window',
    label: 'Contribution',
    web3ProposalId: 88,
    endsAt: '2026-11-17T00:35:00.000Z',
    spaceSlug: 'hypha-tokenomics',
    spaceTitle: 'Hypha Tokenomics',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeProposal;
}

export function homeCall(overrides: Partial<MemberHomeCall> = {}) {
  return {
    id: '901',
    itemId: 901,
    title: 'Build Council',
    description: 'Weekly build sync',
    type: 'call',
    startsAt: '2026-11-15T16:00:00.000Z',
    endsAt: '2026-11-15T17:00:00.000Z',
    allDay: false,
    timezone: null,
    location: null,
    meetingUrl: null,
    matrixAutoLink: true,
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeCall;
}

export function homeSignal(overrides: Partial<MemberHomeSignal> = {}) {
  return {
    id: 301,
    slug: 'office-hours',
    roomId: null,
    title: 'Open office hours for space stewards',
    description: 'A weekly open hour.',
    type: 'Opportunity',
    messages: 2,
    archived: false,
    createdAt: '2026-11-15T13:20:00.000Z',
    dueAt: null,
    web3SpaceId: 7,
    upvotes: {
      totalVotingPower: '0',
      upvoteCount: 0,
      downvoteCount: 0,
      upVotingPower: '0',
      downVotingPower: '0',
      netVoteCount: 0,
      tokenDecimals: 0,
      voters: [],
      myUpvote: null,
    },
    spaceSlug: 'hypha',
    spaceTitle: 'Hypha',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeSignal;
}

type SignalsQuery = {
  sort: MemberHomeSignalSort;
  spaces?: readonly string[];
  time?: MemberHomeSignalTimeFilter;
  type?: string;
  query?: string;
};

type SignalsAnswer = {
  /** The signals read so far. */
  signals: MemberHomeSignal[];
  /** Every matching signal. Left out: as many as were read. */
  total?: number;
  facets?: MemberHomeSignalFacets;
  isLoading: boolean;
  isLoadingMore: boolean;
  stale: boolean;
  error: Error | null;
};

type SignalsState = SignalsAnswer & {
  /** Answers one question differently from the rest. */
  answer: ((query: SignalsQuery) => Partial<SignalsAnswer>) | null;
  /** What each render asked for. */
  asked: SignalsQuery[];
  loadedMore: number;
  refreshed: number;
};

/** What Latest signals reads in a test. Reset with `resetHomeSignals`. */
export const homeSignals: SignalsState = {
  signals: [],
  isLoading: false,
  isLoadingMore: false,
  stale: false,
  error: null,
  answer: null,
  asked: [],
  loadedMore: 0,
  refreshed: 0,
};

export function resetHomeSignals(overrides: Partial<SignalsState> = {}) {
  Object.assign(homeSignals, {
    signals: [homeSignal()],
    total: undefined,
    facets: undefined,
    isLoading: false,
    isLoadingMore: false,
    stale: false,
    error: null,
    answer: null,
    asked: [],
    loadedMore: 0,
    refreshed: 0,
    ...overrides,
  });
}

/** Counts as the server gives them, from the signals of a test. */
export function homeSignalFacets(
  signals: readonly MemberHomeSignal[],
): MemberHomeSignalFacets {
  const tally = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts];
  };
  return {
    spaces: tally(signals.map((signal) => signal.spaceSlug)).map(
      ([slug, count]) => ({ slug, count }),
    ),
    time: { all: signals.length, week: signals.length, month: signals.length },
    types: tally(signals.map((signal) => signal.type)).map(([type, count]) => ({
      type,
      count,
    })),
  };
}

/**
 * `../use-home-signals`, answering from `homeSignals`: the list a test set,
 * whatever is asked, unless the test gives an `answer` for the question.
 */
export const homeUseSignalsStubs = {
  HOME_SIGNALS_URL: '/api/v1/people/me/home/signals',
  useHomeSignals: (query: SignalsQuery) => {
    homeSignals.asked.push({ ...query, spaces: [...(query.spaces ?? [])] });
    const answer = { ...homeSignals, ...homeSignals.answer?.(query) };
    const total = answer.total ?? answer.signals.length;
    return {
      signals: answer.signals,
      total,
      facets: answer.facets ?? homeSignalFacets(answer.signals),
      hasMore: total > answer.signals.length,
      loadMore: () => {
        homeSignals.loadedMore += 1;
      },
      isLoadingMore: answer.isLoadingMore,
      isLoading: answer.isLoading,
      stale: answer.stale,
      error: answer.error,
      refresh: async () => {
        homeSignals.refreshed += 1;
      },
    };
  },
};

type AdventureDirectoryState = {
  /** The whole lists, or null while they have not answered. */
  directory: MemberHomeAdventureDirectory | null;
  error: unknown;
  /** Whether each render asked at all. */
  asked: boolean[];
  retried: number;
};

/** What the My adventures SEE ALL page reads in a test. */
export const homeAdventureDirectory: AdventureDirectoryState = {
  directory: null,
  error: null,
  asked: [],
  retried: 0,
};

export function resetHomeAdventureDirectory(
  overrides: Partial<AdventureDirectoryState> = {},
) {
  Object.assign(homeAdventureDirectory, {
    directory: null,
    error: null,
    asked: [],
    retried: 0,
    ...overrides,
  });
}

/**
 * `../use-home-adventures`, answering from `homeAdventureDirectory`, and only
 * when it is asked.
 */
export const homeUseAdventuresStubs = {
  HOME_ADVENTURES_URL: '/api/v1/people/me/home/adventures',
  useHomeAdventureDirectory: ({ enabled }: { enabled: boolean }) => {
    homeAdventureDirectory.asked.push(enabled);
    return {
      directory:
        enabled && homeAdventureDirectory.directory
          ? homeAdventureDirectory.directory
          : undefined,
      error: enabled ? homeAdventureDirectory.error : undefined,
      retry: () => {
        homeAdventureDirectory.retried += 1;
      },
    };
  },
};

/** A quest draft as `GET /api/v1/people/me/drafts` lists it. */
export function homeQuestDraft(overrides: Partial<MyDraftItem> = {}) {
  return {
    key: 'quest:41',
    id: 41,
    kind: 'quest',
    title: 'Map the watershed',
    proposalType: null,
    proposalTypeLabel: null,
    spaceId: 501,
    spaceSlug: 'hypha-platform',
    spaceName: 'Hypha Platform',
    resumeUrl: '/en/dho/hypha-platform/quests/new?draft=41',
    updatedAt: '2026-11-15T15:00:00.000Z',
    createdAt: '2026-11-14T09:00:00.000Z',
    ...overrides,
  } satisfies MyDraftItem;
}

/** A proposal draft as `GET /api/v1/people/me/drafts` lists it. */
export function homeProposalDraft(overrides: Partial<MyDraftItem> = {}) {
  return {
    key: 'proposal:77',
    id: 77,
    kind: 'proposal',
    title: 'Pay the hosting invoice',
    proposalType: 'pay-for-expenses',
    proposalTypeLabel: 'Expenses',
    spaceId: 502,
    spaceSlug: 'hypha-energy',
    spaceName: 'Hypha Energy',
    resumeUrl:
      '/en/dho/hypha-energy/agreements/create/pay-for-expenses?draft=77',
    updatedAt: '2026-11-15T16:00:00.000Z',
    createdAt: '2026-11-15T12:00:00.000Z',
    ...overrides,
  } satisfies MyDraftItem;
}

type DraftsState = {
  /**
   * Every draft the person has; `undefined` while the first read is on its
   * way. The stub answers as the server does: with the ones in the spaces
   * asked for.
   */
  drafts: MyDraftItem[] | undefined;
  error: Error | null;
  /**
   * The answer to a changed space filter has not arrived: the list on hand
   * is still the one of every space.
   */
  stale: boolean;
  /** The language each render asked the drafts in. */
  asked: string[];
  /** The spaces each render asked the drafts of. */
  askedSpaces: string[][];
  refreshed: number;
};

/** What My drafts reads in a test. Reset with `resetHomeDrafts`. */
export const homeDrafts: DraftsState = {
  drafts: [],
  error: null,
  stale: false,
  asked: [],
  askedSpaces: [],
  refreshed: 0,
};

export function resetHomeDrafts(overrides: Partial<DraftsState> = {}) {
  Object.assign(homeDrafts, {
    drafts: [],
    error: null,
    stale: false,
    asked: [],
    askedSpaces: [],
    refreshed: 0,
    ...overrides,
  });
}

/** `../use-home-drafts`, answering from `homeDrafts`. */
export const homeUseDraftsStubs = {
  HOME_DRAFTS_URL: '/api/v1/people/me/drafts',
  useHomeDrafts: (lang: string, spaces: readonly string[] = []) => {
    homeDrafts.asked.push(lang);
    homeDrafts.askedSpaces.push([...spaces]);
    const answered =
      spaces.length > 0 && !homeDrafts.stale
        ? homeDrafts.drafts?.filter((draft) => spaces.includes(draft.spaceSlug))
        : homeDrafts.drafts;
    return {
      drafts: homeDrafts.error ? undefined : answered,
      isLoading: homeDrafts.drafts === undefined && !homeDrafts.error,
      stale: homeDrafts.stale && spaces.length > 0,
      error: homeDrafts.error,
      refresh: async () => {
        homeDrafts.refreshed += 1;
      },
    };
  },
};

/**
 * The two proposal-draft helpers of `@hypha-platform/core/client` a draft row
 * reads, over the types the tests use. The label key is the registry's own.
 */
const DRAFT_TYPE_LABEL_KEYS: Record<string, string> = {
  'collective-agreement': 'labels.collectiveAgreement',
  'propose-contribution': 'labels.contribution',
  'pay-for-expenses': 'labels.expenses',
};
export const homeDraftTypeStubs = {
  isProposalDraftTypeKey: (value: unknown) =>
    typeof value === 'string' && value in DRAFT_TYPE_LABEL_KEYS,
  getProposalDraftType: (key: string) => ({
    key,
    labelKey: DRAFT_TYPE_LABEL_KEYS[key],
  }),
};

export function homeQuest(overrides: Partial<MemberHomeQuest> = {}) {
  return {
    id: 401,
    slug: 'waiting-feed',
    name: 'Ship the waiting-on-you home feed',
    status: 'active',
    role: 'lead',
    targetDate: '2026-11-28',
    milestones: [
      { status: 'done', dueDate: '2026-11-01' },
      { status: 'in_progress', dueDate: '2026-11-17' },
      { status: 'not_started', dueDate: null },
    ],
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-10T10:00:00.000Z',
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeQuest;
}

export function homeMilestone(overrides: Partial<MemberHomeMilestone> = {}) {
  return {
    id: 501,
    name: 'Draft the energy-sharing pilot',
    status: 'in_progress',
    dueDate: '2026-11-20',
    questSlug: 'solar-pilot',
    questName: 'Solar pilot',
    tasks: { total: 4, done: 1 },
    spaceSlug: 'hypha-energy',
    spaceTitle: 'Hypha Energy',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeMilestone;
}

export function homeTask(overrides: Partial<MemberHomeTask> = {}) {
  return {
    id: 601,
    slug: 'meter-survey',
    title: 'Survey the meters',
    status: 'todo',
    milestoneId: 501,
    milestoneName: 'Draft the energy-sharing pilot',
    milestoneDueDate: '2026-11-20',
    questSlug: 'solar-pilot',
    questName: 'Solar pilot',
    updatedAt: '2026-11-14T10:00:00.000Z',
    spaceSlug: 'hypha-energy',
    spaceTitle: 'Hypha Energy',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeTask;
}

export function homeFeed(
  overrides: Partial<MemberHomeFeed> = {},
): MemberHomeFeed {
  return {
    person: { id: 11, slug: 'vlad', name: 'Vlad', nickname: null },
    spaces: [homeSpace()],
    proposals: [homeProposal()],
    calls: [homeCall()],
    quests: [homeQuest()],
    milestones: [],
    tasks: [],
    connections: [],
    chatSpaceSlug: 'hypha-energy',
    failed: [],
    ...overrides,
  };
}

export function homeMention(overrides: Partial<MemberHomeMention> = {}) {
  return {
    id: '$mention-1',
    roomId: '!core:hypha.earth',
    senderName: 'Gerardo Roza',
    text: '@Vlad can you confirm the Q4 tokenomics quorum threshold?',
    timestamp: Date.parse('2026-11-15T15:38:00.000Z'),
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    spaceLogo: logo,
    roomTitle: 'Core Contributors',
    ...overrides,
  } satisfies MemberHomeMention;
}

export function homePlatformCall(
  overrides: Partial<Extract<MemberHomePlatformItem, { kind: 'call' }>> = {},
): MemberHomePlatformItem {
  return {
    kind: 'call',
    id: 'call:1001',
    title: 'Hypha Town Hall',
    description: 'Governance and quests.',
    type: 'call',
    startsAt: '2026-11-19T17:00:00.000Z',
    endsAt: '2026-11-19T18:00:00.000Z',
    allDay: false,
    spaceSlug: 'hypha-collective',
    spaceTitle: 'Hypha Collective',
    spaceLogo: logo,
    ...overrides,
  };
}

export function homePlatformSignal(
  overrides: Partial<Extract<MemberHomePlatformItem, { kind: 'signal' }>> = {},
): MemberHomePlatformItem {
  return {
    kind: 'signal',
    id: 'signal:2001',
    slug: 'seeds-migration',
    title: 'SEEDS Migration and coordination space',
    description: 'Where the migration is coordinated.',
    type: 'Opportunity',
    messages: 14,
    createdAt: '2026-11-15T10:20:00.000Z',
    spaceSlug: 'seeds-migration',
    spaceTitle: 'SEEDS Migration',
    spaceLogo: logo,
    ...overrides,
  };
}

/** The catalogue tokens My wallet lists, by the symbol the wallet gives them. */
const WALLET_TOKEN = {
  USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  EURC: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
  WETH: '0x4200000000000000000000000000000000000006',
  HYPHA: '0x8b93862835C36e9689E9bb1Ab21De3982e266CD3',
} as const;

/** A row of the wallet's assets response: `usdEqual` is balance times price. */
export function homeWalletAsset(
  symbol: keyof typeof WALLET_TOKEN,
  value: number,
  tokenPrice: number,
) {
  return {
    symbol,
    name: symbol,
    icon: `/placeholder/${symbol.toLowerCase()}.svg`,
    address: WALLET_TOKEN[symbol] as string,
    value,
    tokenPrice,
    usdEqual: value * tokenPrice,
  };
}

/** A wallet with all four tokens, HYPHA at its fixed rate of 0.25 USD. */
export function homeWalletAssets() {
  return [
    homeWalletAsset('HYPHA', 1200, 0.25),
    homeWalletAsset('USDC', 150.5, 1),
    homeWalletAsset('EURC', 40, 1.1),
    homeWalletAsset('WETH', 0.5, 3000),
  ];
}

/** A card of Featured spaces. Hypha Energy unless the test says otherwise. */
export function homeSuggestedSpace(
  overrides: Partial<MemberHomeRecommendedSpace> = {},
) {
  return {
    id: 658,
    slug: 'hypha-energy',
    title: 'Hypha Energy',
    description: 'Renewable energy communities.',
    logo,
    leadImage: null,
    memberCount: 36,
    ...overrides,
  } satisfies MemberHomeRecommendedSpace;
}

/** The three spaces Home suggests, as the server lists them to a person in none. */
export function homeSuggestedSpaces(): MemberHomeRecommendedSpace[] {
  return [
    homeSuggestedSpace({
      id: 657,
      slug: 'hypha-platform',
      title: 'Hypha Platform',
      description: 'Build anything, together.',
      memberCount: 30,
    }),
    homeSuggestedSpace(),
    homeSuggestedSpace({
      id: 844,
      slug: 'hypha-flywheel',
      title: 'Hypha Flywheel',
      description: 'Every contribution builds collective value.',
      memberCount: 25,
    }),
  ];
}

type SuggestionsState = {
  /** What the server answers. */
  spaces: MemberHomeRecommendedSpace[];
  /** True while it has not answered. */
  pending: boolean;
  error: unknown;
  /** Whether each render asked at all. */
  asked: boolean[];
  retried: number;
};

/** What Featured spaces reads in a test. Reset with `resetHomeSuggestions`. */
export const homeSuggestions: SuggestionsState = {
  spaces: [],
  pending: false,
  error: null,
  asked: [],
  retried: 0,
};

export function resetHomeSuggestions(
  overrides: Partial<SuggestionsState> = {},
) {
  Object.assign(homeSuggestions, {
    spaces: homeSuggestedSpaces(),
    pending: false,
    error: null,
    asked: [],
    retried: 0,
    ...overrides,
  });
}

/** `useHomeRecommendations` of `../use-home-feed`, answering from `homeSuggestions`. */
export const homeUseRecommendationsStubs = {
  useHomeRecommendations: ({ enabled }: { enabled: boolean }) => {
    homeSuggestions.asked.push(enabled);
    const answered =
      enabled && !homeSuggestions.pending && !homeSuggestions.error;
    return {
      recommendations: answered
        ? { spaces: homeSuggestions.spaces }
        : undefined,
      error: enabled ? homeSuggestions.error : null,
      isLoading: enabled && homeSuggestions.pending,
      retry: () => {
        homeSuggestions.retried += 1;
      },
    };
  },
};

type WalletState = {
  /** The signed-in profile: undefined while it loads, as `useMe` gives it. */
  person: { slug: string; address?: string | null } | null | undefined;
  personLoading: boolean;
  assets: ReturnType<typeof homeWalletAsset>[];
  error: unknown;
  isLoading: boolean;
  /** What each render asked the wallet request for. */
  asked: Array<{ personSlug?: string; refreshInterval?: number }>;
  retried: number;
};

/** What My wallet reads in a test. Reset with `resetHomeWallet`. */
export const homeWallet: WalletState = {
  person: undefined,
  personLoading: false,
  assets: [],
  error: null,
  isLoading: false,
  asked: [],
  retried: 0,
};

export function resetHomeWallet(overrides: Partial<WalletState> = {}) {
  Object.assign(homeWallet, {
    person: {
      slug: 'vlad',
      address: '0x1111111111111111111111111111111111111111',
    },
    personLoading: false,
    assets: homeWalletAssets(),
    error: null,
    isLoading: false,
    asked: [],
    retried: 0,
    ...overrides,
  });
}

/** `@hypha-platform/core/use-me`, answering from `homeWallet`. */
export const homeUseMeStubs = {
  useMe: () => ({
    person: homeWallet.person,
    isLoading: homeWallet.personLoading,
  }),
};

type StubOption = { value: string; label: string; count?: number };
type Children = { children?: React.ReactNode };

const STYLE_PROPS = [
  'variant',
  'size',
  'colorVariant',
  'triggerVariant',
  'side',
  'closeLabel',
];

/** Props for a native element: the design-system ones are left out. */
function native(props: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(props).filter(([key]) => !STYLE_PROPS.includes(key)),
  );
}

/**
 * `@hypha-platform/ui`, reduced to native controls: tabs are buttons, a sheet
 * is a dialog that renders while open, popovers and tooltips always show
 * their content. Use as `vi.mock('@hypha-platform/ui', async () => (await
 * import('./home-test-utils')).homeUiStubs)`.
 */
export const homeUiStubs = {
  Button: ({
    asChild,
    children,
    ...rest
  }: Children & { asChild?: boolean } & Record<string, unknown>) =>
    asChild ? (
      <>{children}</>
    ) : (
      <button type="button" {...native(rest)}>
        {children}
      </button>
    ),
  Tabs: ({
    value,
    onValueChange,
    children,
  }: Children & {
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <div
      data-value={value}
      onClick={(event) => {
        const next = (event.target as HTMLElement)
          .closest('[data-tab-value]')
          ?.getAttribute('data-tab-value');
        if (next) onValueChange(next);
      }}
    >
      {children}
    </div>
  ),
  ScrollableTabsList: ({
    children,
    ...rest
  }: Children & Record<string, unknown>) => (
    <div role="tablist" {...native(rest)}>
      {children}
    </div>
  ),
  TabsTrigger: ({
    value,
    children,
    ...rest
  }: Children & { value: string } & Record<string, unknown>) => (
    <button type="button" role="tab" data-tab-value={value} {...native(rest)}>
      {children}
    </button>
  ),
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
  Popover: ({ children }: Children) => <>{children}</>,
  PopoverTrigger: ({ children }: Children) => <>{children}</>,
  PopoverContent: ({ children }: Children) => (
    <div data-testid="popover-content">{children}</div>
  ),
  TooltipProvider: ({ children }: Children) => <>{children}</>,
  Tooltip: ({ children }: Children) => <>{children}</>,
  TooltipTrigger: ({ children }: Children) => <>{children}</>,
  TooltipContent: ({ children }: Children) => (
    <span role="tooltip">{children}</span>
  ),
  Switch: ({
    checked,
    disabled,
    onCheckedChange,
    ...rest
  }: {
    checked: boolean;
    disabled?: boolean;
    onCheckedChange: (checked: boolean) => void;
  } & Record<string, unknown>) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      {...rest}
    />
  ),
  Sheet: ({ open, children }: Children & { open: boolean }) =>
    open ? <div role="dialog">{children}</div> : null,
  SheetContent: ({ children, ...rest }: Children & Record<string, unknown>) => (
    <div {...native(rest)}>{children}</div>
  ),
  SheetHeader: ({ children }: Children) => <div>{children}</div>,
  SheetFooter: ({ children }: Children) => <div>{children}</div>,
  SheetTitle: ({ children }: Children) => <h2>{children}</h2>,
  SheetDescription: ({ children }: Children) => <p>{children}</p>,
  Image: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
};

/** The parts of `@hypha-platform/epics` Home uses, without the app behind them. */
export const homeEpicsStubs = {
  SPACE_SECTION_NAV_ICONS: {
    agreements: () => <svg data-testid="section-icon-agreements" />,
    quests: () => <svg data-testid="section-icon-quests" />,
    coherence: () => <svg data-testid="section-icon-coherence" />,
    calendar: () => <svg data-testid="section-icon-calendar" />,
    wallet: () => <svg data-testid="section-icon-wallet" />,
  },
  useUserAssets: (options: {
    personSlug?: string;
    refreshInterval?: number;
  }) => {
    homeWallet.asked.push(options);
    // No slug, no request: the hook has nothing until it is given one.
    const asked = Boolean(options.personSlug);
    return {
      assets: asked ? homeWallet.assets : [],
      error: asked ? homeWallet.error : null,
      isLoading: asked && homeWallet.isLoading,
      manualUpdate: async () => {
        homeWallet.retried += 1;
      },
    };
  },
  // USD, two decimals: the display currency itself is tested in epics.
  useDisplayCurrency: () => ({
    currency: 'USD',
    formatFromUsd: (usd: number) => `$${usd.toFixed(2)}`,
  }),
  resolveSpaceDisplayLogoUrl: () => null,
  getDhoPathOverview: (lang: string, slug: string) =>
    `/${lang}/dho/${slug}/overview`,
  readRecentSpaceSlugs: () => [] as string[],
  subscribeRecentSpaceSlugs: () => () => undefined,
  ActionGate: ({ children }: Children) => <>{children}</>,
  getSignalPath: (lang: string, space: string, slug: string) =>
    `/${lang}/dho/${space}/signals/${slug}`,
  signalDiscussionCount: (messages: number) => messages,
  signalOneLiner: (text: string) => text,
  PersonAvatar: ({
    avatarSrc,
    userName,
    personId,
    size,
    shape,
  }: {
    avatarSrc?: string;
    userName?: string;
    personId?: number | string | null;
    size?: string;
    shape?: string;
  }) => (
    <span
      data-testid="person-avatar"
      data-src={avatarSrc}
      data-name={userName}
      data-person={personId == null ? '' : String(personId)}
      data-size={size}
      data-shape={shape}
    />
  ),
  SignalTypeBadge: ({ type }: { type: string }) => (
    <span data-testid="signal-type">{type}</span>
  ),
  SignalUpvoteButton: () => <button type="button">vote</button>,
  useSignalRoomActivity: () => ({}),
  useSignalVotingMode: () => ({
    votingMode: null,
    status: 'ready',
    retry: () => undefined,
  }),
};

/** A closed chat drawer, for `@hypha-platform/epics/panel-context`. */
export function closedChatPanel() {
  return {
    open: false,
    mode: 'space' as 'space' | 'coherence',
    coherenceRoomId: null as string | null,
  };
}
