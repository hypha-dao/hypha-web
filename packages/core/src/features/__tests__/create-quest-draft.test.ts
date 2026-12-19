import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
// The data-access boundary is faked: no database, no query module.
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const store = vi.fn();
vi.mock('../../data-access/quests', () => ({
  createQuestDraftUnlessDuplicate: (...a: unknown[]) => store(...a),
}));
const workflow = vi.fn();
vi.mock('../../data-access/signals', () => ({
  readSignalWorkflowConfig: (_r: unknown, ...a: unknown[]) => workflow(...a),
}));
const resolveHandles = vi.fn();
vi.mock('../mention-people', () => ({
  visibleHandle: (slug: string) => slug.trim().toLowerCase(),
  resolveHandlesToPeople: (...a: unknown[]) => resolveHandles(...a),
}));

import {
  QUEST_DRAFTS_PER_SPACE_MAX,
  buildQuestDraftPayload,
  createQuestDraft,
  deliverableInput,
  draftListName,
  firstOpenStep,
  isCalendarDate,
  peopleWithoutHandles,
} from '../create-quest-draft';
import { appOrigin, mcpClientOrigin, type Origin } from '../../origin';
import { schemaQuestCreateDraftPayload } from '../../space-quests/validation';
import { QUEST_STEWARD_STEPS } from '../../space-quests/constants';

const CLIENT = 'https://client.example/meta.json';
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: {
      clientId: CLIENT,
      scopes: ['spaces:read', 'quests:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const ctx = (c = caller(), origin?: Origin) => ({
  actor: c,
  channelId: 'test-channel',
  origin:
    origin ?? mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' }),
});
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });
const input = {
  spaceSlug: 'alpha',
  title: '  Clean water  ',
  goal: ' Every home has clean water. ',
  scopeIn: ['Map the wells', 'Fix two pumps'],
  milestones: [{ name: 'Survey', dueDate: '2027-01-15' }],
  rewards: [{ amount: '500', token: 'HYPHA' }],
  targetDate: '2027-03-01',
};
const run = (i: unknown = input, c = ctx()) =>
  createQuestDraft(i as never, c as never, deps());

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  store.mockResolvedValue({ kind: 'created', id: 42 });
  workflow.mockResolvedValue({
    boards: [
      { slug: 'general', name: 'General', position: 0, archived: false },
      { slug: 'old', name: 'Old', position: 1, archived: true },
    ],
    statuses: [],
  });
});

describe('createQuestDraft', () => {
  it('stores the draft for the person in the space and returns its id', async () => {
    const r = await run();
    expect(r).toEqual({
      ok: true,
      data: { id: 42, spaceId: 5, spaceSlug: 'alpha', duplicate: false },
    });
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ id: 5 }),
      expect.anything(),
      { scope: 'quests:write' },
      expect.anything(),
    );
    const [, draft, rule] = store.mock.calls[0]!;
    expect(draft).toMatchObject({
      spaceId: 5,
      authorPersonId: 7,
      name: 'Clean water',
    });
    expect(rule).toMatchObject({
      windowSeconds: 600,
      maxDrafts: QUEST_DRAFTS_PER_SPACE_MAX,
    });
  });

  it('stores the payload the app form reads back, with no people', async () => {
    await run();
    const payload = store.mock.calls[0]![1].payload;
    expect(schemaQuestCreateDraftPayload.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({
      draft: {
        name: 'Clean water',
        goal: 'Every home has clean water.',
        scopeIn: ['Map the wells', 'Fix two pumps'],
        scopeInMarkdown: '- Map the wells\n- Fix two pumps',
        scopeOut: [],
        milestones: [
          {
            name: 'Survey',
            description: '',
            dueDate: '2027-01-15',
            ownerPersonId: null,
            ownerName: null,
            status: 'not_started',
          },
        ],
        rewards: [{ amount: '500', token: 'HYPHA' }],
        leadName: '',
        selectedLeadPersonId: null,
        members: [],
        targetDate: '2027-03-01',
        domain: null,
      },
      messages: [],
      pending: null,
    });
  });

  it('the duplicate rule matches every field (title and goal normalised), so a changed draft is new', async () => {
    await run();
    const stored = store.mock.calls[0]![1].payload;
    const { sameContent } = store.mock.calls[0]![2];
    const row = (draft: Record<string, unknown>) => ({
      name: 'x',
      payload: { ...stored, draft },
    });
    expect(sameContent(row(stored.draft))).toBe(true);
    expect(
      sameContent(
        row({
          ...stored.draft,
          name: 'clean   WATER',
          goal: 'every home has clean water.',
        }),
      ),
    ).toBe(true);
    expect(sameContent(row({ ...stored.draft, goal: 'Another goal' }))).toBe(
      false,
    );
    // The review case: the same title and goal with one more milestone is a new draft.
    expect(
      sameContent(
        row({
          ...stored.draft,
          milestones: [...stored.draft.milestones, { name: 'Two' }],
        }),
      ),
    ).toBe(false);
    expect(
      sameContent(
        row({ ...stored.draft, rewards: [{ amount: '600', token: 'HYPHA' }] }),
      ),
    ).toBe(false);
    expect(sameContent({ name: 'x', payload: null })).toBe(false);
  });

  it('the duplicate rule ignores key order, as jsonb stores it', async () => {
    await run();
    const stored = store.mock.calls[0]![1].payload;
    const { sameContent } = store.mock.calls[0]![2];
    const reversed = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reversed)
        : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
              .reverse()
              .map(([k, v]) => [k, reversed(v)]),
          )
        : value;
    expect(sameContent({ name: 'x', payload: reversed(stored) as never })).toBe(
      true,
    );
  });

  it('cuts the list name by character, never inside a surrogate pair', async () => {
    const title = `${'x'.repeat(159)}\u{1F30A}tail`;
    expect(Array.from(draftListName(title))).toHaveLength(160);
    expect(draftListName(title).endsWith('\u{1F30A}')).toBe(true);
    await run({ ...input, title });
    expect(store.mock.calls[0]![1].name).toBe(draftListName(title));
  });

  it('accepts only dates that exist', () => {
    expect(isCalendarDate('2027-01-15')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2027-04-31')).toBe(false);
    expect(isCalendarDate('27-01-15')).toBe(false);
  });

  it('scope items must fit the app scope text limit together, and nothing is spent when they do not', async () => {
    const long = Array.from({ length: 25 }, () => 'x'.repeat(1000));
    for (const field of ['scopeIn', 'scopeOut']) {
      expect(await run({ ...input, [field]: long })).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(take).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
    // Just under the limit is accepted and stored.
    const fits = Array.from({ length: 19 }, () => 'x'.repeat(1000));
    expect(await run({ ...input, scopeIn: fits })).toMatchObject({ ok: true });
  });

  it('returns the earlier draft as a duplicate', async () => {
    store.mockResolvedValue({ kind: 'duplicate', id: 41 });
    const r = await run();
    expect(r).toMatchObject({ ok: true, data: { id: 41, duplicate: true } });
  });

  it('refuses past the cap with limit_reached', async () => {
    store.mockResolvedValue({ kind: 'limit' });
    const r = await run();
    expect(r).toMatchObject({ ok: false, code: 'limit_reached' });
  });

  it('opens the guided helper on the first empty section', () => {
    const at = (step: string) => QUEST_STEWARD_STEPS.indexOf(step as never);
    const parsed = (over: Record<string, unknown>) =>
      ({ spaceSlug: 'a', title: 't', goal: 'g', ...over } as never);
    expect(firstOpenStep(parsed({}))).toBe(at('scope'));
    expect(firstOpenStep(parsed({ scopeIn: ['a'] }))).toBe(at('success'));
    expect(
      firstOpenStep(parsed({ scopeOut: ['a'], successCriteria: 'ok' })),
    ).toBe(at('milestones'));
    expect(
      firstOpenStep(
        parsed({
          scopeIn: ['a'],
          successCriteria: 'ok',
          milestones: [{ name: 'm' }],
        }),
      ),
    ).toBe(at('members'));
    const built = buildQuestDraftPayload(
      parsed({ scopeIn: ['a'] }),
      peopleWithoutHandles(),
    );
    expect(built.ok && built.payload.step).toBe(at('success'));
  });

  it('stores named people as person ids in the payload the form reads back', async () => {
    resolveHandles.mockImplementation(
      async (_ctx: unknown, args: { slugs: string[] }) => {
        const people = [];
        const seen = new Set<string>();
        for (const slug of args.slugs) {
          const key = slug.trim().toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          if (key === 'ana') {
            people.push({
              id: 8,
              slug: 'ana',
              name: 'Ana',
              surname: 'Wells',
            });
          } else if (key === 'bob') {
            people.push({
              id: 9,
              slug: 'bob',
              name: 'Bob',
              surname: 'Rivers',
            });
          }
        }
        return { ok: true, people };
      },
    );
    const r = await run({
      ...input,
      lead: 'ana',
      members: [{ handle: 'bob', roleLabel: 'Engineer' }],
      milestones: [
        {
          name: 'Survey',
          dueDate: '2027-01-15',
          owner: 'ana',
          status: 'in_progress',
          tasks: [{ title: 'Map wells', assignee: 'bob', type: 'research' }],
        },
      ],
      deliverables: [
        { name: 'Map', url: 'https://example.org/map', note: 'v1' },
      ],
    });
    expect(r).toMatchObject({ ok: true });
    const payload = store.mock.calls[0]![1].payload;
    expect(payload.draft).toMatchObject({
      selectedLeadPersonId: 8,
      leadName: 'Ana Wells',
      members: [
        {
          personId: 9,
          memberName: 'Bob Rivers',
          roleLabel: 'Engineer',
          responsibilities: [],
        },
      ],
      milestones: [
        expect.objectContaining({
          name: 'Survey',
          ownerPersonId: 8,
          ownerName: 'Ana Wells',
          status: 'in_progress',
          tasks: [
            expect.objectContaining({
              title: 'Map wells',
              type: 'research',
              assigneePersonId: 9,
              assigneeName: 'Bob Rivers',
            }),
          ],
        }),
      ],
      deliverables: [
        { name: 'Map', url: 'https://example.org/map', note: 'v1' },
      ],
    });
    expect(payload.draft).not.toHaveProperty('lead');
    expect(payload.draft.members[0]).not.toHaveProperty('handle');
  });

  it('maps the same person named as ana and Ana onto one resolved row', async () => {
    resolveHandles.mockImplementation(
      async (_ctx: unknown, args: { slugs: string[] }) => {
        const people = [];
        const seen = new Set<string>();
        for (const slug of args.slugs) {
          const key = slug.trim().toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          if (key === 'ana') {
            people.push({
              id: 8,
              slug: 'ana',
              name: 'Ana',
              surname: 'Wells',
            });
          }
        }
        return { ok: true, people };
      },
    );
    const r = await run({
      ...input,
      milestones: [
        {
          name: 'Survey',
          tasks: [
            { title: 'Walk', assignee: 'ana' },
            { title: 'Write', assignee: 'Ana' },
          ],
        },
      ],
    });
    expect(r).toMatchObject({ ok: true });
    expect(store.mock.calls[0]![1].payload.draft.milestones[0].tasks).toEqual([
      expect.objectContaining({ title: 'Walk', assigneePersonId: 8 }),
      expect.objectContaining({ title: 'Write', assigneePersonId: 8 }),
    ]);
  });

  it('cuts a 121-character display name to the stored 120-character label', async () => {
    resolveHandles.mockResolvedValue({
      ok: true,
      people: [
        {
          id: 8,
          slug: 'ana',
          name: 'A'.repeat(60),
          surname: 'B'.repeat(60),
        },
      ],
    });
    const r = await run({ ...input, lead: 'ana' });
    expect(r).toMatchObject({ ok: true });
    const leadName = store.mock.calls[0]![1].payload.draft.leadName as string;
    expect(leadName).toHaveLength(120);
    expect(store.mock.calls[0]![1].payload.draft.selectedLeadPersonId).toBe(8);
  });

  it('refuses a lead handle that is not on the space roster', async () => {
    resolveHandles.mockResolvedValue({
      ok: false,
      code: 'invalid_input',
      field: 'lead',
    });
    expect(await run({ ...input, lead: 'ghost' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'lead',
    });
    expect(store).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('a board must be an active board of the space', async () => {
    expect(await run({ ...input, board: 'general' })).toMatchObject({
      ok: true,
    });
    expect(store.mock.calls[0]![1].payload.draft.domain).toBe('general');
    for (const board of ['old', 'missing', 'Not-A-Slug']) {
      expect(await run({ ...input, board })).toMatchObject({
        ok: false,
        code: 'invalid_input',
        field: 'board',
      });
    }
  });

  it.each([
    ['no title', { title: '   ' }],
    ['no goal', { goal: '' }],
    ['a title over 200', { title: 'x'.repeat(201) }],
    ['a bad date', { targetDate: '2027-13-45' }],
    ['a date that does not exist', { targetDate: '2026-02-30' }],
    [
      'a milestone date that does not exist',
      { milestones: [{ name: 'm', dueDate: '2027-04-31' }] },
    ],
    ['a free-text date', { targetDate: 'next week' }],
    [
      'too many milestones',
      { milestones: Array.from({ length: 31 }, () => ({ name: 'm' })) },
    ],
    ['a bad amount', { rewards: [{ amount: '-5', token: 'HYPHA' }] }],
  ])('refuses invalid input (%s) before any access check', async (_, over) => {
    const r = await run({ ...input, ...over });
    expect(r).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(findSpace).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it.each([
    ['blank', '', null],
    ['whitespace', '   ', null],
    [
      'a complete https link',
      'https://example.org/map',
      'https://example.org/map',
    ],
  ] as const)(
    'accepts a deliverable url that is %s',
    async (_, url, stored) => {
      expect(deliverableInput.parse({ name: 'Map', url }).url).toBe(stored);
    },
  );

  it('refuses a deliverable url that is only a scheme', async () => {
    expect(
      deliverableInput.safeParse({ name: 'Map', url: 'https://' }).success,
    ).toBe(false);
  });

  it('not found when the space does not exist', async () => {
    findSpace.mockResolvedValue(null);
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('passes on the write rule refusal (no scope, no grant, private, not a member) and spends nothing', async () => {
    for (const code of ['forbidden', 'not_found', 'invalid_identity']) {
      decide.mockResolvedValueOnce({ ok: false, code });
      expect(await run()).toMatchObject({ ok: false, code });
    }
    expect(take).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it('rate limited per person, with the seconds to wait', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 12 });
    const r = await run();
    expect(r).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 12,
    });
    expect(take).toHaveBeenCalledWith('quests.draft:test-channel:7');
    expect(store).not.toHaveBeenCalled();
  });

  it('refuses a caller that is not an AI client of the token', async () => {
    expect(await run(input, ctx(caller(), appOrigin()))).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(
      await run(input, ctx(caller({ via: { clientId: null, scopes: [] } }))),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(
      await run(input, {
        actor: { kind: 'guest' },
        origin: appOrigin(),
      } as never),
    ).toMatchObject({ ok: false, code: 'unauthenticated' });
    expect(store).not.toHaveBeenCalled();
  });
});
