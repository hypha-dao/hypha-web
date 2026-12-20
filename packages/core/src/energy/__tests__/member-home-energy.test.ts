import { describe, expect, it } from 'vitest';

import { stringToHex } from 'viem';

import {
  MEMBER_ENERGY_MEMBERSHIP_SWR,
  bankQrPayload,
  buildMemberEnergyFigures,
  formatStablecoinMicro,
  memberEnergyHomeIncludeTelemetry,
  memberEnergyHomePath,
  memberProductionFromSources,
  membershipOnlyEnergyCommunity,
  oweEurosFromKwh,
  pickActivatedBankAccount,
  walletQrPayload,
} from '../member-home-energy';

const schoolId = stringToHex('PONTA_SCHOOL_PV', { size: 32 });
const aptId = stringToHex('PONTA_APT_PV', { size: 32 });
const batteryId = stringToHex('PONTA_COMMUNITY_BATTERY', { size: 32 });

const pontaSources = [
  {
    sourceId: schoolId,
    sourceLabel: 'PONTA_SCHOOL_PV',
    sourceDisplayName: 'Ponta do Sol School Solar',
    sourceType: 'SOLAR',
  },
  {
    sourceId: aptId,
    sourceLabel: 'PONTA_APT_PV',
    sourceDisplayName: 'Ponta Apartment Solar',
    sourceType: 'SOLAR',
  },
  {
    sourceId: batteryId,
    sourceLabel: 'PONTA_COMMUNITY_BATTERY',
    sourceDisplayName: 'Ponta Community Battery',
    sourceType: 'BATTERY',
  },
];

const meters = [
  { meterId: 1, valuesKwh: [10, 4] },
  { meterId: 2, valuesKwh: [3, 1] },
  { meterId: 9, valuesKwh: [100, 80] },
];

describe('buildMemberEnergyFigures', () => {
  it('uses this month and last month of the member meters', () => {
    const figures = buildMemberEnergyFigures({
      telemetryEnabled: true,
      consumptionKwh: [200, 90],
      consumptionByMeter: meters,
      productionBySource: [{ valuesKwh: [40, 20] }],
      deviceIds: [1, 2],
      ownerships: [{ ownershipBps: '10000' }],
      sourceCount: 1,
      pricePerKwhCt: 10n,
      debtMicro: '18400000',
    });

    expect(figures.youUsedKwh).toBe(5);
    expect(figures.youMadeKwh).toBe(20);
    expect(figures.communityUsedKwh).toBe(90);
    expect(figures.communityMadeKwh).toBe(20);
    expect(figures.oweThisMonth).toBe('0.50');
    expect(figures.oweLastMonth).toBe('1.30');
    expect(figures.settleAmount).toBe('18.40');
  });

  it('leaves usage unknown when meters exist but telemetry has no meter series', () => {
    const figures = buildMemberEnergyFigures({
      telemetryEnabled: true,
      consumptionKwh: [200, 90],
      consumptionByMeter: [],
      productionBySource: [{ valuesKwh: [40, 20] }],
      deviceIds: [1],
      ownerships: [{ ownershipBps: '2500' }],
      sourceCount: 2,
      pricePerKwhCt: 10n,
      debtMicro: '0',
    });

    expect(figures.youUsedKwh).toBeNull();
    expect(figures.oweThisMonth).toBeNull();
    expect(figures.youMadeKwh).toBe(2.5);
    expect(figures.communityUsedKwh).toBe(90);
  });

  it('leaves usage unknown when telemetry only has other members meters', () => {
    const figures = buildMemberEnergyFigures({
      telemetryEnabled: true,
      consumptionKwh: [200, 90],
      consumptionByMeter: [{ meterId: 9, valuesKwh: [80, 40] }],
      productionBySource: [{ valuesKwh: [40, 20] }],
      deviceIds: [1],
      ownerships: [{ ownershipBps: '10000' }],
      sourceCount: 1,
      pricePerKwhCt: 10n,
      debtMicro: '0',
    });

    expect(figures.youUsedKwh).toBeNull();
    expect(figures.oweThisMonth).toBeNull();
  });

  it('uses member-scoped consumption when meter series are missing', () => {
    const figures = buildMemberEnergyFigures({
      telemetryEnabled: true,
      consumptionKwh: [200, 90],
      consumptionByMeter: [],
      productionBySource: [{ valuesKwh: [40, 20] }],
      memberConsumptionKwh: [12.5, 4.25],
      deviceIds: [1],
      ownerships: [{ ownershipBps: '2500' }],
      sourceCount: 2,
      pricePerKwhCt: 10n,
      debtMicro: '0',
    });

    expect(figures.youUsedKwh).toBe(4.25);
    expect(figures.oweThisMonth).toBe('0.42');
    expect(figures.oweLastMonth).toBe('1.25');
  });

  it('keeps Azure youMade at the all-sources share when battery is in production', () => {
    const figures = buildMemberEnergyFigures({
      telemetryEnabled: true,
      consumptionKwh: [0, 0],
      consumptionByMeter: meters,
      productionBySource: [
        { meterId: 1, label: 'Source 1', valuesKwh: [0, 100] },
        { meterId: 2, label: 'Source 2', valuesKwh: [0, 50] },
      ],
      deviceIds: [1, 2],
      ownerships: [{ ownershipBps: '2500' }, { ownershipBps: '2500' }],
      sources: [pontaSources[0]!, pontaSources[2]!],
      sourceCount: 2,
      provider: 'azure',
      pricePerKwhCt: 10n,
      debtMicro: '0',
    });

    expect(figures.youMadeKwh).toBe(37.5);
    expect(figures.communityMadeKwh).toBe(150);
  });

  it('leaves usage empty when telemetry is off and still reports the debt', () => {
    const figures = buildMemberEnergyFigures({
      telemetryEnabled: false,
      consumptionKwh: [],
      consumptionByMeter: [],
      productionBySource: [],
      deviceIds: null,
      ownerships: [],
      sourceCount: 0,
      pricePerKwhCt: null,
      debtMicro: '0',
    });

    expect(figures.youUsedKwh).toBeNull();
    expect(figures.oweThisMonth).toBeNull();
    expect(figures.settleAmount).toBe('0.00');
  });
});

describe('memberProductionFromSources', () => {
  it('applies different bps to school solar vs apartment solar', () => {
    const schoolHeavy = memberProductionFromSources({
      productionBySource: [
        {
          meterId: 9001,
          label: 'Ponta do Sol School Solar',
          valuesKwh: [100, 40],
        },
        {
          meterId: 9002,
          label: 'Ponta Apartment Solar',
          valuesKwh: [200, 80],
        },
      ],
      batteryDischargeBySource: [
        {
          meterId: 9003,
          label: 'Ponta Community Battery',
          valuesKwh: [50, 10],
        },
      ],
      ownerships: [
        { sourceId: schoolId, ownershipBps: '5000' },
        { sourceId: aptId, ownershipBps: '1000' },
        { sourceId: batteryId, ownershipBps: '3000' },
      ],
      sources: pontaSources,
      sourceCount: 3,
      provider: 'hypha-api',
    });

    // 50% of school 100/40 + 10% of apartment 200/80. Battery discharge is
    // stored energy, not new generation, so 30% of 50/10 is not counted.
    expect(schoolHeavy.usedPerSource).toBe(true);
    expect(schoolHeavy.values).toEqual([70, 28]);

    const apartmentHeavy = memberProductionFromSources({
      productionBySource: [
        {
          meterId: 9001,
          label: 'Ponta do Sol School Solar',
          valuesKwh: [100],
        },
        {
          meterId: 9002,
          label: 'Ponta Apartment Solar',
          valuesKwh: [200],
        },
      ],
      ownerships: [
        { sourceId: schoolId, ownershipBps: '0' },
        { sourceId: aptId, ownershipBps: '2500' },
      ],
      sources: pontaSources,
      sourceCount: 3,
      provider: 'hypha-api',
    });

    expect(apartmentHeavy.values).toEqual([50]);
  });

  it('falls back to average bps of community production when series are unlabeled', () => {
    const produced = memberProductionFromSources({
      productionBySource: [{ valuesKwh: [40, 20] }],
      ownerships: [{ ownershipBps: '2500' }],
      sourceCount: 2,
      provider: 'hypha-api',
    });

    expect(produced.usedPerSource).toBe(false);
    expect(produced.values).toEqual([5, 2.5]);
  });

  it('excludes battery discharge from You produce', () => {
    const produced = memberProductionFromSources({
      productionBySource: [
        {
          meterId: 9001,
          label: 'Ponta do Sol School Solar',
          valuesKwh: [100, 40],
        },
      ],
      batteryDischargeBySource: [
        {
          meterId: 9003,
          label: 'Ponta Community Battery',
          valuesKwh: [50, 10],
        },
      ],
      ownerships: [
        { sourceId: schoolId, ownershipBps: '10000' },
        { sourceId: batteryId, ownershipBps: '10000' },
      ],
      sources: pontaSources,
      sourceCount: 3,
      provider: 'hypha-api',
    });

    expect(produced.usedPerSource).toBe(true);
    expect(produced.values).toEqual([100, 40]);
  });

  it('falls back when an owned solar source does not match by name', () => {
    const produced = memberProductionFromSources({
      productionBySource: [
        {
          meterId: 9001,
          label: 'Ponta do Sol School Solar',
          valuesKwh: [100],
        },
        {
          meterId: 9002,
          label: 'Unlisted rooftop array',
          valuesKwh: [200],
        },
      ],
      ownerships: [
        { sourceId: schoolId, ownershipBps: '5000' },
        { sourceId: aptId, ownershipBps: '1000' },
      ],
      sources: pontaSources,
      sourceCount: 3,
      provider: 'hypha-api',
    });

    expect(produced.usedPerSource).toBe(false);
    // Solar-only average: (5000+1000) / (10_000 * 2) * (100+200)
    expect(produced.values).toEqual([90]);
  });

  it('keeps all-sources share for Azure Source N production that includes battery', () => {
    const azureSources = [pontaSources[0]!, pontaSources[2]!];
    const produced = memberProductionFromSources({
      productionBySource: [
        { meterId: 1, label: 'Source 1', valuesKwh: [100] },
        { meterId: 2, label: 'Source 2', valuesKwh: [50] },
      ],
      ownerships: [{ ownershipBps: '2500' }, { ownershipBps: '2500' }],
      sources: azureSources,
      sourceCount: 2,
      provider: 'azure',
    });

    expect(produced.usedPerSource).toBe(false);
    // (2500+2500) / (10_000 * 2) * 150
    expect(produced.values).toEqual([37.5]);
  });

  it('does not drop battery from the Azure ownership denominator', () => {
    const azureSources = [pontaSources[0]!, pontaSources[2]!];
    const inflated = memberProductionFromSources({
      productionBySource: [
        { meterId: 1, label: 'Source 1', valuesKwh: [100] },
        { meterId: 2, label: 'Source 2', valuesKwh: [50] },
      ],
      ownerships: [{ ownershipBps: '2500' }, { ownershipBps: '2500' }],
      sources: azureSources,
      sourceCount: 2,
      provider: 'hypha-api',
    });

    // Solar-only shareCount 1 keeps both bps: 5000/10_000 * 150
    expect(inflated.values).toEqual([75]);
  });

  it('does not apply per-source name matching for Azure even when labels match', () => {
    const produced = memberProductionFromSources({
      productionBySource: [
        {
          meterId: 1,
          label: 'Ponta do Sol School Solar',
          valuesKwh: [100],
        },
        {
          meterId: 2,
          label: 'Ponta Community Battery',
          valuesKwh: [50],
        },
      ],
      ownerships: [
        { sourceId: schoolId, ownershipBps: '5000' },
        { sourceId: batteryId, ownershipBps: '0' },
      ],
      sources: [pontaSources[0]!, pontaSources[2]!],
      sourceCount: 2,
      provider: 'azure',
    });

    expect(produced.usedPerSource).toBe(false);
    // All-sources share: 5000 / (10_000 * 2) * 150. Per-source matching
    // would be 50% of school only = 50.
    expect(produced.values).toEqual([37.5]);
  });
});

describe('money and payment codes', () => {
  it('converts stablecoin micro units', () => {
    expect(formatStablecoinMicro('1000000')).toBe('1.00');
    expect(formatStablecoinMicro(null)).toBeNull();
  });

  it('prices usage in euro cents per kWh', () => {
    expect(oweEurosFromKwh(12.5, 20n)).toBe('2.50');
    expect(oweEurosFromKwh(null, 20n)).toBeNull();
  });

  it('builds a wallet address and a SEPA code for an activated account', () => {
    expect(walletQrPayload('0x' + 'ab'.repeat(20))).toMatch(/^0x/);
    expect(walletQrPayload('nope')).toBeNull();

    const bank = pickActivatedBankAccount([
      {
        status: 'deactivated',
        paymentRail: 'sepa',
        currency: 'eur',
        depositInstructions: { iban: 'DE89370400440532013000' },
      },
      {
        status: 'activated',
        paymentRail: 'sepa',
        currency: 'eur',
        depositInstructions: {
          iban: 'DE89 3704 0044 0532 0130 00',
          bic: 'COBADEFFXXX',
          account_holder_name: 'Oak Energy',
        },
      },
    ]);

    expect(bank?.iban).toContain('DE89');
    expect(bankQrPayload(bank, '18.40', 'Oak Energy')).toBe(
      [
        'BCD',
        '002',
        '1',
        'SCT',
        'COBADEFFXXX',
        'Oak Energy',
        'DE89370400440532013000',
        'EUR18.40',
        '',
        '',
      ].join('\n'),
    );
  });
});

describe('member energy home request helpers', () => {
  it('keeps the full telemetry path by default and a membership query when asked', () => {
    expect(memberEnergyHomePath('alice')).toBe(
      '/api/v1/people/alice/energy/home',
    );
    expect(memberEnergyHomePath('alice', { includeTelemetry: false })).toBe(
      '/api/v1/people/alice/energy/home?includeTelemetry=false',
    );
    expect(memberEnergyHomeIncludeTelemetry({ get: () => null })).toBe(true);
    expect(
      memberEnergyHomeIncludeTelemetry({
        get: (name: string) => (name === 'includeTelemetry' ? 'false' : null),
      }),
    ).toBe(false);
  });

  it('does not poll Azure telemetry for the app-wide energy tab', () => {
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR.includeTelemetry).toBe(false);
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR.refreshInterval).toBe(0);
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR.revalidateOnFocus).toBe(false);
  });

  it('returns a membership stub with the same community shape and empty figures', () => {
    const community = membershipOnlyEnergyCommunity({
      spaceSlug: 'ponta',
      spaceTitle: 'Ponta do Sol',
    });
    expect(community.spaceSlug).toBe('ponta');
    expect(community.youUsedKwh).toBeNull();
    expect(community.oweThisMonth).toBeNull();
    expect(community.bank).toBeNull();
  });
});
