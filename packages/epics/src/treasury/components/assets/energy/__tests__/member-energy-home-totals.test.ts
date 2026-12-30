import { describe, expect, it } from 'vitest';

import { homeTotals } from '../member-energy-home-totals';
import type { SpaceEnergyResponse } from '../../../../hooks/use-space-energy';

const space = {
  enabled: true,
  overview: {
    memberCount: 2,
    sourceCount: 2,
    communityFeeBps: null,
    aggregatorFeeBps: null,
    gridBalance: null,
    settledBalance: null,
    contractStablecoinBalance: null,
    zeroSumOk: null,
    zeroSumDelta: null,
  },
  sources: [
    {
      sourceId: '0x1111111111111111111111111111111111111111',
      sourceType: 'SOLAR',
      sourceLabel: 'Roof',
      sourceDisplayName: 'Roof',
      ownershipToken: '0x2222222222222222222222222222222222222222',
      basePricePerKwh: '0',
      active: true,
    },
    {
      sourceId: '0x3333333333333333333333333333333333333333',
      sourceType: 'BATTERY',
      sourceLabel: 'Battery',
      sourceDisplayName: 'Battery',
      ownershipToken: '0x4444444444444444444444444444444444444444',
      basePricePerKwh: '0',
      active: true,
    },
  ],
  memberDetails: [
    {
      address: '0xAaaAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaA',
      energyCreditBalance: null,
      debtInStablecoin: null,
      creditInStablecoin: null,
      ownerships: [
        {
          sourceId: '0x1111111111111111111111111111111111111111',
          sourceLabel: 'Roof',
          ownershipBps: 2500,
        },
        {
          sourceId: '0x3333333333333333333333333333333333333333',
          sourceLabel: 'Battery',
          ownershipBps: 1000,
        },
      ],
      deviceIds: [10],
    },
  ],
} as SpaceEnergyResponse;

const me = '0xAaaAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaA';
const other = '0xBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('homeTotals', () => {
  it('scales production by the member ownership share', () => {
    const home = homeTotals(
      space,
      me,
      [{ values: [100, 200] }, { values: [40, 60] }],
      [{ meterId: 10, valuesKwh: [20, 30] }],
    );

    expect(home.makeIsHome).toBe(true);
    expect(home.useIsHome).toBe(true);
    expect(home.paired).toBe(true);
    // 25% of solar + 10% of battery
    expect(home.make).toEqual([29, 56]);
    expect(home.use).toEqual([20, 30]);
  });

  it('does not fall back to community totals without a member match', () => {
    const home = homeTotals(
      space,
      other,
      [{ values: [100, 200] }, { values: [40, 60] }],
      [{ meterId: 10, valuesKwh: [20, 30] }],
    );

    expect(home.makeIsHome).toBe(false);
    expect(home.useIsHome).toBe(false);
    expect(home.make).toEqual([0, 0]);
    expect(home.use).toEqual([0, 0]);
  });

  it('matches a reading to the source with the same name, not the same index', () => {
    const home = homeTotals(
      space,
      me,
      [
        { label: 'Battery', values: [40, 60] },
        { label: 'Roof', values: [100, 200] },
      ],
      [],
      { provider: 'hypha-api' },
    );

    // 25% of Roof. Battery readings are discharge, not generation.
    expect(home.make).toEqual([25, 50]);
  });

  it('keeps an exact source match when another reading does not match', () => {
    const member = space.memberDetails?.[0];
    const home = homeTotals(
      {
        ...space,
        sources: [
          ...(space.sources ?? []),
          {
            sourceId: '0x5555555555555555555555555555555555555555',
            sourceType: 'SOLAR',
            sourceLabel: 'Field',
            sourceDisplayName: 'Field',
            ownershipToken: '0x6666666666666666666666666666666666666666',
            basePricePerKwh: '0',
            active: true,
          },
        ],
        memberDetails: member
          ? [
              {
                ...member,
                ownerships: [
                  {
                    sourceId: '0x1111111111111111111111111111111111111111',
                    sourceLabel: 'Roof',
                    ownershipBps: 10000,
                  },
                  {
                    sourceId: '0x3333333333333333333333333333333333333333',
                    sourceLabel: 'Battery',
                    ownershipBps: 1000,
                  },
                ],
              },
            ]
          : [],
      },
      me,
      [
        { label: 'Roof', values: [100] },
        { label: 'Field', values: [900] },
        { label: 'Battery 1', values: [0] },
      ],
      [],
      { provider: 'hypha-api' },
    );

    // Roof is owned at 100% of this reading. Field is not owned.
    // Battery 1 does not match a source name and contributes nothing.
    expect(home.make).toEqual([100]);
  });

  it('scales each named Ponta source by that source ownership bps', () => {
    const ponta = {
      ...space,
      sources: [
        {
          ...space.sources![0]!,
          sourceLabel: 'PONTA_SCHOOL_PV',
          sourceDisplayName: 'Ponta do Sol School Solar',
        },
        {
          ...space.sources![1]!,
          sourceLabel: 'PONTA_COMMUNITY_BATTERY',
          sourceDisplayName: 'Ponta Community Battery',
        },
      ],
    };
    const home = homeTotals(
      ponta,
      me,
      [{ label: 'Ponta do Sol School Solar', values: [100, 200] }],
      [{ meterId: 10, valuesKwh: [20, 30] }],
      {
        batteryDischarge: [
          { label: 'Ponta Community Battery', values: [40, 60] },
        ],
        provider: 'hypha-api',
      },
    );

    // 25% of school solar. Battery discharge is not new generation.
    expect(home.make).toEqual([25, 50]);
    expect(home.use).toEqual([20, 30]);
  });

  it('uses member-scoped consumption when meter breakdown is missing', () => {
    const home = homeTotals(
      space,
      me,
      [{ label: 'Roof', values: [100, 200] }],
      [],
      {
        memberConsumptionKwh: [8, 3],
        memberScope: me.toLowerCase(),
        provider: 'hypha-api',
      },
    );

    expect(home.useKnown).toBe(true);
    expect(home.useIsHome).toBe(true);
    expect(home.use).toEqual([8, 3]);
    expect(home.make).toEqual([25, 50]);
  });

  it('treats measured member consumption as known when device ids are missing', () => {
    const member = space.memberDetails?.[0];
    const home = homeTotals(
      {
        ...space,
        memberDetails: member ? [{ ...member, deviceIds: null }] : [],
      },
      me,
      [{ label: 'Roof', values: [100] }],
      [],
      {
        memberConsumptionKwh: [8],
        memberScope: me.toLowerCase(),
        provider: 'hypha-api',
      },
    );

    expect(home.useKnown).toBe(true);
    expect(home.useIsHome).toBe(true);
    expect(home.use).toEqual([8]);
  });

  it('keeps Azure Solar park / Battery series on the legacy ownership path', () => {
    const home = homeTotals(
      space,
      me,
      [
        { meterId: 9001, label: 'Solar park', values: [100, 200] },
        { meterId: 9002, label: 'Battery 1', values: [40, 60] },
      ],
      [{ meterId: 10, valuesKwh: [20, 30] }],
      { provider: 'azure' },
    );

    // memberMakeSeries: 25% of unmatched solar + 10% of unmatched battery.
    // Hypha name-matching would drop Battery 1 onto "Battery" and hide it.
    expect(home.make).toEqual([29, 56]);
    expect(home.use).toEqual([20, 30]);
  });

  it('does not treat Azure Source N meters as Hypha per-source production', () => {
    const production = [
      { meterId: 1, label: 'Source 1', values: [100] },
      { meterId: 2, label: 'Source 2', values: [50] },
    ];
    const azure = homeTotals(space, me, production, [], { provider: 'azure' });
    const hypha = homeTotals(space, me, production, [], {
      provider: 'hypha-api',
    });

    // Legacy unmatched "other" meters contribute nothing. Hypha solar-only
    // fallback would be 25% of 150 = 37.5.
    expect(azure.make).toEqual([0]);
    expect(hypha.make).toEqual([37.5]);
  });

  it('still computes ownership when meter readings are missing', () => {
    const home = homeTotals(
      space,
      me,
      [{ values: [80] }, { values: [20] }],
      [],
    );

    expect(home.makeIsHome).toBe(true);
    expect(home.useIsHome).toBe(false);
    expect(home.makeKnown).toBe(true);
    expect(home.useKnown).toBe(false);
    expect(home.make).toEqual([22]);
    expect(home.use).toEqual([0]);
  });

  it('scales a Community production series by average solar ownership share', () => {
    const home = homeTotals(
      space,
      me,
      [{ meterId: 0, label: 'Community', values: [100, 200] }],
      [],
      { provider: 'hypha-api' },
    );

    // Solar-only average: 25% of Roof. Battery bps are not generation.
    expect(home.make).toEqual([25, 50]);
    expect(home.makeIsHome).toBe(true);
    expect(home.useKnown).toBe(false);
    expect(home.useIsHome).toBe(false);
  });

  it('scales meter 0 as community production even when the label matches a source', () => {
    const member = space.memberDetails?.[0];
    const fieldId = '0x5555555555555555555555555555555555555555';
    const home = homeTotals(
      {
        ...space,
        sources: [
          ...(space.sources ?? []),
          {
            sourceId: fieldId,
            sourceType: 'SOLAR',
            sourceLabel: 'Field',
            sourceDisplayName: 'Field',
            ownershipToken: '0x6666666666666666666666666666666666666666',
            basePricePerKwh: '0',
            active: true,
          },
        ],
        memberDetails: member
          ? [
              {
                ...member,
                ownerships: [
                  ...(member.ownerships ?? []),
                  {
                    sourceId: fieldId,
                    sourceLabel: 'Field',
                    ownershipBps: 7500,
                  },
                ],
              },
            ]
          : [],
      },
      me,
      [{ meterId: 0, label: 'Roof', values: [100, 200] }],
      [{ meterId: 10, valuesKwh: [0, 0] }],
      { provider: 'hypha-api' },
    );

    // Community series, not 25% Roof: (2500+7500) / (10_000 * 2 solar) = 50%.
    expect(home.make).toEqual([50, 100]);
    expect(home.useKnown).toBe(true);
    expect(home.use).toEqual([0, 0]);
  });

  it('treats other members meters as unknown usage, not a measured zero', () => {
    const home = homeTotals(
      space,
      me,
      [{ label: 'Community', values: [100] }],
      [{ meterId: 9, valuesKwh: [40] }],
      { provider: 'hypha-api' },
    );

    expect(home.useKnown).toBe(false);
    expect(home.useIsHome).toBe(false);
    expect(home.use).toEqual([0]);
  });

  it('treats a failed ownership read as unknown, not zero ownership', () => {
    const member = space.memberDetails?.[0];
    const home = homeTotals(
      {
        ...space,
        memberDetails: member
          ? [{ ...member, ownerships: [], ownershipsOk: false }]
          : [],
      },
      me,
      [{ values: [100, 200] }, { values: [40, 60] }],
      [{ meterId: 10, valuesKwh: [20, 30] }],
    );

    expect(home.makeKnown).toBe(false);
    expect(home.makeIsHome).toBe(false);
    expect(home.paired).toBe(false);
    expect(home.make).toEqual([0, 0]);
    expect(home.useKnown).toBe(true);
    expect(home.use).toEqual([20, 30]);
  });

  it('keeps an empty meter list at zero without a Hypha.API feed, and a failed read unknown', () => {
    const member = space.memberDetails?.[0];
    if (!member) throw new Error('fixture member missing');

    const failed = homeTotals(
      { ...space, memberDetails: [{ ...member, deviceIds: null }] },
      me,
      [{ values: [100] }, { values: [40] }],
      [{ meterId: 10, valuesKwh: [20] }],
    );
    expect(failed.useKnown).toBe(false);
    expect(failed.useIsHome).toBe(false);
    expect(failed.use).toEqual([0]);
    expect(failed.makeKnown).toBe(true);

    const empty = homeTotals(
      { ...space, memberDetails: [{ ...member, deviceIds: [] }] },
      me,
      [{ values: [100] }, { values: [40] }],
      [{ meterId: 10, valuesKwh: [20] }],
    );
    expect(empty.useKnown).toBe(true);
    expect(empty.useIsHome).toBe(false);
    expect(empty.use).toEqual([0]);
  });
});

describe('homeTotals on Hypha.API communities', () => {
  const roof = space.sources![0]!;
  const netherlands = (
    deviceIds: number[] | null,
    ownershipBps = 10_000,
  ): SpaceEnergyResponse => ({
    ...space,
    memberAddressesOk: true,
    sources: [roof],
    memberDetails: [
      {
        ...space.memberDetails![0]!,
        ownerships: [
          { sourceId: roof.sourceId, sourceLabel: 'Roof', ownershipBps },
        ],
        deviceIds,
      },
    ],
  });
  const community = (values: number[]) => [
    { meterId: 0, label: 'Community', values },
  ];

  it('reports unknown figures for a viewer who is not an energy member', () => {
    const home = homeTotals(
      netherlands([1]),
      other,
      community([100, 200]),
      [{ meterId: 1, valuesKwh: [20, 30] }],
      { provider: 'hypha-api' },
    );

    expect(home.makeKnown).toBe(false);
    expect(home.useKnown).toBe(false);
    expect(home.paired).toBe(false);
    expect(home.note).toBe('notMember');
  });

  it('does not claim non-membership when the roster failed or nobody is signed in', () => {
    const extras = { provider: 'hypha-api' as const };
    const rosterFailed = homeTotals(
      { ...netherlands([1]), memberAddressesOk: false, memberDetails: [] },
      me,
      community([100]),
      [],
      extras,
    );
    const signedOut = homeTotals(
      netherlands([1]),
      undefined,
      community([100]),
      [],
      extras,
    );

    expect(rosterFailed.note).toBeUndefined();
    expect(signedOut.note).toBeUndefined();
  });

  it('reports unknown consumption for a member with no meter, and keeps a genuine zero production', () => {
    const home = homeTotals(netherlands([]), me, community([0, 0]), [], {
      provider: 'hypha-api',
    });

    expect(home.useKnown).toBe(false);
    expect(home.note).toBe('noMeter');
    expect(home.makeKnown).toBe(true);
    expect(home.makeIsHome).toBe(true);
    expect(home.make).toEqual([0, 0]);
  });

  it('still scales production by ownership for a member with no meter', () => {
    const home = homeTotals(
      netherlands([], 2_500),
      me,
      community([100, 200]),
      [],
      { provider: 'hypha-api' },
    );

    expect(home.make).toEqual([25, 50]);
    expect(home.note).toBe('noMeter');
  });

  it('does not blame a missing meter when the meter read failed', () => {
    const home = homeTotals(netherlands(null), me, community([0]), [], {
      provider: 'hypha-api',
    });

    expect(home.useKnown).toBe(false);
    expect(home.note).toBeUndefined();
  });

  it('uses member consumption for a metered member when the scope matches in any case', () => {
    for (const memberScope of [me.toLowerCase(), me]) {
      const home = homeTotals(netherlands([1]), me, community([0, 0]), [], {
        memberConsumptionKwh: [27.5, 12.25],
        memberScope,
        provider: 'hypha-api',
      });

      expect(home.useKnown).toBe(true);
      expect(home.useIsHome).toBe(true);
      expect(home.use.reduce((total, value) => total + value, 0)).toBe(39.75);
      expect(home.note).toBeUndefined();
    }
  });

  it('ignores member consumption scoped to another wallet or to none', () => {
    for (const memberScope of [other.toLowerCase(), undefined]) {
      const extras = {
        memberConsumptionKwh: [27.5],
        memberScope,
        provider: 'hypha-api' as const,
      };
      const metered = homeTotals(
        netherlands([1]),
        me,
        community([0]),
        [],
        extras,
      );
      expect(metered.useKnown).toBe(false);
      expect(metered.use).toEqual([0]);

      const unmetered = homeTotals(
        netherlands([]),
        me,
        community([0]),
        [],
        extras,
      );
      expect(unmetered.useKnown).toBe(false);
      expect(unmetered.note).toBe('noMeter');
    }
  });

  it('keeps zeros for non-members and unmetered members on Azure', () => {
    const extras = { provider: 'azure' as const };
    for (const home of [
      homeTotals(netherlands([1]), other, community([100]), [], extras),
      homeTotals(netherlands([]), me, community([100]), [], extras),
    ]) {
      expect(home.makeKnown).toBe(true);
      expect(home.useKnown).toBe(true);
      expect(home.note).toBeUndefined();
    }
  });
});
