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
