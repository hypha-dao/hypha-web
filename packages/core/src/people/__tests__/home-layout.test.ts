import { describe, expect, it } from 'vitest';

import {
  DEFAULT_HOME_HIDDEN,
  DEFAULT_HOME_HIDDEN_MOBILE,
  DEFAULT_HOME_ORDER,
  DEFAULT_HOME_RAIL,
  HOME_WIDGET_KEYS,
  defaultHomeLayout,
  homeLayoutColumns,
  homeLayoutSchema,
  homeLayoutsEqual,
  homeWidgetSlot,
  isHomeWidgetKey,
  isUnsetHomeLayout,
  moveVisibleHomeWidget,
  normalizeHomeLayout,
  resolveHomeColumns,
  resolveHomeWidgetOrder,
  sanitizeHomeWidgetHidden,
  sanitizeHomeWidgetHiddenMobile,
  sanitizeHomeWidgetRail,
  setHomeWidgetHidden,
  setHomeWidgetHiddenMobile,
  setHomeWidgetRail,
  visibleHomeWidgets,
  type HomeLayout,
} from '../home-layout';

const DEFAULT_LAYOUT: HomeLayout = {
  order: [
    'spaces-for-you',
    'waiting-on-you',
    'my-adventures',
    'my-drafts',
    'relevant-signals',
    'my-wallet',
    'calls',
    'across-the-platform',
  ],
  // Across the platform is there to add in Customize Home, and off by default.
  hidden: ['across-the-platform'],
  rail: ['my-wallet', 'calls', 'across-the-platform'],
  hiddenMobile: [],
};

/** What is on by default, in order: all but Across the platform. */
const DEFAULT_ON = DEFAULT_LAYOUT.order.filter(
  (key) => key !== 'across-the-platform',
);

/**
 * A layout a person saved: the default order and rail with every widget on,
 * and then what the test says.
 */
function layout(overrides: Partial<HomeLayout> = {}): HomeLayout {
  return { ...defaultHomeLayout(), hidden: [], ...overrides };
}

describe('widget catalog and defaults', () => {
  it('lists the eight Home widgets', () => {
    expect(HOME_WIDGET_KEYS).toEqual([
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'spaces-for-you',
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
  });

  it('has every widget on by default but Across the platform, with my wallet, calls and the platform in the rail', () => {
    expect(DEFAULT_HOME_ORDER).toEqual(DEFAULT_LAYOUT.order);
    // There to add in Customize Home, in the rail when it is turned on.
    expect(DEFAULT_HOME_HIDDEN).toEqual(['across-the-platform']);
    expect(visibleHomeWidgets(defaultHomeLayout())).toEqual([
      'spaces-for-you',
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'my-wallet',
      'calls',
    ]);
    expect(DEFAULT_HOME_RAIL).toEqual([
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
    // My wallet is the first widget of the rail, directly above Calls.
    expect(homeLayoutColumns(defaultHomeLayout()).rail.slice(0, 2)).toEqual([
      'my-wallet',
      'calls',
    ]);
    expect(DEFAULT_HOME_HIDDEN_MOBILE).toEqual([]);
  });

  it('orders every widget of the catalog exactly once by default', () => {
    expect([...DEFAULT_HOME_ORDER].sort()).toEqual(
      [...HOME_WIDGET_KEYS].sort(),
    );
  });

  it('builds the default layout as a fresh copy each time', () => {
    const first = defaultHomeLayout();
    expect(first).toEqual(DEFAULT_LAYOUT);
    first.order.reverse();
    first.hidden.push('calls');
    first.rail.length = 0;
    first.hiddenMobile.push('calls');
    expect(defaultHomeLayout()).toEqual(DEFAULT_LAYOUT);
    expect(DEFAULT_HOME_ORDER).toEqual(DEFAULT_LAYOUT.order);
    expect(DEFAULT_HOME_RAIL).toEqual(DEFAULT_LAYOUT.rail);
  });
});

describe('isHomeWidgetKey', () => {
  it('accepts only the keys of the catalog', () => {
    for (const key of HOME_WIDGET_KEYS) expect(isHomeWidgetKey(key)).toBe(true);
    expect(isHomeWidgetKey('your-spaces')).toBe(false);
    expect(isHomeWidgetKey('Calls')).toBe(false);
    expect(isHomeWidgetKey('')).toBe(false);
    expect(isHomeWidgetKey(null)).toBe(false);
    expect(isHomeWidgetKey(undefined)).toBe(false);
    expect(isHomeWidgetKey(3)).toBe(false);
    expect(isHomeWidgetKey(['calls'])).toBe(false);
    expect(isHomeWidgetKey({ key: 'calls' })).toBe(false);
  });
});

describe('homeLayoutSchema', () => {
  it('accepts a layout of known keys', () => {
    const parsed = homeLayoutSchema.safeParse({
      order: [...HOME_WIDGET_KEYS],
      hidden: ['calls'],
      rail: [],
      hiddenMobile: ['my-adventures'],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toEqual({
      order: [...HOME_WIDGET_KEYS],
      hidden: ['calls'],
      rail: [],
      hiddenMobile: ['my-adventures'],
    });
  });

  it('accepts null and missing fields', () => {
    expect(homeLayoutSchema.safeParse({}).success).toBe(true);
    expect(
      homeLayoutSchema.safeParse({
        order: null,
        hidden: null,
        rail: null,
        hiddenMobile: null,
      }).success,
    ).toBe(true);
    expect(homeLayoutSchema.safeParse({ rail: ['calls'] }).success).toBe(true);
  });

  it.each(['order', 'hidden', 'rail', 'hiddenMobile'] as const)(
    'rejects an unknown key in %s',
    (field) => {
      expect(
        homeLayoutSchema.safeParse({ [field]: ['calls', 'your-spaces'] })
          .success,
      ).toBe(false);
    },
  );

  it.each(['order', 'hidden', 'rail', 'hiddenMobile'] as const)(
    'rejects a %s list longer than the catalog',
    (field) => {
      const atLimit = HOME_WIDGET_KEYS.map(() => 'calls');
      expect(homeLayoutSchema.safeParse({ [field]: atLimit }).success).toBe(
        true,
      );
      expect(
        homeLayoutSchema.safeParse({ [field]: [...atLimit, 'calls'] }).success,
      ).toBe(false);
    },
  );

  it('rejects a list that is not an array, and a layout that is not an object', () => {
    expect(homeLayoutSchema.safeParse({ order: 'calls' }).success).toBe(false);
    expect(homeLayoutSchema.safeParse({ hidden: [3] }).success).toBe(false);
    expect(homeLayoutSchema.safeParse('calls').success).toBe(false);
    expect(homeLayoutSchema.safeParse(['calls']).success).toBe(false);
    expect(homeLayoutSchema.safeParse(null).success).toBe(false);
  });

  it('does not pass fields it does not know through', () => {
    const parsed = homeLayoutSchema.safeParse({
      order: ['calls'],
      personId: 987_654_321,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).not.toHaveProperty('personId');
  });
});

describe('resolveHomeWidgetOrder', () => {
  it('falls back to the default order when nothing usable was saved', () => {
    expect(resolveHomeWidgetOrder()).toEqual(DEFAULT_LAYOUT.order);
    expect(resolveHomeWidgetOrder(null)).toEqual(DEFAULT_LAYOUT.order);
    expect(resolveHomeWidgetOrder([])).toEqual(DEFAULT_LAYOUT.order);
    expect(resolveHomeWidgetOrder(['your-spaces', 'quests'])).toEqual(
      DEFAULT_LAYOUT.order,
    );
  });

  it('returns a copy of the default order, not the default itself', () => {
    const order = resolveHomeWidgetOrder(null);
    order.reverse();
    expect(resolveHomeWidgetOrder(null)).toEqual(DEFAULT_LAYOUT.order);
  });

  it('keeps a complete saved order as it is', () => {
    const saved = [
      'across-the-platform',
      'my-drafts',
      'calls',
      'relevant-signals',
      'spaces-for-you',
      'my-wallet',
      'my-adventures',
      'waiting-on-you',
    ];
    expect(resolveHomeWidgetOrder(saved)).toEqual(saved);
  });

  it('drops unknown and duplicate keys, keeping the first place of each', () => {
    expect(
      resolveHomeWidgetOrder([
        'calls',
        'your-spaces',
        'across-the-platform',
        'calls',
        'relevant-signals',
        'my-drafts',
        'my-adventures',
        'across-the-platform',
        'waiting-on-you',
        'my-wallet',
        'my-wallet',
      ]),
    ).toEqual([
      'spaces-for-you',
      'calls',
      'across-the-platform',
      'relevant-signals',
      'my-drafts',
      'my-adventures',
      'waiting-on-you',
      'my-wallet',
    ]);
  });

  it('inserts a widget missing from a saved order after the ones that precede it by default', () => {
    expect(
      resolveHomeWidgetOrder([
        'calls',
        'my-wallet',
        'waiting-on-you',
        'relevant-signals',
        'across-the-platform',
      ]),
    ).toEqual([
      'spaces-for-you',
      'calls',
      'my-wallet',
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'across-the-platform',
    ]);
  });

  it('puts a missing widget first when nothing saved precedes it by default', () => {
    expect(
      resolveHomeWidgetOrder(['calls', 'my-wallet', 'my-adventures']),
    ).toEqual([
      'spaces-for-you',
      'waiting-on-you',
      'calls',
      'my-wallet',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'across-the-platform',
    ]);
  });

  it('puts a missing last widget at the end', () => {
    expect(
      resolveHomeWidgetOrder([
        'relevant-signals',
        'my-wallet',
        'calls',
        'my-adventures',
        'waiting-on-you',
      ]),
    ).toEqual([
      'spaces-for-you',
      'relevant-signals',
      'my-wallet',
      'calls',
      'my-adventures',
      'my-drafts',
      'waiting-on-you',
      'across-the-platform',
    ]);
  });

  describe('My wallet in a layout saved before it existed', () => {
    it('goes directly above Calls in a saved default order', () => {
      expect(
        resolveHomeWidgetOrder([
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'calls',
          'across-the-platform',
        ]),
      ).toEqual(DEFAULT_LAYOUT.order);
    });

    it('goes directly above Calls wherever the person put Calls', () => {
      expect(
        resolveHomeWidgetOrder([
          'calls',
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'across-the-platform',
        ]),
      ).toEqual([
        'spaces-for-you',
        'my-wallet',
        'calls',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'across-the-platform',
      ]);
      expect(
        resolveHomeWidgetOrder([
          'across-the-platform',
          'relevant-signals',
          'my-adventures',
          'waiting-on-you',
          'calls',
        ]),
      ).toEqual([
        'spaces-for-you',
        'across-the-platform',
        'relevant-signals',
        'my-adventures',
        'my-drafts',
        'waiting-on-you',
        'my-wallet',
        'calls',
      ]);
    });

    it('keeps the saved widgets in the order the person gave them', () => {
      const saved = [
        'across-the-platform',
        'calls',
        'waiting-on-you',
        'relevant-signals',
        'my-adventures',
      ];
      expect(
        resolveHomeWidgetOrder(saved).filter((key) => saved.includes(key)),
      ).toEqual(saved);
    });

    it('takes its default slot, after what precedes it, in a list without Calls', () => {
      expect(
        resolveHomeWidgetOrder([
          'across-the-platform',
          'relevant-signals',
          'waiting-on-you',
        ]),
      ).toEqual([
        'spaces-for-you',
        'across-the-platform',
        'relevant-signals',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'my-wallet',
        'calls',
      ]);
    });

    it('is in the rail, above Calls, and is not brought back once hidden', () => {
      const saved = {
        order: [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'calls',
          'across-the-platform',
        ],
        hidden: ['across-the-platform'],
        rail: ['calls', 'across-the-platform'],
        hiddenMobile: [],
      };
      const first = normalizeHomeLayout(saved);
      expect(homeLayoutColumns(first)).toEqual({
        main: [
          'spaces-for-you',
          'waiting-on-you',
          'my-adventures',
          'my-drafts',
          'relevant-signals',
        ],
        rail: ['my-wallet', 'calls'],
      });
      // What was hidden stays hidden, and nothing else is.
      expect(first.hidden).toEqual(['across-the-platform']);
      // The person hides it and saves: it stays off.
      const hidden = normalizeHomeLayout(
        setHomeWidgetHidden(first, 'my-wallet', true),
      );
      expect(visibleHomeWidgets(hidden)).not.toContain('my-wallet');
      expect(homeLayoutColumns(hidden).rail).toEqual(['calls']);
    });

    it('is above Calls in the main column when the person had moved Calls there', () => {
      const layoutWithCallsInMain = normalizeHomeLayout({
        order: [
          'waiting-on-you',
          'calls',
          'my-adventures',
          'relevant-signals',
          'across-the-platform',
        ],
        hidden: [],
        rail: ['across-the-platform'],
        hiddenMobile: [],
      });
      expect(homeLayoutColumns(layoutWithCallsInMain)).toEqual({
        main: [
          'spaces-for-you',
          'waiting-on-you',
          'my-wallet',
          'calls',
          'my-adventures',
          'my-drafts',
          'relevant-signals',
        ],
        rail: ['across-the-platform'],
      });
    });

    it('does not bring a rail back for a person who saved none', () => {
      const single = normalizeHomeLayout({
        order: [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'calls',
          'across-the-platform',
        ],
        hidden: [],
        rail: [],
        hiddenMobile: [],
      });
      expect(single.rail).toEqual([]);
      expect(homeLayoutColumns(single)).toEqual({
        main: DEFAULT_LAYOUT.order,
        rail: [],
      });
    });

    it('is in the rail when Calls is, hidden or not', () => {
      const callsHidden = normalizeHomeLayout({
        order: [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'calls',
          'across-the-platform',
        ],
        hidden: ['calls'],
        rail: ['calls', 'across-the-platform'],
        hiddenMobile: [],
      });
      expect(homeLayoutColumns(callsHidden)).toEqual({
        main: [
          'spaces-for-you',
          'waiting-on-you',
          'my-adventures',
          'my-drafts',
          'relevant-signals',
        ],
        rail: ['my-wallet', 'across-the-platform'],
      });
    });
  });

  describe('Featured spaces', () => {
    it('is the first widget of the main column by default, above Waiting on you', () => {
      expect(DEFAULT_HOME_ORDER[0]).toBe('spaces-for-you');
      const columns = homeLayoutColumns(defaultHomeLayout());
      expect(columns.main[0]).toBe('spaces-for-you');
      expect(columns.main[1]).toBe('waiting-on-you');
      expect(DEFAULT_HOME_RAIL).not.toContain('spaces-for-you');
      expect(DEFAULT_HOME_HIDDEN).not.toContain('spaces-for-you');
      expect(DEFAULT_HOME_HIDDEN_MOBILE).not.toContain('spaces-for-you');
      expect(homeWidgetSlot(defaultHomeLayout(), 'spaces-for-you')).toBe(
        'main',
      );
    });

    it('is the first widget on a phone too', () => {
      const phone = resolveHomeColumns(defaultHomeLayout(), {
        mobile: true,
        wide: false,
      });
      expect(phone.main).toEqual(DEFAULT_ON);
      expect(phone.main.slice(0, 2)).toEqual([
        'spaces-for-you',
        'waiting-on-you',
      ]);
    });

    it('stays where it was in a layout saved with it further down', () => {
      // The default order before it moved to the top, saved by the person.
      const saved = {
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
      };
      expect(normalizeHomeLayout(saved)).toEqual(saved);
    });

    it('is on, in the main column, in a layout saved before it existed', () => {
      const saved = {
        order: [
          'calls',
          'my-wallet',
          'relevant-signals',
          'waiting-on-you',
          'my-adventures',
          'my-drafts',
          'across-the-platform',
        ],
        hidden: ['my-adventures'],
        rail: ['calls', 'my-wallet', 'across-the-platform'],
        hiddenMobile: [],
      };
      const first = normalizeHomeLayout(saved);
      // First: no widget comes before it by default.
      expect(first.order).toEqual([
        'spaces-for-you',
        'calls',
        'my-wallet',
        'relevant-signals',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'across-the-platform',
      ]);
      expect(first.hidden).toEqual(['my-adventures']);
      expect(homeLayoutColumns(first)).toEqual({
        main: [
          'spaces-for-you',
          'relevant-signals',
          'waiting-on-you',
          'my-drafts',
        ],
        rail: ['calls', 'my-wallet', 'across-the-platform'],
      });
    });

    it('stays off, and where the person put it, once they chose so', () => {
      const moved = setHomeWidgetRail(
        setHomeWidgetHidden(defaultHomeLayout(), 'spaces-for-you', true),
        'spaces-for-you',
        true,
      );
      const again = normalizeHomeLayout(moved);
      expect(again.hidden).toEqual(['across-the-platform', 'spaces-for-you']);
      expect(again.rail).toContain('spaces-for-you');
      expect(visibleHomeWidgets(again)).not.toContain('spaces-for-you');
      expect(homeLayoutSchema.safeParse(moved).success).toBe(true);
    });
  });

  describe('My drafts', () => {
    const after = (order: readonly string[], key: string) =>
      order[order.indexOf(key) + 1];

    it('sits directly after My adventures by default, in the main column', () => {
      expect(after(HOME_WIDGET_KEYS, 'my-adventures')).toBe('my-drafts');
      expect(after(DEFAULT_HOME_ORDER, 'my-adventures')).toBe('my-drafts');
      expect(DEFAULT_HOME_RAIL).not.toContain('my-drafts');
      expect(DEFAULT_HOME_HIDDEN).not.toContain('my-drafts');
      const columns = homeLayoutColumns(defaultHomeLayout());
      expect(after(columns.main, 'my-adventures')).toBe('my-drafts');
      expect(homeWidgetSlot(defaultHomeLayout(), 'my-drafts')).toBe('main');
    });

    it('sits directly after My adventures on a phone by default, and is not hidden there', () => {
      expect(DEFAULT_HOME_HIDDEN_MOBILE).not.toContain('my-drafts');
      const phone = resolveHomeColumns(defaultHomeLayout(), {
        mobile: true,
        wide: false,
      });
      expect(phone.rail).toEqual([]);
      expect(after(phone.main, 'my-adventures')).toBe('my-drafts');
      expect(phone.main).toEqual(DEFAULT_ON);
    });

    it('goes directly after My adventures wherever the person put My adventures', () => {
      expect(
        resolveHomeWidgetOrder([
          'relevant-signals',
          'my-adventures',
          'waiting-on-you',
          'my-wallet',
          'calls',
          'across-the-platform',
        ]),
      ).toEqual([
        'spaces-for-you',
        'relevant-signals',
        'my-adventures',
        'my-drafts',
        'waiting-on-you',
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
      expect(
        resolveHomeWidgetOrder([
          'waiting-on-you',
          'relevant-signals',
          'my-wallet',
          'calls',
          'across-the-platform',
          'my-adventures',
        ]),
      ).toEqual([
        'spaces-for-you',
        'waiting-on-you',
        'relevant-signals',
        'my-wallet',
        'calls',
        'across-the-platform',
        'my-adventures',
        'my-drafts',
      ]);
    });

    it('stays where the person moved it', () => {
      const saved = [
        'my-drafts',
        'waiting-on-you',
        'my-adventures',
        'relevant-signals',
        'spaces-for-you',
        'my-wallet',
        'calls',
        'across-the-platform',
      ];
      expect(resolveHomeWidgetOrder(saved)).toEqual(saved);
    });

    it('takes the column the person gave My adventures', () => {
      const adventuresInRail = normalizeHomeLayout({
        order: [
          'waiting-on-you',
          'relevant-signals',
          'my-adventures',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
        hidden: [],
        rail: ['my-adventures', 'my-wallet', 'calls', 'across-the-platform'],
        hiddenMobile: [],
      });
      expect(homeLayoutColumns(adventuresInRail)).toEqual({
        main: ['spaces-for-you', 'waiting-on-you', 'relevant-signals'],
        rail: [
          'my-adventures',
          'my-drafts',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
      });
      const adventuresInMain = normalizeHomeLayout({
        order: [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
        hidden: [],
        rail: ['my-wallet', 'calls', 'across-the-platform'],
        hiddenMobile: ['my-adventures'],
      });
      expect(homeWidgetSlot(adventuresInMain, 'my-drafts')).toBe('main');
      // Hiding My adventures on mobile is not a choice about My drafts.
      expect(
        resolveHomeColumns(adventuresInMain, { mobile: true, wide: false })
          .main,
      ).toEqual([
        'spaces-for-you',
        'waiting-on-you',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
        'across-the-platform',
      ]);
    });

    it('is on in a layout saved before it existed, and stays off once hidden', () => {
      const first = normalizeHomeLayout({
        order: [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'my-wallet',
          'calls',
          'across-the-platform',
        ],
        hidden: ['my-adventures'],
        rail: ['my-wallet', 'calls', 'across-the-platform'],
        hiddenMobile: [],
      });
      expect(first.order).toEqual(DEFAULT_LAYOUT.order);
      expect(homeLayoutColumns(first).main).toEqual([
        'spaces-for-you',
        'waiting-on-you',
        'my-drafts',
        'relevant-signals',
      ]);
      const hidden = normalizeHomeLayout(
        setHomeWidgetHidden(first, 'my-drafts', true),
      );
      expect(visibleHomeWidgets(hidden)).not.toContain('my-drafts');
      expect(visibleHomeWidgets(hidden, { mobile: true })).not.toContain(
        'my-drafts',
      );
    });

    it('can be hidden on mobile only', () => {
      const saved = setHomeWidgetHiddenMobile(
        defaultHomeLayout(),
        'my-drafts',
        true,
      );
      expect(visibleHomeWidgets(saved)).toContain('my-drafts');
      expect(visibleHomeWidgets(saved, { mobile: true })).not.toContain(
        'my-drafts',
      );
    });
  });
});

describe('sanitizeHomeWidgetHidden', () => {
  it('keeps known keys once, in the saved order', () => {
    expect(
      sanitizeHomeWidgetHidden([
        'calls',
        'your-spaces',
        'my-adventures',
        'calls',
      ]),
    ).toEqual(['calls', 'my-adventures']);
  });

  it('hides what is off by default when nothing was saved', () => {
    expect(sanitizeHomeWidgetHidden()).toEqual(['across-the-platform']);
    expect(sanitizeHomeWidgetHidden(null)).toEqual(['across-the-platform']);
    expect(sanitizeHomeWidgetHidden(null, [...HOME_WIDGET_KEYS])).toEqual([
      'across-the-platform',
    ]);
  });

  it('returns a copy of the default, not the default itself', () => {
    sanitizeHomeWidgetHidden(null).push('calls');
    expect(sanitizeHomeWidgetHidden(null)).toEqual(['across-the-platform']);
  });

  it('keeps a saved empty list empty: the person turned every widget on', () => {
    expect(sanitizeHomeWidgetHidden([])).toEqual([]);
    expect(sanitizeHomeWidgetHidden([], null)).toEqual([]);
    expect(sanitizeHomeWidgetHidden([], [...HOME_WIDGET_KEYS])).toEqual([]);
  });

  it('keeps Across the platform on for a person who saved it on', () => {
    expect(sanitizeHomeWidgetHidden(['calls'], [...HOME_WIDGET_KEYS])).toEqual([
      'calls',
    ]);
  });

  it('turns a default-off widget off in a layout saved before it existed', () => {
    expect(
      sanitizeHomeWidgetHidden(
        ['calls'],
        ['waiting-on-you', 'my-adventures', 'relevant-signals', 'calls'],
      ),
    ).toEqual(['calls', 'across-the-platform']);
    // Not listed twice when the person had it off already.
    expect(
      sanitizeHomeWidgetHidden(
        ['across-the-platform'],
        ['waiting-on-you', 'calls'],
      ),
    ).toEqual(['across-the-platform']);
  });
});

describe('sanitizeHomeWidgetRail', () => {
  it('uses the default rail when no rail was ever saved', () => {
    expect(sanitizeHomeWidgetRail()).toEqual(DEFAULT_LAYOUT.rail);
    expect(sanitizeHomeWidgetRail(null)).toEqual(DEFAULT_LAYOUT.rail);
    expect(sanitizeHomeWidgetRail(null, ['waiting-on-you'])).toEqual(
      DEFAULT_LAYOUT.rail,
    );
  });

  it('returns a copy of the default rail, not the default itself', () => {
    sanitizeHomeWidgetRail(null).push('waiting-on-you');
    expect(sanitizeHomeWidgetRail(null)).toEqual(DEFAULT_LAYOUT.rail);
  });

  it('keeps a saved empty rail empty: the person chose no rail', () => {
    expect(sanitizeHomeWidgetRail([])).toEqual([]);
    expect(sanitizeHomeWidgetRail([], null)).toEqual([]);
    expect(sanitizeHomeWidgetRail([], [])).toEqual([]);
    expect(sanitizeHomeWidgetRail([], [...HOME_WIDGET_KEYS])).toEqual([]);
  });

  it('keeps known keys once, in the saved order', () => {
    expect(
      sanitizeHomeWidgetRail([
        'waiting-on-you',
        'your-spaces',
        'calls',
        'waiting-on-you',
      ]),
    ).toEqual(['waiting-on-you', 'calls']);
  });

  it('keeps a widget added after the save in its default column, My wallet in the one Calls has', () => {
    // Saved before My wallet, Calls and Across the platform existed.
    expect(
      sanitizeHomeWidgetRail(
        [],
        ['waiting-on-you', 'my-adventures', 'relevant-signals'],
      ),
    ).toEqual(['my-wallet', 'calls', 'across-the-platform']);
    // Saved before My wallet existed, with the rail as it was by default.
    expect(
      sanitizeHomeWidgetRail(
        ['calls', 'across-the-platform'],
        [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'calls',
          'across-the-platform',
        ],
      ),
    ).toEqual(['calls', 'across-the-platform', 'my-wallet']);
    // Saved with Calls moved to the main column, before Across the platform:
    // My wallet stays with Calls.
    expect(
      sanitizeHomeWidgetRail(
        ['waiting-on-you'],
        ['waiting-on-you', 'my-adventures', 'relevant-signals', 'calls'],
      ),
    ).toEqual(['waiting-on-you', 'across-the-platform']);
  });

  it('does not list a new default-rail widget twice', () => {
    expect(
      sanitizeHomeWidgetRail(
        ['across-the-platform'],
        [
          'waiting-on-you',
          'my-adventures',
          'relevant-signals',
          'my-wallet',
          'calls',
        ],
      ),
    ).toEqual(['across-the-platform']);
  });
});

describe('sanitizeHomeWidgetHiddenMobile', () => {
  it('keeps known keys once', () => {
    expect(
      sanitizeHomeWidgetHiddenMobile([
        'calls',
        'your-spaces',
        'calls',
        'my-adventures',
      ]),
    ).toEqual(['calls', 'my-adventures']);
    expect(sanitizeHomeWidgetHiddenMobile()).toEqual([]);
    expect(sanitizeHomeWidgetHiddenMobile(null, null)).toEqual([]);
  });

  it('drops a widget that is hidden everywhere', () => {
    expect(
      sanitizeHomeWidgetHiddenMobile(
        ['calls', 'my-adventures', 'relevant-signals'],
        ['my-adventures', 'your-spaces', 'waiting-on-you'],
      ),
    ).toEqual(['calls', 'relevant-signals']);
  });
});

describe('isUnsetHomeLayout', () => {
  it('is true when nothing was ever saved', () => {
    expect(isUnsetHomeLayout(null)).toBe(true);
    expect(isUnsetHomeLayout(undefined)).toBe(true);
    expect(isUnsetHomeLayout({})).toBe(true);
    expect(
      isUnsetHomeLayout({
        order: null,
        hidden: null,
        rail: null,
        hiddenMobile: null,
      }),
    ).toBe(true);
    expect(isUnsetHomeLayout({ theme: 'dark' })).toBe(true);
  });

  it('is true for a stored value that is not an object', () => {
    expect(isUnsetHomeLayout('calls')).toBe(true);
    expect(isUnsetHomeLayout(42)).toBe(true);
    expect(isUnsetHomeLayout(true)).toBe(true);
    expect(isUnsetHomeLayout(['calls'])).toBe(true);
  });

  it('is false as soon as one list was saved, even an empty one', () => {
    expect(isUnsetHomeLayout({ order: [] })).toBe(false);
    expect(isUnsetHomeLayout({ hidden: ['calls'] })).toBe(false);
    expect(isUnsetHomeLayout({ rail: [] })).toBe(false);
    expect(isUnsetHomeLayout({ hiddenMobile: [] })).toBe(false);
  });
});

describe('normalizeHomeLayout', () => {
  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty object', {}],
    ['a string', 'calls'],
    ['an empty string', ''],
    ['an array', ['calls', 'waiting-on-you']],
    ['a number', 42],
    ['NaN', Number.NaN],
    ['a boolean', true],
    ['an object with other fields only', { theme: 'dark' }],
  ])('returns the default layout for %s without throwing', (_label, stored) => {
    expect(() => normalizeHomeLayout(stored)).not.toThrow();
    expect(normalizeHomeLayout(stored)).toEqual(DEFAULT_LAYOUT);
  });

  it('reads unreadable lists inside an object as never saved', () => {
    const stored = {
      order: 'calls',
      hidden: 5,
      rail: { calls: true },
      hiddenMobile: [null, 7, { key: 'calls' }, 'calls'],
    };
    expect(() => normalizeHomeLayout(stored)).not.toThrow();
    expect(normalizeHomeLayout(stored)).toEqual({
      ...DEFAULT_LAYOUT,
      hiddenMobile: ['calls'],
    });
  });

  it('fills the lists a partial layout leaves out with the defaults', () => {
    expect(normalizeHomeLayout({ hidden: ['calls'] })).toEqual({
      ...DEFAULT_LAYOUT,
      hidden: ['calls'],
    });
    expect(normalizeHomeLayout({ rail: [] })).toEqual({
      ...DEFAULT_LAYOUT,
      rail: [],
    });
    expect(
      normalizeHomeLayout({ order: [...HOME_WIDGET_KEYS].reverse() }),
    ).toEqual({
      ...DEFAULT_LAYOUT,
      order: [...HOME_WIDGET_KEYS].reverse(),
    });
  });

  it('sanitizes every list of a saved layout together', () => {
    expect(
      normalizeHomeLayout({
        order: ['calls', 'waiting-on-you', 'your-spaces', 'calls'],
        hidden: ['calls', 'quests'],
        rail: ['waiting-on-you'],
        hiddenMobile: ['calls', 'my-adventures', 'my-adventures'],
      }),
    ).toEqual({
      order: [
        'spaces-for-you',
        'my-wallet',
        'calls',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'across-the-platform',
      ],
      // Across the platform was not in the saved order: off, as it is by
      // default.
      hidden: ['calls', 'across-the-platform'],
      // And in its default column. My wallet was not in it either: the
      // column of Calls, which is the main one.
      rail: ['waiting-on-you', 'across-the-platform'],
      // Calls is off everywhere, so it is not a mobile-only hide.
      hiddenMobile: ['my-adventures'],
    });
  });

  it('gives back the same layout when it is normalized again', () => {
    const once = normalizeHomeLayout({
      order: ['calls', 'waiting-on-you'],
      hidden: ['relevant-signals'],
      rail: [],
      hiddenMobile: ['calls'],
    });
    expect(normalizeHomeLayout(once)).toEqual(once);
  });

  it('does not change what it was given', () => {
    const stored = {
      order: ['calls', 'calls', 'your-spaces'],
      hidden: ['calls'],
      rail: [],
      hiddenMobile: ['calls'],
    };
    const before = JSON.parse(JSON.stringify(stored)) as unknown;
    normalizeHomeLayout(stored);
    expect(stored).toEqual(before);
  });
});

describe('homeLayoutsEqual', () => {
  it('is true for the same layout', () => {
    expect(homeLayoutsEqual(defaultHomeLayout(), defaultHomeLayout())).toBe(
      true,
    );
  });

  it('is false when the order differs', () => {
    expect(
      homeLayoutsEqual(
        layout(),
        layout({
          order: [
            'my-adventures',
            'waiting-on-you',
            'relevant-signals',
            'calls',
            'across-the-platform',
          ],
        }),
      ),
    ).toBe(false);
  });

  it('reads hidden, rail and the mobile hides as sets', () => {
    expect(
      homeLayoutsEqual(
        layout({
          hidden: ['calls', 'my-adventures'],
          rail: ['calls', 'across-the-platform'],
          hiddenMobile: ['waiting-on-you', 'relevant-signals'],
        }),
        layout({
          hidden: ['my-adventures', 'calls'],
          rail: ['across-the-platform', 'calls'],
          hiddenMobile: ['relevant-signals', 'waiting-on-you'],
        }),
      ),
    ).toBe(true);
  });

  it('is false when hidden, rail or the mobile hides differ', () => {
    expect(homeLayoutsEqual(layout(), layout({ hidden: ['calls'] }))).toBe(
      false,
    );
    expect(homeLayoutsEqual(layout(), layout({ rail: ['calls'] }))).toBe(false);
    expect(
      homeLayoutsEqual(
        layout({ rail: ['calls', 'across-the-platform'] }),
        layout({ rail: ['calls', 'waiting-on-you'] }),
      ),
    ).toBe(false);
    expect(
      homeLayoutsEqual(layout(), layout({ hiddenMobile: ['calls'] })),
    ).toBe(false);
  });
});

describe('visibleHomeWidgets', () => {
  const saved = layout({
    order: [
      'calls',
      'waiting-on-you',
      'my-adventures',
      'across-the-platform',
      'relevant-signals',
    ],
    hidden: ['my-adventures'],
    hiddenMobile: ['calls', 'relevant-signals'],
  });

  it('lists the widgets that are on, in order, ignoring the mobile hides', () => {
    const expected = [
      'calls',
      'waiting-on-you',
      'across-the-platform',
      'relevant-signals',
    ];
    expect(visibleHomeWidgets(saved)).toEqual(expected);
    expect(visibleHomeWidgets(saved, {})).toEqual(expected);
    expect(visibleHomeWidgets(saved, { mobile: false })).toEqual(expected);
  });

  it('also drops the mobile-only hides on a phone', () => {
    expect(visibleHomeWidgets(saved, { mobile: true })).toEqual([
      'waiting-on-you',
      'across-the-platform',
    ]);
  });

  it('lists nothing when every widget is off', () => {
    expect(
      visibleHomeWidgets(layout({ hidden: [...HOME_WIDGET_KEYS] })),
    ).toEqual([]);
  });
});

describe('homeLayoutColumns', () => {
  it('splits the default layout into main and rail', () => {
    expect(homeLayoutColumns(defaultHomeLayout())).toEqual({
      main: [
        'spaces-for-you',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ],
      // Across the platform is off by default.
      rail: ['my-wallet', 'calls'],
    });
  });

  it('keeps the relative order of each column, whatever order the rail was saved in', () => {
    expect(
      homeLayoutColumns(
        layout({
          order: [
            'across-the-platform',
            'relevant-signals',
            'calls',
            'waiting-on-you',
            'my-adventures',
          ],
          rail: ['calls', 'across-the-platform'],
        }),
      ),
    ).toEqual({
      main: ['relevant-signals', 'waiting-on-you', 'my-adventures'],
      rail: ['across-the-platform', 'calls'],
    });
  });

  it('puts everything in main when the rail is empty', () => {
    expect(homeLayoutColumns(layout({ rail: [] }))).toEqual({
      main: DEFAULT_LAYOUT.order,
      rail: [],
    });
  });

  it('leaves hidden widgets out of both columns, and ignores the mobile hides', () => {
    expect(
      homeLayoutColumns(
        layout({
          hidden: ['my-adventures', 'calls'],
          hiddenMobile: ['waiting-on-you', 'across-the-platform'],
        }),
      ),
    ).toEqual({
      main: [
        'spaces-for-you',
        'waiting-on-you',
        'my-drafts',
        'relevant-signals',
      ],
      rail: ['my-wallet', 'across-the-platform'],
    });
  });
});

describe('resolveHomeColumns', () => {
  const saved = layout({
    order: [
      'calls',
      'waiting-on-you',
      'my-adventures',
      'across-the-platform',
      'relevant-signals',
    ],
    hidden: ['my-adventures'],
    rail: ['calls', 'across-the-platform'],
    hiddenMobile: ['calls'],
  });

  it('stacks one column on a phone, without hidden and mobile-hidden widgets', () => {
    const expected = {
      main: ['waiting-on-you', 'across-the-platform', 'relevant-signals'],
      rail: [],
    };
    expect(resolveHomeColumns(saved, { mobile: true, wide: false })).toEqual(
      expected,
    );
    // A phone never gets the rail, whatever width was measured.
    expect(resolveHomeColumns(saved, { mobile: true, wide: true })).toEqual(
      expected,
    );
  });

  it('stacks one column on a narrow desktop, without applying the mobile hides', () => {
    expect(resolveHomeColumns(saved, { mobile: false, wide: false })).toEqual({
      main: [
        'calls',
        'waiting-on-you',
        'across-the-platform',
        'relevant-signals',
      ],
      rail: [],
    });
  });

  it('gives two columns on a wide desktop', () => {
    expect(resolveHomeColumns(saved, { mobile: false, wide: true })).toEqual({
      main: ['waiting-on-you', 'relevant-signals'],
      rail: ['calls', 'across-the-platform'],
    });
  });

  it('has no rail when every rail widget is hidden', () => {
    expect(
      resolveHomeColumns(
        layout({ hidden: ['my-wallet', 'calls', 'across-the-platform'] }),
        { mobile: false, wide: true },
      ),
    ).toEqual({
      main: [
        'spaces-for-you',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
      ],
      rail: [],
    });
  });

  it('has no rail when the person saved an empty one', () => {
    expect(
      resolveHomeColumns(layout({ rail: [] }), { mobile: false, wide: true }),
    ).toEqual({ main: DEFAULT_LAYOUT.order, rail: [] });
  });
});

describe('homeWidgetSlot', () => {
  it('says which column a widget renders in', () => {
    const saved = layout({ rail: ['waiting-on-you'] });
    expect(homeWidgetSlot(saved, 'waiting-on-you')).toBe('rail');
    expect(homeWidgetSlot(saved, 'calls')).toBe('main');
    expect(homeWidgetSlot(defaultHomeLayout(), 'calls')).toBe('rail');
    expect(homeWidgetSlot(defaultHomeLayout(), 'my-wallet')).toBe('rail');
    expect(homeWidgetSlot(defaultHomeLayout(), 'my-adventures')).toBe('main');
  });
});

describe('moveVisibleHomeWidget', () => {
  it('moves a widget one step up or down', () => {
    expect(
      moveVisibleHomeWidget(defaultHomeLayout(), 'my-adventures', -1).order,
    ).toEqual([
      'spaces-for-you',
      'my-adventures',
      'waiting-on-you',
      'my-drafts',
      'relevant-signals',
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
    expect(
      moveVisibleHomeWidget(defaultHomeLayout(), 'my-adventures', 1).order,
    ).toEqual([
      'spaces-for-you',
      'waiting-on-you',
      'my-drafts',
      'my-adventures',
      'relevant-signals',
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
  });

  it('steps over hidden widgets, which keep their place in the saved order', () => {
    const saved = layout({
      hidden: [
        'my-adventures',
        'my-drafts',
        'spaces-for-you',
        'my-wallet',
        'calls',
      ],
    });
    expect(moveVisibleHomeWidget(saved, 'relevant-signals', -1).order).toEqual([
      'spaces-for-you',
      'relevant-signals',
      'my-adventures',
      'my-drafts',
      'waiting-on-you',
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
    expect(moveVisibleHomeWidget(saved, 'relevant-signals', 1).order).toEqual([
      'spaces-for-you',
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'across-the-platform',
      'my-wallet',
      'calls',
      'relevant-signals',
    ]);
  });

  it('changes only the order, and not the layout it was given', () => {
    const saved = layout({
      hidden: ['my-adventures'],
      rail: ['calls'],
      hiddenMobile: ['calls'],
    });
    const moved = moveVisibleHomeWidget(saved, 'calls', 1);
    expect(moved).toEqual({
      ...saved,
      order: [
        'spaces-for-you',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'across-the-platform',
        'calls',
      ],
    });
    expect(saved.order).toEqual(DEFAULT_LAYOUT.order);
  });

  it('does nothing at either end', () => {
    const saved = layout();
    expect(moveVisibleHomeWidget(saved, 'spaces-for-you', -1)).toBe(saved);
    expect(moveVisibleHomeWidget(saved, 'across-the-platform', 1)).toBe(saved);
  });

  it('counts the ends among the visible widgets only', () => {
    const saved = layout({
      hidden: ['spaces-for-you', 'waiting-on-you', 'across-the-platform'],
    });
    expect(moveVisibleHomeWidget(saved, 'my-adventures', -1)).toBe(saved);
    expect(moveVisibleHomeWidget(saved, 'calls', 1)).toBe(saved);
    // By default Across the platform is off, so Calls is the last one.
    const byDefault = defaultHomeLayout();
    expect(moveVisibleHomeWidget(byDefault, 'calls', 1)).toBe(byDefault);
  });

  it('does nothing for a hidden widget', () => {
    const saved = layout({ hidden: ['relevant-signals'] });
    expect(moveVisibleHomeWidget(saved, 'relevant-signals', -1)).toBe(saved);
    expect(moveVisibleHomeWidget(saved, 'relevant-signals', 1)).toBe(saved);
  });

  it('still moves a widget that is hidden on mobile only', () => {
    const saved = layout({ hiddenMobile: ['calls'] });
    expect(moveVisibleHomeWidget(saved, 'calls', -1).order).toEqual([
      'spaces-for-you',
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'calls',
      'my-wallet',
      'across-the-platform',
    ]);
  });
});

describe('setHomeWidgetHidden', () => {
  it('turns a widget off and on again', () => {
    const off = setHomeWidgetHidden(defaultHomeLayout(), 'calls', true);
    expect(off).toEqual({
      ...DEFAULT_LAYOUT,
      hidden: ['across-the-platform', 'calls'],
    });
    expect(setHomeWidgetHidden(off, 'calls', false)).toEqual(DEFAULT_LAYOUT);
  });

  it('turns Across the platform on from the default, in the rail, and keeps it on', () => {
    const on = setHomeWidgetHidden(
      defaultHomeLayout(),
      'across-the-platform',
      false,
    );
    expect(on.hidden).toEqual([]);
    expect(homeLayoutColumns(on).rail).toEqual([
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
    // Saved and read again: the person's choice, not the default.
    expect(normalizeHomeLayout(on)).toEqual(on);
    expect(isUnsetHomeLayout(on)).toBe(false);
  });

  it('does not list a widget twice when it is hidden again', () => {
    const off = setHomeWidgetHidden(
      layout({ hidden: ['calls', 'my-adventures'] }),
      'calls',
      true,
    );
    expect(off.hidden).toEqual(['my-adventures', 'calls']);
  });

  it('clears the mobile-only hide of a widget that is turned off everywhere', () => {
    const saved = layout({ hiddenMobile: ['calls', 'my-adventures'] });
    const off = setHomeWidgetHidden(saved, 'calls', true);
    expect(off.hidden).toEqual(['calls']);
    expect(off.hiddenMobile).toEqual(['my-adventures']);
    // Turning it back on does not bring the mobile-only hide back.
    expect(setHomeWidgetHidden(off, 'calls', false).hiddenMobile).toEqual([
      'my-adventures',
    ]);
  });

  it('keeps order and rail, and does not change the layout it was given', () => {
    const saved = layout({ hiddenMobile: ['calls'] });
    const off = setHomeWidgetHidden(saved, 'calls', true);
    expect(off.order).toEqual(DEFAULT_LAYOUT.order);
    expect(off.rail).toEqual(DEFAULT_LAYOUT.rail);
    expect(saved).toEqual({
      ...DEFAULT_LAYOUT,
      hidden: [],
      hiddenMobile: ['calls'],
    });
  });
});

describe('setHomeWidgetRail', () => {
  it('moves a widget into the rail and back to main', () => {
    const inRail = setHomeWidgetRail(
      defaultHomeLayout(),
      'waiting-on-you',
      true,
    );
    expect(inRail).toEqual({
      ...DEFAULT_LAYOUT,
      rail: ['my-wallet', 'calls', 'across-the-platform', 'waiting-on-you'],
    });
    expect(homeWidgetSlot(inRail, 'waiting-on-you')).toBe('rail');
    expect(setHomeWidgetRail(inRail, 'waiting-on-you', false)).toEqual(
      DEFAULT_LAYOUT,
    );
  });

  it('does not list a widget twice, and can empty the rail', () => {
    expect(setHomeWidgetRail(defaultHomeLayout(), 'calls', true).rail).toEqual([
      'my-wallet',
      'across-the-platform',
      'calls',
    ]);
    const emptied = setHomeWidgetRail(
      setHomeWidgetRail(
        setHomeWidgetRail(defaultHomeLayout(), 'calls', false),
        'across-the-platform',
        false,
      ),
      'my-wallet',
      false,
    );
    expect(emptied.rail).toEqual([]);
    expect(setHomeWidgetRail(emptied, 'calls', false).rail).toEqual([]);
  });

  it('does not change the layout it was given', () => {
    const saved = defaultHomeLayout();
    setHomeWidgetRail(saved, 'waiting-on-you', true);
    expect(saved).toEqual(DEFAULT_LAYOUT);
  });
});

describe('setHomeWidgetHiddenMobile', () => {
  it('hides a widget on mobile only, and shows it again', () => {
    const off = setHomeWidgetHiddenMobile(defaultHomeLayout(), 'calls', true);
    expect(off).toEqual({ ...DEFAULT_LAYOUT, hiddenMobile: ['calls'] });
    expect(visibleHomeWidgets(off)).toContain('calls');
    expect(visibleHomeWidgets(off, { mobile: true })).not.toContain('calls');
    expect(setHomeWidgetHiddenMobile(off, 'calls', false)).toEqual(
      DEFAULT_LAYOUT,
    );
  });

  it('does not list a widget twice', () => {
    const saved = layout({ hiddenMobile: ['calls', 'my-adventures'] });
    expect(
      setHomeWidgetHiddenMobile(saved, 'calls', true).hiddenMobile,
    ).toEqual(['my-adventures', 'calls']);
  });

  it('cannot mobile-hide a widget that is hidden everywhere', () => {
    const saved = layout({ hidden: ['calls'] });
    expect(setHomeWidgetHiddenMobile(saved, 'calls', true)).toEqual(saved);
    expect(
      setHomeWidgetHiddenMobile(saved, 'my-adventures', true).hiddenMobile,
    ).toEqual(['my-adventures']);
  });

  it('does not change the layout it was given', () => {
    const saved = defaultHomeLayout();
    setHomeWidgetHiddenMobile(saved, 'calls', true);
    expect(saved).toEqual(DEFAULT_LAYOUT);
  });
});
