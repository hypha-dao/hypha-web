import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the quest-draft write for AI clients (#2610 batch 4b): the insert, the
 * duplicate rule and the cap, both under concurrency (the advisory lock). Runs only when a
 * database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`); use a throwaway database that has run
 * the migrations. It creates its own rows (slugs prefixed `mcp-draft-`) and deletes them afterwards.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `mcp-draft-${Date.now()}`;

describe.skipIf(!HAS_DB)('quest draft write store (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let tables: typeof import('@hypha-platform/storage-postgres');
  let store: typeof import('../draft-write-store');
  let drafts: typeof import('../drafts');
  let sql: typeof import('drizzle-orm')['sql'];
  let spaceId: number;
  let person: number;

  const rule = (name: string, maxDrafts = 25) => ({
    windowSeconds: 600,
    maxDrafts,
    sameContent: (row: { name: string }) => row.name === name,
  });
  const payload = (name: string) => ({
    draft: {
      name,
      goal: 'A goal',
      scopeIn: [],
      scopeOut: [],
      scopeInMarkdown: '',
      scopeOutMarkdown: '',
      successCriteria: '',
      rewards: [],
      milestones: [],
      leadName: '',
      selectedLeadPersonId: null,
      members: [],
      targetDate: null,
    },
    messages: [],
    step: 1,
    pending: null,
  });
  const draft = (name: string) => ({
    spaceId,
    authorPersonId: person,
    name,
    payload: payload(name),
  });

  beforeAll(async () => {
    store = await import('../draft-write-store');
    drafts = await import('../drafts');
    tables = await import('@hypha-platform/storage-postgres');
    db = tables.db;
    ({ sql } = await import('drizzle-orm'));

    spaceId = (
      await db
        .insert(tables.spaces)
        .values({ title: PREFIX, slug: `${PREFIX}-space` } as never)
        .returning({ id: tables.spaces.id })
    )[0]!.id;
    person = (
      await db
        .insert(tables.people)
        .values({ sub: `${PREFIX}-ada`, slug: `${PREFIX}-ada` } as never)
        .returning({ id: tables.people.id })
    )[0]!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.execute(
      sql`delete from space_quest_drafts where space_id = ${spaceId}`,
    );
    await db.execute(sql`delete from spaces where id = ${spaceId}`);
    await db.execute(sql`delete from people where id = ${person}`);
  });

  it('writes a draft the app reads back unchanged', async () => {
    const r = await store.createQuestDraftUnlessDuplicate(
      draft('First'),
      rule('First'),
      { db },
    );
    expect(r.kind).toBe('created');
    const id = (r as { id: number }).id;
    const read = await drafts.getSpaceQuestDraft(
      { spaceSlug: `${PREFIX}-space`, draftId: id },
      { db },
    );
    expect(read).toMatchObject({
      id,
      name: 'First',
      payload: payload('First'),
    });
  });

  it('a repeated call matches the draft as stored in jsonb (key order not kept)', async () => {
    const feature = await import('../../../features/create-quest-draft');
    const milestones = [
      { name: 'Survey', description: 'Map', dueDate: '2027-01-15' },
    ];
    const built = feature.buildQuestDraftPayload(
      {
        title: 'Stored twice',
        goal: 'Every home has clean water.',
        scopeIn: ['Wells'],
        successCriteria: 'Water flows',
        rewards: [{ amount: '500', token: 'HYPHA' }],
        targetDate: '2027-03-01',
      },
      feature.peopleWithoutHandles(milestones),
    );
    if (!built.ok) throw new Error('payload not built');
    const call = () =>
      store.createQuestDraftUnlessDuplicate(
        {
          spaceId,
          authorPersonId: person,
          name: 'Stored twice',
          payload: built.payload,
        },
        {
          windowSeconds: 600,
          maxDrafts: 25,
          sameContent: feature.sameDraftContent(built.payload.draft),
        },
        { db },
      );
    const first = await call();
    const again = await call();
    expect(first.kind).toBe('created');
    expect(again).toEqual({
      kind: 'duplicate',
      id: (first as { id: number }).id,
    });
  });

  it('two identical calls at once make one draft', async () => {
    const [a, b] = await Promise.all([
      store.createQuestDraftUnlessDuplicate(draft('Twin'), rule('Twin'), {
        db,
      }),
      store.createQuestDraftUnlessDuplicate(draft('Twin'), rule('Twin'), {
        db,
      }),
    ]);
    expect([a.kind, b.kind].sort()).toEqual(['created', 'duplicate']);
    expect((a as { id: number }).id).toBe((b as { id: number }).id);
  });

  it('the cap holds, also when calls race', async () => {
    const held = (await drafts.listSpaceQuestDrafts(
      { spaceSlug: `${PREFIX}-space`, viewerPersonId: person },
      { db },
    ))!.length;
    const cap = held + 2;
    const results = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        store.createQuestDraftUnlessDuplicate(
          draft(`Cap ${n}`),
          rule(`Cap ${n}`, cap),
          { db },
        ),
      ),
    );
    expect(results.filter((r) => r.kind === 'created')).toHaveLength(2);
    expect(results.filter((r) => r.kind === 'limit')).toHaveLength(2);
  });
});
