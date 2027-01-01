import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { PROPOSAL_DRAFT_TYPES } from '../../proposal-drafts/registry';
import {
  PROPOSAL_DRAFT_TYPE_KEYS,
  type ProposalDraftTypeKey,
} from '../../proposal-drafts/types';
import {
  createAddEnergyMemberFormSchema,
  createChangeEnergyOptimizationFormSchema,
  createEnableEnergyCommunityFormSchema,
  createEnergyOptimizationSchema,
  createEnergySharingFormSchema,
  createIssueNewTokenFormSchema,
  createPercentageStringSchema,
  createRegisterEnergySourceFormSchema,
  createUpdateIssuedTokenFormSchema,
  createWhitelistEnergySettlementFormSchema,
  proposalFormSchema,
  schemaCollectiveAgreementForm,
  schemaDeployFundsForm,
  schemaPayForExpensesForm,
  schemaProposeContributionForm,
  schemaRatifyContextForm,
} from '../proposal-form-schemas';

const ADDRESS_A = '0x1111111111111111111111111111111111111111';
const ADDRESS_B = '0x2222222222222222222222222222222222222222';
/** A well-formed address that is in no member set used below. */
const ADDRESS_OUTSIDER = '0x9999999999999999999999999999999999999999';

type Path = Array<string | number>;

type Fixture = {
  /** Valid type-specific fields (the common ones are added by `validSample`). */
  fields: Record<string, unknown>;
  /**
   * One invalid type-specific value: the fields that replace those of `fields`, and where the
   * first issue is. `null` for a type whose form has no fields of its own.
   */
  invalid: { fields: Record<string, unknown>; path: Path } | null;
};

const payout = { amount: '10', token: ADDRESS_B };

const tokenFields = {
  name: 'Seeds',
  symbol: 'SEED',
  iconUrl: 'https://example.com/icon.png',
  type: 'utility',
  maxSupply: 0,
  decaySettings: { decayInterval: 2592000, decayPercentage: 1 },
  isVotingToken: false,
  enableProposalAutoMinting: true,
  enableTokenPrice: false,
};

const energyOptimization = {
  purpose1: 'SELF_CONSUMPTION',
  purpose2: 'MIN_CO2',
  purpose3: 'LOWEST_PRICE',
  socialEnabled: false,
};

const energySource = {
  name: 'Roof',
  sourceType: 'SOLAR',
  owners: [{ recipient: ADDRESS_B, percentage: '100' }],
};

const energyCommunityActivation = {
  admin: ADDRESS_A,
  members: [{ recipient: ADDRESS_B, meterCount: '2' }],
  sources: [{ ...energySource, basePricePerKwh: '0.11' }],
};

const FIXTURES: Record<ProposalDraftTypeKey, Fixture> = {
  'collective-agreement': { fields: {}, invalid: null },
  'propose-contribution': {
    fields: { recipient: ADDRESS_A, payouts: [payout] },
    invalid: { fields: { recipient: 'not-an-address' }, path: ['recipient'] },
  },
  'core-contributor': {
    fields: {
      recipient: ADDRESS_A,
      roleTitle: 'Treasurer',
      durationValue: 6,
      durationUnit: 'months',
      timeCommitmentPercent: 50,
      compensationPeriod: 'month',
      payouts: [payout],
      responsibilities: [{ text: 'Keep the books' }],
    },
    invalid: { fields: { roleTitle: '' }, path: ['roleTitle'] },
  },
  'pay-for-expenses': {
    fields: { recipient: ADDRESS_A, payouts: [payout] },
    invalid: {
      fields: { payouts: [{ amount: '0', token: ADDRESS_B }] },
      path: ['payouts', 0, 'amount'],
    },
  },
  'deploy-funds': {
    fields: { recipient: ADDRESS_A, payouts: [payout] },
    invalid: { fields: { payouts: [] }, path: ['payouts'] },
  },
  'accept-investment': {
    fields: {
      recipient: ADDRESS_A,
      investorSendLegs: [{ amount: '5', token: ADDRESS_A }],
      spaceReceiveLegs: [{ amount: '7', token: ADDRESS_B }],
    },
    invalid: { fields: { investorSendLegs: [] }, path: ['investorSendLegs'] },
  },
  'exchange-stakes-and-tokens': {
    fields: {
      sellerAddress: ADDRESS_A,
      buyerAddress: ADDRESS_B,
      sellerLeg: [{ amount: '5', token: ADDRESS_A }],
      buyerLeg: [{ amount: '7', token: ADDRESS_B }],
    },
    invalid: {
      fields: { sellerAddress: 'not-an-address' },
      path: ['sellerAddress'],
    },
  },
  airdrop: {
    fields: {
      airdrop: {
        method: 'transfer',
        token: ADDRESS_A,
        recipients: [{ recipient: ADDRESS_B, amount: '1' }],
      },
    },
    invalid: {
      fields: {
        airdrop: {
          method: 'burn',
          token: ADDRESS_A,
          recipients: [{ recipient: ADDRESS_B, amount: '1' }],
        },
      },
      path: ['airdrop', 'method'],
    },
  },
  'redeem-tokens': {
    fields: {
      redemptions: [{ token: ADDRESS_A, amount: '1' }],
      conversions: [{ asset: 'USDC', percentage: '100.00' }],
    },
    invalid: {
      fields: { conversions: [{ asset: 'USDC', percentage: '50.00' }] },
      path: ['conversions'],
    },
  },
  'ratify-context': { fields: {}, invalid: null },
  'change-voting-method': {
    fields: {
      votingMethod: '1m1v',
      quorumAndUnity: { quorum: 50, unity: 80 },
      autoExecution: true,
    },
    invalid: { fields: { votingMethod: 'by-lot' }, path: ['votingMethod'] },
  },
  'change-entry-method': {
    fields: { entryMethod: 2 },
    invalid: { fields: { entryMethod: 99 }, path: ['entryMethod'] },
  },
  'space-settings-transparency': {
    fields: { spaceDiscoverability: 0, spaceActivityAccess: 2 },
    invalid: {
      fields: { spaceDiscoverability: 7 },
      path: ['spaceDiscoverability'],
    },
  },
  'membership-exit': {
    fields: { space: 5, member: ADDRESS_A },
    invalid: { fields: { member: 'not-an-address' }, path: ['member'] },
  },
  'space-to-space-membership': {
    fields: { space: ADDRESS_A, member: ADDRESS_B },
    invalid: { fields: { space: 'not-an-address' }, path: ['space'] },
  },
  'change-space-delegate': {
    fields: { space: ADDRESS_A, member: ADDRESS_B },
    invalid: { fields: { member: 'not-an-address' }, path: ['member'] },
  },
  'activate-spaces': {
    fields: {
      recipient: ADDRESS_A,
      paymentToken: 'USDC',
      spaces: [{ spaceId: 2, months: 3 }],
    },
    invalid: { fields: { paymentToken: 'DOGE' }, path: ['paymentToken'] },
  },
  'buy-hypha-tokens': {
    fields: {
      payout: { amount: '100', token: ADDRESS_A },
      recipient: ADDRESS_A,
      buyerWeb3Id: 3,
      buyerWallet: ADDRESS_B,
    },
    invalid: {
      fields: { payout: { amount: '', token: ADDRESS_A } },
      path: ['payout', 'amount'],
    },
  },
  'issue-new-token': {
    fields: tokenFields,
    invalid: { fields: { symbol: 'seed' }, path: ['symbol'] },
  },
  'update-issued-token': {
    fields: { ...tokenFields, tokenAddress: ADDRESS_A },
    invalid: { fields: { tokenAddress: 5 }, path: ['tokenAddress'] },
  },
  'mint-tokens-to-space-treasury': {
    fields: { mint: { amount: '10', token: ADDRESS_A } },
    invalid: {
      fields: { mint: { amount: '', token: ADDRESS_A } },
      path: ['mint', 'amount'],
    },
  },
  'token-burning': {
    fields: {
      tokenBurning: {
        token: ADDRESS_A,
        burns: [
          {
            type: 'member',
            address: ADDRESS_B,
            amount: '1',
            allBalance: false,
          },
        ],
      },
    },
    invalid: {
      fields: { tokenBurning: { token: ADDRESS_A, burns: [] } },
      path: ['tokenBurning', 'burns'],
    },
  },
  'token-backing-vault': {
    fields: {
      tokenBackingVault: {
        spaceToken: ADDRESS_A,
        activateVault: true,
        enableRedemption: false,
      },
    },
    invalid: {
      fields: {
        tokenBackingVault: {
          spaceToken: 'not-an-address',
          activateVault: true,
          enableRedemption: false,
        },
      },
      path: ['tokenBackingVault', 'spaceToken'],
    },
  },
  'space-token-purchase': {
    fields: { tokenAddress: ADDRESS_A, activatePurchase: false },
    invalid: {
      // Active, with a currency and an amount but no price.
      fields: {
        activatePurchase: true,
        purchaseCurrency: 'USD',
        tokensAvailableForPurchase: 10,
      },
      path: ['purchasePrice'],
    },
  },
  'enable-energy-community': {
    fields: { energyOptimization, energyCommunityActivation },
    invalid: {
      fields: {
        energyCommunityActivation: {
          ...energyCommunityActivation,
          admin: 'not-an-address',
        },
      },
      path: ['energyCommunityActivation', 'admin'],
    },
  },
  'energy-sharing': {
    fields: {
      energySharing: {
        settlementWindow: 'Monthly',
        creditPolicy: 'Carry over',
        debtPolicy: 'Settle in the next window',
        effectiveFrom: '2030-01-01',
      },
    },
    invalid: {
      fields: {
        energySharing: {
          settlementWindow: '',
          creditPolicy: 'Carry over',
          debtPolicy: 'Settle in the next window',
          effectiveFrom: '2030-01-01',
        },
      },
      path: ['energySharing', 'settlementWindow'],
    },
  },
  'register-energy-source': {
    fields: { energySource },
    invalid: {
      fields: {
        energySource: {
          ...energySource,
          owners: [{ recipient: ADDRESS_B, percentage: '60' }],
        },
      },
      path: ['energySource', 'owners'],
    },
  },
  'add-energy-member': {
    fields: { energyMember: { recipient: ADDRESS_A, meterCount: '2' } },
    invalid: {
      fields: { energyMember: { recipient: ADDRESS_A, meterCount: '1.5' } },
      path: ['energyMember', 'meterCount'],
    },
  },
  'change-energy-optimization': {
    fields: { energyOptimization },
    invalid: {
      fields: {
        energyOptimization: {
          ...energyOptimization,
          purpose3: 'SELF_CONSUMPTION',
        },
      },
      path: ['energyOptimization', 'purpose3'],
    },
  },
  'whitelist-energy-settlement': {
    fields: {
      energySettlementWhitelist: { account: ADDRESS_A, whitelisted: true },
    },
    invalid: {
      fields: {
        energySettlementWhitelist: {
          account: 'not-an-address',
          whitelisted: true,
        },
      },
      path: ['energySettlementWhitelist', 'account'],
    },
  },
};

/** A complete form of this type, as the page would hold it when the person submits. */
function validSample(type: ProposalDraftTypeKey): Record<string, unknown> {
  return {
    title: 'A proposal',
    description: 'What this proposal is for.',
    spaceId: 1,
    creatorId: 1,
    // The form sends the type's own label; some schemas accept nothing else.
    label: PROPOSAL_DRAFT_TYPES[type].label,
    ...FIXTURES[type].fields,
  };
}

const TYPES_WITH_OWN_FIELDS = PROPOSAL_DRAFT_TYPE_KEYS.filter(
  (type) => FIXTURES[type].invalid !== null,
);

/** A translator that marks every message, so a test can tell whose message it got. */
const marked =
  (mark: string) =>
  (key: string, values?: Record<string, string | number>): string =>
    values ? `${mark}:${key}:${JSON.stringify(values)}` : `${mark}:${key}`;

function issuesOf(
  schema: z.ZodTypeAny,
  value: unknown,
): Array<{ path: Path; message: string }> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    path: issue.path,
    message: issue.message,
  }));
}

/** A copy of `value` without the named keys: the fields left out of a form. */
function without(value: Record<string, unknown>, ...keys: string[]) {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  );
}

describe('proposalFormSchema', () => {
  it.each(PROPOSAL_DRAFT_TYPE_KEYS)('has a Zod schema for %s', (type) => {
    const schema = proposalFormSchema(type);
    expect(schema).toBeInstanceOf(z.ZodType);
    // The same schema every time, so a caller may keep what it derives from it.
    expect(proposalFormSchema(type)).toBe(schema);
  });

  it.each(PROPOSAL_DRAFT_TYPE_KEYS)('accepts a complete %s form', (type) => {
    expect(issuesOf(proposalFormSchema(type), validSample(type))).toEqual([]);
  });

  it.each(PROPOSAL_DRAFT_TYPE_KEYS)(
    'refuses a %s form without a title, at the title',
    (type) => {
      const issues = issuesOf(proposalFormSchema(type), {
        ...validSample(type),
        title: '',
      });
      expect(issues[0]?.path).toEqual(['title']);
    },
  );

  it.each(TYPES_WITH_OWN_FIELDS)(
    'refuses an invalid %s field, at that field',
    (type) => {
      const invalid = FIXTURES[type].invalid!;
      const issues = issuesOf(proposalFormSchema(type), {
        ...validSample(type),
        ...invalid.fields,
      });
      expect(issues.length).toBeGreaterThan(0);
      expect(issues[0]?.path).toEqual(invalid.path);
    },
  );

  it('accepts a core contributor form with no compensation period and no expected compensation', () => {
    const schema = proposalFormSchema('core-contributor');
    const neither = without(
      validSample('core-contributor'),
      'compensationPeriod',
      'payouts',
    );
    expect(issuesOf(schema, neither)).toEqual([]);
    // What the form holds when both are left empty: no period, one blank row.
    expect(
      issuesOf(schema, {
        ...neither,
        compensationPeriod: undefined,
        payouts: [{ amount: '', token: '' }],
      }),
    ).toEqual([]);
    expect(
      schema.parse({ ...neither, payouts: [{ amount: '', token: '' }] }),
    ).toMatchObject({ payouts: [] });
  });

  it('accepts each of the two core contributor compensation fields without the other', () => {
    const schema = proposalFormSchema('core-contributor');
    const sample = validSample('core-contributor');
    const withoutPeriod = without(sample, 'compensationPeriod');
    const withoutPayouts = without(sample, 'payouts');
    expect(issuesOf(schema, withoutPeriod)).toEqual([]);
    expect(issuesOf(schema, withoutPayouts)).toEqual([]);
  });

  it('still checks a core contributor compensation value that is given', () => {
    const schema = proposalFormSchema('core-contributor');
    expect(
      issuesOf(schema, {
        ...validSample('core-contributor'),
        compensationPeriod: 'fortnight',
      })[0]?.path,
    ).toEqual(['compensationPeriod']);
    expect(
      issuesOf(schema, {
        ...validSample('core-contributor'),
        payouts: [{ amount: '0', token: ADDRESS_B }],
      })[0]?.path,
    ).toEqual(['payouts', 0, 'amount']);
  });

  it('only the agreement and the space context forms have no fields of their own', () => {
    expect(
      PROPOSAL_DRAFT_TYPE_KEYS.filter(
        (type) => FIXTURES[type].invalid === null,
      ),
    ).toEqual(['collective-agreement', 'ratify-context']);
  });

  it('gives the five plain agreement forms one schema', () => {
    expect(proposalFormSchema('collective-agreement')).toBe(
      schemaCollectiveAgreementForm,
    );
    expect(schemaProposeContributionForm).toBe(schemaCollectiveAgreementForm);
    expect(schemaPayForExpensesForm).toBe(schemaCollectiveAgreementForm);
    expect(schemaDeployFundsForm).toBe(schemaCollectiveAgreementForm);
    expect(schemaRatifyContextForm).toBe(schemaCollectiveAgreementForm);
  });

  it('accepts only the type’s own label where the form fixes it', () => {
    const issues = issuesOf(proposalFormSchema('accept-investment'), {
      ...validSample('accept-investment'),
      label: 'Exchange',
    });
    expect(issues[0]?.path).toEqual(['label']);
  });
});

describe('createIssueNewTokenFormSchema', () => {
  const limitedWithoutType = {
    ...validSample('issue-new-token'),
    enableLimitedSupply: true,
    maxSupply: 0,
  };

  it('says its form-wide checks in English by default', () => {
    expect(
      issuesOf(createIssueNewTokenFormSchema(), limitedWithoutType),
    ).toEqual([
      { path: ['maxSupplyType'], message: 'Please select a max supply type' },
      {
        path: ['maxSupply'],
        message:
          'Enter a maximum supply greater than 0, or disable limited supply if you want unlimited supply.',
      },
    ]);
    expect(
      issuesOf(createIssueNewTokenFormSchema(), {
        ...validSample('issue-new-token'),
        enableTokenPrice: true,
        enableMutualCredit: true,
      }),
    ).toEqual([
      {
        path: ['referenceCurrency'],
        message: 'Please select a reference currency',
      },
      {
        path: ['tokenPrice'],
        message: 'Please enter a token price greater than 0',
      },
      {
        path: ['defaultCreditLimit'],
        message: 'Please enter a credit limit greater than 0',
      },
    ]);
  });

  it('says them with the translator it is given', () => {
    expect(
      issuesOf(createIssueNewTokenFormSchema(marked('AF')), limitedWithoutType),
    ).toEqual([
      {
        path: ['maxSupplyType'],
        message: 'AF:issueNewTokenForm.errors.maxSupplyTypeRequired',
      },
      {
        path: ['maxSupply'],
        message:
          'AF:issueNewTokenForm.errors.maxSupplyLimitedPositiveOrDisable',
      },
    ]);
  });
});

describe('createUpdateIssuedTokenFormSchema', () => {
  const limitedWithoutType = {
    ...validSample('update-issued-token'),
    enableLimitedSupply: true,
    maxSupply: 0,
    enableTokenPrice: true,
    enableMutualCredit: true,
  };
  const withoutToken = {
    ...validSample('update-issued-token'),
    tokenAddress: undefined,
  };

  it('says its checks in English by default', () => {
    expect(
      issuesOf(createUpdateIssuedTokenFormSchema(), limitedWithoutType),
    ).toEqual([
      {
        path: ['maxSupply'],
        message:
          'Enter a maximum supply greater than 0, or disable limited supply if you want unlimited supply.',
      },
      { path: ['maxSupplyType'], message: 'Please select a max supply type' },
      {
        path: ['referenceCurrency'],
        message: 'Please select a reference currency',
      },
      {
        path: ['tokenPrice'],
        message: 'Please enter a token price greater than 0',
      },
      {
        path: ['defaultCreditLimit'],
        message: 'Please enter a credit limit greater than 0',
      },
    ]);
    expect(issuesOf(createUpdateIssuedTokenFormSchema(), withoutToken)).toEqual(
      [{ path: ['tokenAddress'], message: 'Token should be chosen' }],
    );
  });

  it('says each check with the translator of its own namespace', () => {
    const schema = createUpdateIssuedTokenFormSchema(
      marked('PD'),
      marked('AF'),
    );
    expect(issuesOf(schema, limitedWithoutType)).toEqual([
      { path: ['maxSupply'], message: 'PD:maxSupplyValidation' },
      {
        path: ['maxSupplyType'],
        message: 'AF:issueNewTokenForm.errors.maxSupplyTypeRequired',
      },
      { path: ['referenceCurrency'], message: 'PD:selectReferenceCurrency' },
      { path: ['tokenPrice'], message: 'PD:tokenPriceGreaterThanZero' },
      {
        path: ['defaultCreditLimit'],
        message: 'AF:issueNewTokenForm.errors.creditLimitPositive',
      },
    ]);
    expect(issuesOf(schema, withoutToken)).toEqual([
      { path: ['tokenAddress'], message: 'PD:tokenShouldBeChosen' },
    ]);
  });
});

describe('the energy form schemas', () => {
  const invalidOf = (type: ProposalDraftTypeKey) => ({
    ...validSample(type),
    ...FIXTURES[type].invalid!.fields,
  });

  it('say their messages in English by default', () => {
    expect(
      issuesOf(
        createEnableEnergyCommunityFormSchema(),
        invalidOf('enable-energy-community'),
      ),
    ).toEqual([
      {
        path: ['energyCommunityActivation', 'admin'],
        message: 'Invalid admin address',
      },
    ]);
    expect(
      issuesOf(createEnergySharingFormSchema(), invalidOf('energy-sharing')),
    ).toEqual([
      {
        path: ['energySharing', 'settlementWindow'],
        message: 'Settlement window is required',
      },
    ]);
    expect(
      issuesOf(
        createRegisterEnergySourceFormSchema(),
        invalidOf('register-energy-source'),
      ),
    ).toEqual([
      {
        path: ['energySource', 'owners'],
        message: 'Ownership shares must total 100%',
      },
    ]);
    expect(
      issuesOf(
        createAddEnergyMemberFormSchema(),
        invalidOf('add-energy-member'),
      ),
    ).toEqual([
      {
        path: ['energyMember', 'meterCount'],
        message: 'Enter a whole number of meters',
      },
    ]);
    expect(
      issuesOf(
        createChangeEnergyOptimizationFormSchema(),
        invalidOf('change-energy-optimization'),
      ),
    ).toEqual([
      {
        path: ['energyOptimization', 'purpose3'],
        message: 'Each priority must be a different objective',
      },
    ]);
    expect(
      issuesOf(
        createWhitelistEnergySettlementFormSchema(),
        invalidOf('whitelist-energy-settlement'),
      ),
    ).toEqual([
      {
        path: ['energySettlementWhitelist', 'account'],
        message: 'Invalid settlement address',
      },
    ]);
  });

  it('say them with the translator they are given', () => {
    const t = marked('EN');
    expect(
      issuesOf(
        createEnableEnergyCommunityFormSchema(t),
        invalidOf('enable-energy-community'),
      ),
    ).toEqual([
      {
        path: ['energyCommunityActivation', 'admin'],
        message: 'EN:validation.invalidAdminAddress',
      },
    ]);
    expect(
      issuesOf(createEnergySharingFormSchema(t), invalidOf('energy-sharing')),
    ).toEqual([
      {
        path: ['energySharing', 'settlementWindow'],
        message: 'EN:validation.settlementWindowRequired',
      },
    ]);
    expect(
      issuesOf(
        createRegisterEnergySourceFormSchema(t),
        invalidOf('register-energy-source'),
      ),
    ).toEqual([
      {
        path: ['energySource', 'owners'],
        message: 'EN:validation.ownershipTotal100',
      },
    ]);
    expect(
      issuesOf(
        createAddEnergyMemberFormSchema(t),
        invalidOf('add-energy-member'),
      ),
    ).toEqual([
      {
        path: ['energyMember', 'meterCount'],
        message: 'EN:validation.wholeMeters',
      },
    ]);
    expect(
      issuesOf(
        createChangeEnergyOptimizationFormSchema(t),
        invalidOf('change-energy-optimization'),
      ),
    ).toEqual([
      {
        path: ['energyOptimization', 'purpose3'],
        message: 'EN:validation.distinctPriorities',
      },
    ]);
    expect(
      issuesOf(
        createWhitelistEnergySettlementFormSchema(t),
        invalidOf('whitelist-energy-settlement'),
      ),
    ).toEqual([
      {
        path: ['energySettlementWhitelist', 'account'],
        message: 'EN:validation.invalidSettlementAddress',
      },
    ]);
  });

  it('fill the meter limit into the too-many-meters message', () => {
    const tooMany = {
      ...validSample('add-energy-member'),
      energyMember: { recipient: ADDRESS_A, meterCount: '101' },
    };
    expect(issuesOf(createAddEnergyMemberFormSchema(), tooMany)).toEqual([
      {
        path: ['energyMember', 'meterCount'],
        message: 'A member can have at most 100 meters',
      },
    ]);
    expect(
      issuesOf(createAddEnergyMemberFormSchema(marked('EN')), tooMany),
    ).toEqual([
      {
        path: ['energyMember', 'meterCount'],
        message: 'EN:validation.tooManyMeters:{"max":100}',
      },
    ]);
  });

  describe('Add Energy Member and the space’s members', () => {
    const sample = {
      ...validSample('add-energy-member'),
      energyMember: { recipient: ADDRESS_OUTSIDER, meterCount: '2' },
    };

    it('does not check membership when no members are given', () => {
      expect(issuesOf(createAddEnergyMemberFormSchema(), sample)).toEqual([]);
      expect(issuesOf(proposalFormSchema('add-energy-member'), sample)).toEqual(
        [],
      );
    });

    it('refuses an address that is not one of the members given', () => {
      const schema = createAddEnergyMemberFormSchema(
        marked('EN'),
        new Set([ADDRESS_A]),
      );
      expect(issuesOf(schema, sample)).toEqual([
        {
          path: ['energyMember', 'recipient'],
          message: 'EN:validation.mustBeSpaceMember',
        },
      ]);
    });

    it('accepts one of the members given, whatever its letter case', () => {
      const mixedCase = '0xAbCdEf0000000000000000000000000000000001';
      const schema = createAddEnergyMemberFormSchema(
        undefined,
        new Set([mixedCase.toLowerCase()]),
      );
      expect(
        issuesOf(schema, {
          ...sample,
          energyMember: { recipient: mixedCase, meterCount: '2' },
        }),
      ).toEqual([]);
    });
  });

  describe('Enable Energy Community and the space’s members', () => {
    const sample = {
      ...validSample('enable-energy-community'),
      energyCommunityActivation: {
        ...energyCommunityActivation,
        members: [{ recipient: ADDRESS_OUTSIDER, meterCount: '1' }],
        sources: [
          {
            ...energySource,
            basePricePerKwh: '0.11',
            owners: [{ recipient: ADDRESS_OUTSIDER, percentage: '100' }],
          },
        ],
      },
    };

    it('does not check membership when no members are given', () => {
      expect(issuesOf(createEnableEnergyCommunityFormSchema(), sample)).toEqual(
        [],
      );
      expect(
        issuesOf(proposalFormSchema('enable-energy-community'), sample),
      ).toEqual([]);
    });

    it('refuses an energy member who is not one of the members given', () => {
      const schema = createEnableEnergyCommunityFormSchema(
        undefined,
        new Set([ADDRESS_A]),
      );
      expect(issuesOf(schema, sample)).toEqual([
        {
          path: ['energyCommunityActivation', 'members', 0, 'recipient'],
          message:
            'Only members of this space can be added to the energy community.',
        },
      ]);
    });

    it('accepts an energy member who is one of the members given', () => {
      const schema = createEnableEnergyCommunityFormSchema(
        undefined,
        new Set([ADDRESS_OUTSIDER]),
      );
      expect(issuesOf(schema, sample)).toEqual([]);
    });

    it('still needs every source owner to be an energy member, with or without the members', () => {
      const ownerNotMember = {
        ...sample,
        energyCommunityActivation: {
          ...sample.energyCommunityActivation,
          members: [],
        },
      };
      expect(
        issuesOf(createEnableEnergyCommunityFormSchema(), ownerNotMember),
      ).toEqual([
        {
          path: [
            'energyCommunityActivation',
            'sources',
            0,
            'owners',
            0,
            'recipient',
          ],
          message:
            'This owner must also be added as a member (meter count 0 is fine) or they will not receive revenue.',
        },
      ]);
    });
  });

  it('keep the shared pieces usable on their own, in English or translated', () => {
    expect(issuesOf(createPercentageStringSchema(), '101')).toEqual([
      { path: [], message: 'Enter a percentage between 0 and 100' },
    ]);
    expect(issuesOf(createPercentageStringSchema(marked('EN')), '101')).toEqual(
      [{ path: [], message: 'EN:validation.percentageRange' }],
    );
    expect(issuesOf(createPercentageStringSchema(), '12.5')).toEqual([]);

    const socialWithoutWallets = {
      ...energyOptimization,
      socialEnabled: true,
      socialMode: 'FIXED',
      socialFixedKwh: '3',
      socialWallets: [],
    };
    expect(
      issuesOf(createEnergyOptimizationSchema(), socialWithoutWallets),
    ).toEqual([
      { path: ['socialWallets'], message: 'Add at least one target wallet' },
    ]);
    expect(
      issuesOf(
        createEnergyOptimizationSchema(marked('EN')),
        socialWithoutWallets,
      ),
    ).toEqual([
      { path: ['socialWallets'], message: 'EN:validation.addTargetWallet' },
    ]);
  });
});
