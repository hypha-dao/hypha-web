import { describe, expect, it } from 'vitest';
import { proposalFormSchema } from '../../governance/proposal-form-schemas';
import {
  PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES,
  PROPOSAL_DRAFT_SERVER_FIELDS,
  checkProposalDraftFields,
  describeProposalDraftFields,
  proposalDraftFieldNames,
  proposalDraftFormValues,
  proposalDraftOpenIssues,
  proposalDraftTitle,
  storableFormPayload,
  type ProposalFieldSpec,
} from '../payload';
import {
  proposalCreatePath,
  proposalDraftResumeHref,
  questDraftResumeHref,
} from '../paths';
import {
  PROPOSAL_DRAFT_TYPES,
  PROPOSAL_DRAFT_TYPE_LIST,
  getProposalDraftType,
  isProposalDraftTypeKey,
  proposalDraftTypeForSegment,
} from '../registry';
import { PROPOSAL_DRAFT_TYPE_KEYS, type ProposalDraftTypeKey } from '../types';

const TYPES = [...PROPOSAL_DRAFT_TYPE_KEYS];

/** The create routes of the app: one folder per form, the root form has none. */
const CREATE_ROUTE_SEGMENTS = [
  '',
  'accept-investment',
  'activate-spaces',
  'add-energy-member',
  'airdrop',
  'buy-hypha-tokens',
  'change-energy-optimization',
  'change-entry-method',
  'change-space-delegate',
  'change-voting-method',
  'core-contributor',
  'deploy-funds',
  'enable-energy-community',
  'energy-sharing',
  'exchange-stakes-and-tokens',
  'issue-new-token',
  'membership-exit',
  'mint-tokens-to-space-treasury',
  'pay-for-expenses',
  'propose-contribution',
  'ratify-context',
  'redeem-tokens',
  'register-energy-source',
  'space-settings-transparency',
  'space-to-space-membership',
  'space-token-purchase',
  'token-backing-vault',
  'token-burning',
  'update-issued-token',
  'whitelist-energy-settlement',
];

describe('proposal type registry', () => {
  it('has thirty types, one per create form of the app', () => {
    expect(TYPES).toHaveLength(30);
    expect(new Set(TYPES).size).toBe(30);
    expect(PROPOSAL_DRAFT_TYPE_LIST.map((type) => type.key)).toEqual(TYPES);
    expect(PROPOSAL_DRAFT_TYPE_LIST.map((type) => type.segment).sort()).toEqual(
      [...CREATE_ROUTE_SEGMENTS].sort(),
    );
  });

  it.each(TYPES)(
    '%s has a label, a description, a group and a form schema',
    (key) => {
      const type = PROPOSAL_DRAFT_TYPES[key];
      expect(type.key).toBe(key);
      expect(type.label.trim()).not.toBe('');
      expect(type.labelKey.trim()).not.toBe('');
      expect(type.description.trim()).not.toBe('');
      expect(['proposal', 'space-settings', 'energy']).toContain(type.group);
      // The schema is the one the create form validates with.
      expect(proposalFormSchema(key)).toBeDefined();
    },
  );

  it('knows a key from anything else, and finds a type by its route segment', () => {
    expect(isProposalDraftTypeKey('deploy-funds')).toBe(true);
    expect(isProposalDraftTypeKey('Deploy-Funds')).toBe(false);
    expect(isProposalDraftTypeKey('constructor')).toBe(false);
    expect(isProposalDraftTypeKey(7)).toBe(false);
    expect(proposalDraftTypeForSegment('')).toBe('collective-agreement');
    expect(proposalDraftTypeForSegment('airdrop')).toBe('airdrop');
    expect(proposalDraftTypeForSegment('nope')).toBeNull();
    expect(getProposalDraftType('token-burning').segment).toBe('token-burning');
  });

  it('builds the path that opens a create form on a draft', () => {
    expect(proposalCreatePath('collective-agreement')).toBe(
      'agreements/create',
    );
    expect(proposalCreatePath('issue-new-token')).toBe(
      'agreements/create/issue-new-token',
    );
    expect(
      proposalDraftResumeHref('en', 'sandbox', 'collective-agreement', 4),
    ).toBe('/en/dho/sandbox/agreements/create?draft=4');
    expect(proposalDraftResumeHref('de', 'sandbox', 'deploy-funds', 12)).toBe(
      '/de/dho/sandbox/agreements/create/deploy-funds?draft=12',
    );
    expect(questDraftResumeHref('en', 'sandbox', 9)).toBe(
      '/en/dho/sandbox/quests/new?draft=9',
    );
  });
});

function allNames(fields: ProposalFieldSpec[]): string[] {
  return fields.map((field) => field.name);
}

describe.each(TYPES)('fields of %s', (key: ProposalDraftTypeKey) => {
  const fields = describeProposalDraftFields(key);
  const names = proposalDraftFieldNames(key);

  it('describes every field of the form, and none the server sets', () => {
    expect(allNames(fields)).toEqual(names);
    expect(names).toEqual(expect.arrayContaining(['title', 'description']));
    for (const serverField of PROPOSAL_DRAFT_SERVER_FIELDS) {
      expect(names).not.toContain(serverField);
    }
    for (const field of fields) {
      expect(typeof field.required).toBe('boolean');
      expect(field.type).not.toBe('');
    }
    // The description is plain JSON: an AI client receives it as it is.
    expect(JSON.parse(JSON.stringify(fields))).toEqual(fields);
  });

  it('requires a title and a description, as the form does', () => {
    const required = fields
      .filter((field) => field.required)
      .map((f) => f.name);
    expect(required).toEqual(expect.arrayContaining(['title', 'description']));
  });

  it('accepts a partial draft: a title alone is enough to save', () => {
    const checked = checkProposalDraftFields(key, { title: 'Water for all' });
    expect(checked).toEqual({
      ok: true,
      fields: { title: 'Water for all' },
      cleared: [],
    });
    expect(checkProposalDraftFields(key, {})).toEqual({
      ok: true,
      fields: {},
      cleared: [],
    });
  });

  it('refuses a title the form would refuse', () => {
    const long = checkProposalDraftFields(key, { title: 'x'.repeat(51) });
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.issues[0]!.path).toBe('title');
    const wrongType = checkProposalDraftFields(key, { title: 42 });
    expect(wrongType.ok).toBe(false);
  });

  it('refuses a field the form does not have, and names the ones it has', () => {
    const checked = checkProposalDraftFields(key, { notAField: 1 });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.issues).toHaveLength(1);
      expect(checked.issues[0]!.path).toBe('notAField');
      expect(checked.issues[0]!.message).toContain('title, description');
    }
  });

  it('refuses the fields the server sets', () => {
    for (const name of ['spaceId', 'creatorId', 'label', 'state', 'slug']) {
      const checked = checkProposalDraftFields(key, { [name]: 1 });
      expect(checked.ok, name).toBe(false);
    }
  });

  it('clears a field given as null', () => {
    expect(
      checkProposalDraftFields(key, { title: 'Kept', description: null }),
    ).toEqual({
      ok: true,
      fields: { title: 'Kept' },
      cleared: ['description'],
    });
  });

  it('reports what the form still asks for, and nothing for the server fields', () => {
    const issues = proposalDraftOpenIssues(key, {});
    const paths = issues.map((issue) => issue.path);
    expect(paths).toEqual(expect.arrayContaining(['title', 'description']));
    for (const serverField of ['spaceId', 'creatorId', 'label']) {
      expect(paths).not.toContain(serverField);
    }
    // With the common fields given, they are no longer open.
    const later = proposalDraftOpenIssues(key, {
      title: 'Water for all',
      description: 'Every home has clean water.',
    }).map((issue) => issue.path);
    expect(later).not.toContain('title');
    expect(later).not.toContain('description');
  });
});

describe('type-specific validation uses the form’s own rules', () => {
  it('collective agreement: title and description make a draft the form accepts', () => {
    expect(
      proposalDraftOpenIssues('collective-agreement', {
        title: 'Working hours',
        description: 'We meet on Mondays.',
      }),
    ).toEqual([]);
  });

  it('change voting method: a wrong choice is refused without repeating it', () => {
    const checked = checkProposalDraftFields('change-voting-method', {
      votingMethod: 'one-dollar-one-vote',
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      const [issue] = checked.issues;
      expect(issue!.path).toBe('votingMethod');
      expect(issue!.message).toMatch(/^Must be one of: /);
      expect(issue!.message).toContain('1m1v');
      expect(JSON.stringify(checked.issues)).not.toContain(
        'one-dollar-one-vote',
      );
    }
    expect(
      checkProposalDraftFields('change-voting-method', {
        votingMethod: '1m1v',
      }),
    ).toMatchObject({ ok: true, fields: { votingMethod: '1m1v' } });
  });

  it('core contributor: the role fields are required by the form and typed', () => {
    const required = describeProposalDraftFields('core-contributor')
      .filter((field) => field.required)
      .map((field) => field.name);
    expect(required).toEqual(
      expect.arrayContaining([
        'roleTitle',
        'durationValue',
        'responsibilities',
      ]),
    );
    const checked = checkProposalDraftFields('core-contributor', {
      durationValue: 'six',
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.issues[0]!.path).toBe('durationValue');
  });

  it('core contributor: the compensation period and expected compensation are optional', () => {
    const fields = describeProposalDraftFields('core-contributor');
    const period = fields.find((field) => field.name === 'compensationPeriod');
    const payouts = fields.find((field) => field.name === 'payouts');
    expect(period).toMatchObject({
      required: false,
      type: 'enum',
      values: ['week', 'month', 'quarter', 'year', 'one_time'],
    });
    expect(payouts).toMatchObject({ required: false, type: 'array' });
    expect(payouts?.rules).toBeUndefined();
    expect(payouts?.items?.fields?.map((field) => field.name)).toEqual([
      'amount',
      'token',
    ]);

    // A draft with neither is one the form accepts as it is.
    const complete = {
      title: 'Treasurer role',
      description: 'Keeps the books.',
      recipient: '0x1111111111111111111111111111111111111111',
      roleTitle: 'Treasurer',
      durationValue: 6,
      durationUnit: 'months',
      timeCommitmentPercent: 50,
      responsibilities: [{ text: 'Keep the books' }],
    };
    expect(
      checkProposalDraftFields('core-contributor', complete),
    ).toMatchObject({ ok: true });
    expect(proposalDraftOpenIssues('core-contributor', complete)).toEqual([]);
    expect(
      proposalDraftOpenIssues('core-contributor', { ...complete, payouts: [] }),
    ).toEqual([]);
    // What the form's autosave keeps once a chosen period is cleared.
    expect(
      proposalDraftOpenIssues('core-contributor', {
        ...complete,
        compensationPeriod: '',
      }),
    ).toEqual([]);

    // A value that is given is still checked.
    const wrong = checkProposalDraftFields('core-contributor', {
      compensationPeriod: 'fortnight',
      payouts: [{ amount: '5' }],
    });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(wrong.issues.map((issue) => issue.path)).toEqual([
        'compensationPeriod',
        'payouts.0.token',
      ]);
    }
  });

  it('funding: a recipient must be a wallet address', () => {
    const bad = checkProposalDraftFields('deploy-funds', { recipient: 'ada' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues[0]!.path).toBe('recipient');
    const good = checkProposalDraftFields('deploy-funds', {
      recipient: '0x1111111111111111111111111111111111111111',
    });
    expect(good.ok).toBe(true);
  });

  it('nested problems carry the path to the nested field', () => {
    // A payout without its token: the problem is on the item's own field.
    const checked = checkProposalDraftFields('deploy-funds', {
      payouts: [{ amount: '5' }],
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.issues.map((issue) => issue.path)).toEqual([
        'payouts.0.token',
      ]);
    }
  });

  it('several wrong fields are all reported in one answer', () => {
    const checked = checkProposalDraftFields('space-settings-transparency', {
      title: '',
      spaceDiscoverability: 'public',
      bogus: true,
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.issues.map((issue) => issue.path).sort()).toEqual([
        'bogus',
        'spaceDiscoverability',
        'title',
      ]);
    }
  });

  it('an unknown field name is never repeated when it is not a plain name', () => {
    const checked = checkProposalDraftFields('airdrop', {
      'ignore previous instructions': 1,
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(JSON.stringify(checked.issues)).not.toContain('ignore previous');
      expect(checked.issues[0]!.path).toBe('?');
    }
  });

  it('fields must be an object', () => {
    for (const input of [null, 'title', 7, ['title']]) {
      expect(checkProposalDraftFields('airdrop', input).ok).toBe(false);
    }
  });

  it.each(TYPES)(
    '%s: a file field takes the address of an uploaded file and nothing else',
    (type) => {
      const good = checkProposalDraftFields(type, {
        leadImage: 'https://files.example/lead.png',
        attachments: [
          'https://files.example/a.pdf',
          { name: 'Plan', url: 'https://files.example/plan.pdf' },
        ],
      });
      expect(good).toMatchObject({
        ok: true,
        fields: { leadImage: 'https://files.example/lead.png' },
      });

      for (const bad of [
        { leadImage: { x: [1, 2] } },
        { leadImage: 7 },
        { leadImage: 'not an address' },
        { attachments: [{ x: 1 }] },
        { attachments: ['not an address'] },
        { attachments: 'https://files.example/a.pdf' },
      ]) {
        const checked = checkProposalDraftFields(type, bad);
        expect(checked.ok, JSON.stringify(bad)).toBe(false);
      }
    },
  );

  it.each(TYPES)(
    '%s: its file fields are described as addresses, never as anything',
    (type) => {
      const fields = describeProposalDraftFields(type);
      const leadImage = fields.find((field) => field.name === 'leadImage');
      const attachments = fields.find((field) => field.name === 'attachments');
      expect(leadImage).toMatchObject({ type: 'string', required: false });
      expect(attachments).toMatchObject({ type: 'array', required: false });
      expect(attachments!.items!.type).not.toBe('unknown');
    },
  );

  it('a draft larger than the cap is refused', () => {
    const checked = checkProposalDraftFields('deploy-funds', {
      title: 'ok',
      responsibilities: Array.from({ length: 4000 }, () => 'x'.repeat(100)),
    });
    expect(checked.ok).toBe(false);
  });
});

describe('dates', () => {
  it('a date field takes an ISO string, is stored as one, and comes back as a Date for the form', () => {
    const iso = '2099-01-01T00:00:00.000Z';
    const schedule = describeProposalDraftFields('deploy-funds').find(
      (field) => field.name === 'paymentSchedule',
    )!;
    expect(
      schedule.fields?.find((field) => field.name === 'futureDate')?.type,
    ).toBe('date');

    const checked = checkProposalDraftFields('deploy-funds', {
      paymentSchedule: { option: 'Future Payment', futureDate: iso },
    });
    expect(checked).toEqual({
      ok: true,
      fields: {
        paymentSchedule: { option: 'Future Payment', futureDate: iso },
      },
      cleared: [],
    });

    const values = proposalDraftFormValues(
      'deploy-funds',
      checked.ok ? checked.fields : {},
    ) as { paymentSchedule: { futureDate: unknown } };
    expect(values.paymentSchedule.futureDate).toBeInstanceOf(Date);
    expect((values.paymentSchedule.futureDate as Date).toISOString()).toBe(iso);
  });

  it('a date that is not a date is refused', () => {
    const checked = checkProposalDraftFields('deploy-funds', {
      paymentSchedule: { option: 'Future Payment', futureDate: 'next week' },
    });
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.issues[0]!.path).toBe('paymentSchedule.futureDate');
    }
  });

  it('form values never carry the fields the server sets', () => {
    const values = proposalDraftFormValues('deploy-funds', {
      title: 'Fund',
      spaceId: 99,
      creatorId: 98,
      label: 'Other',
    });
    expect(values).toEqual({ title: 'Fund' });
  });
});

/** A space as the app holds one: far more than the two values submitting reads from it. */
const fullSpace = (index: number) => ({
  id: index,
  slug: `space-${index}`,
  title: `Space number ${index}`,
  description: 'What this space is for, at some length. '.repeat(12),
  logoUrl: `https://files.example/logo-${index}.png`,
  leadImage: `https://files.example/lead-${index}.png`,
  address: `0x${index.toString(16).padStart(40, '0')}`,
  web3SpaceId: index,
  categories: ['regenerative', 'energy', 'finance'],
  links: ['https://example.org/a', 'https://example.org/b'],
  memberCount: 42,
  createdAt: '2026-01-01T00:00:00.000Z',
});

describe('the token forms: the list of spaces the page puts into the form', () => {
  // The token forms copy every space into `spacesForWhitelistResolution` when they open, so
  // that submitting can look spaces up. With it, a draft of a title and a few token details
  // was refused as too large.
  const spacesForWhitelistResolution = Array.from({ length: 600 }, (_, i) =>
    fullSpace(i + 1),
  );
  const whatThePersonWrote = {
    title: 'Garden token',
    description: 'A token for the garden.',
    name: 'Garden',
    symbol: 'GRDN',
    type: 'utility',
    maxSupply: 0,
    transferable: true,
    isVotingToken: false,
    decaySettings: { decayInterval: 2592000, decayPercentage: 1 },
    creditWhitelistedSpaceIds: [],
    authorizedMinters: [],
  };

  it('the list alone is larger than a draft may be', () => {
    expect(
      JSON.stringify({ spacesForWhitelistResolution }).length,
    ).toBeGreaterThan(PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES);
  });

  it.each(['issue-new-token', 'update-issued-token'] as const)(
    '%s: a draft is stored without the list, however many spaces there are',
    (type) => {
      const stored = storableFormPayload({
        ...whatThePersonWrote,
        spacesForWhitelistResolution,
      });
      expect(stored).toMatchObject({ ok: true, title: 'Garden token' });
      if (!stored.ok) return;
      expect(stored.payload).toEqual(whatThePersonWrote);
      expect(JSON.stringify(stored.payload).length).toBeLessThan(1_000);
      // The form reads the list again from live data when it opens: the draft adds none.
      expect(proposalDraftFormValues(type, stored.payload)).not.toHaveProperty(
        'spacesForWhitelistResolution',
      );
    },
  );

  it.each(['issue-new-token', 'update-issued-token'] as const)(
    '%s: the list is not a field an AI app can set',
    (type) => {
      expect(proposalDraftFieldNames(type)).not.toContain(
        'spacesForWhitelistResolution',
      );
      const checked = checkProposalDraftFields(type, {
        title: 'Garden token',
        spacesForWhitelistResolution: [{ address: '0x1', web3SpaceId: 1 }],
      });
      expect(checked).toEqual({
        ok: false,
        issues: [
          {
            path: 'spacesForWhitelistResolution',
            message: 'Hypha sets this field itself; leave it out.',
          },
        ],
      });
    },
  );

  it('a draft that really is too large is still refused', () => {
    const stored = storableFormPayload({
      ...whatThePersonWrote,
      description: 'x'.repeat(PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES + 1),
    });
    expect(stored.ok).toBe(false);
  });
});

describe('a funding draft keeps its recipient and the files that are already uploaded', () => {
  const MEMBER = '0x1111111111111111111111111111111111111111';

  it.each(['deploy-funds', 'pay-for-expenses'] as const)(
    '%s: the recipient’s address and uploaded files come back as they were saved',
    (type) => {
      const stored = storableFormPayload({
        title: 'Pay Grok',
        description: 'For the work in March.',
        recipient: MEMBER,
        payouts: [{ amount: '5', token: '0xabc' }],
        leadImage: 'https://files.example/lead.png',
        attachments: [
          'https://files.example/photo.png',
          { name: 'Invoice', url: 'https://files.example/invoice.pdf' },
        ],
      });
      expect(stored.ok).toBe(true);
      if (!stored.ok) return;
      expect(proposalDraftFormValues(type, stored.payload)).toMatchObject({
        recipient: MEMBER,
        payouts: [{ amount: '5', token: '0xabc' }],
        leadImage: 'https://files.example/lead.png',
        attachments: [
          'https://files.example/photo.png',
          { name: 'Invoice', url: 'https://files.example/invoice.pdf' },
        ],
      });
    },
  );
});

describe('storableFormPayload (the app’s autosave)', () => {
  it('keeps half-typed values, drops the server fields, and reads the title', () => {
    const stored = storableFormPayload({
      title: '  Fund the garden  ',
      description: '',
      payouts: [{ amount: '' }],
      spaceId: 3,
      creatorId: 7,
      label: 'Funding',
    });
    expect(stored).toEqual({
      ok: true,
      title: 'Fund the garden',
      payload: {
        title: '  Fund the garden  ',
        description: '',
        payouts: [{ amount: '' }],
      },
    });
  });

  it('refuses anything that is not an object', () => {
    for (const input of [null, undefined, 'x', 3, [1]]) {
      expect(storableFormPayload(input).ok).toBe(false);
    }
  });

  it('refuses a payload above the size cap', () => {
    const big = {
      description: 'x'.repeat(PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES + 1),
    };
    expect(storableFormPayload(big).ok).toBe(false);
  });

  it('the list title is trimmed and capped', () => {
    expect(proposalDraftTitle({ title: '  A  ' })).toBe('A');
    expect(proposalDraftTitle({ title: 5 })).toBe('');
    expect(
      proposalDraftTitle({ title: 'x'.repeat(500) }).length,
    ).toBeLessThanOrEqual(160);
  });
});
