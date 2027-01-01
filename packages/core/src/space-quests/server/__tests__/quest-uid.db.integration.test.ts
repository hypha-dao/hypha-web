import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the permanent quest id (#3167): the migration on existing rows, and the
 * id from draft to quest. Runs only when a database URL is set (`BRANCH_DB_URL` or
 * `DEFAULT_DB_URL`); use a throwaway database that has run the migrations. The migration is
 * replayed in a transaction that is rolled back.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `quest-uid-${Date.now()}`;
const SLUG = `${PREFIX}-space`;
const UID_FORMAT = /^quest_[0-7][0-9a-hjkmnp-tv-z]{25}$/;
const MIGRATION = resolve(
  __dirname,
  '../../../../../storage-postgres/migrations/0152_quest_uid.sql',
);

describe.skipIf(!HAS_DB)('permanent quest id (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let tables: typeof import('@hypha-platform/storage-postgres');
  let drafts: typeof import('../drafts');
  let mutations: typeof import('../mutations');
  let orm: typeof import('drizzle-orm');
  let origin: import('../../../origin').Origin;
  let spaceId: number;
  let person: number;

  const payload = {
    draft: {
      name: 'Garden',
      goal: 'Grow food',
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
    step: 0,
    pending: null,
  };

  async function newDraft() {
    const saved = await drafts.saveSpaceQuestDraft(
      { spaceSlug: SLUG, authorPersonId: person, payload },
      { db },
    );
    if (!saved.ok) throw new Error('draft not saved');
    return saved.draft;
  }

  async function publish(draft?: { id: number; updatedAt: string }) {
    const { schemaCreateSpaceQuest } = await import('../../validation');
    const result = await mutations.createSpaceQuest(
      {
        spaceSlug: SLUG,
        input: schemaCreateSpaceQuest.parse({
          name: 'Garden',
          goal: 'Grow food',
          leadPersonId: person,
          ...(draft
            ? { draftId: draft.id, expectedUpdatedAt: draft.updatedAt }
            : {}),
        }),
        actor: { id: person, name: 'Ada', avatarUrl: null },
      },
      { db, origin },
    );
    if (!result.ok) throw new Error(`quest not created: ${result.error}`);
    return result.quest;
  }

  beforeAll(async () => {
    tables = await import('@hypha-platform/storage-postgres');
    db = tables.db;
    orm = await import('drizzle-orm');
    drafts = await import('../drafts');
    mutations = await import('../mutations');
    origin = (await import('../../../origin')).appOrigin();
    spaceId = (
      await db
        .insert(tables.spaces)
        .values({ title: PREFIX, slug: SLUG } as never)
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
    const { sql } = orm;
    await db.execute(sql`delete from spaces where id = ${spaceId}`);
    await db.execute(sql`delete from people where id = ${person}`);
  });

  it('the quest takes the id of its draft, and publishing twice resumes it', async () => {
    const draft = await newDraft();
    expect(draft.uid).toMatch(UID_FORMAT);
    const quest = await publish(draft);
    expect(quest.uid).toBe(draft.uid);
    const again = await publish(draft);
    expect([again.id, again.uid]).toEqual([quest.id, draft.uid]);
  });

  it('two publishes of one draft at once make one quest with its id', async () => {
    const draft = await newDraft();
    const [a, b] = await Promise.all([publish(draft), publish(draft)]);
    expect(a.id).toBe(b.id);
    expect([a.uid, b.uid]).toEqual([draft.uid, draft.uid]);
  });

  it('a draft published again after its quest is active gives the new quest a new id', async () => {
    const draft = await newDraft();
    const first = await publish(draft);
    await db
      .update(tables.spaceQuests)
      .set({ status: 'active' })
      .where(orm.eq(tables.spaceQuests.id, first.id));
    const second = await publish(draft);
    expect(second.id).not.toBe(first.id);
    expect(second.uid).toMatch(UID_FORMAT);
    expect(second.uid).not.toBe(first.uid);
    const kept = await drafts.getSpaceQuestDraft(
      { spaceSlug: SLUG, draftId: draft.id },
      { db },
    );
    expect(kept?.uid).toBe(draft.uid);
  });

  it('a quest without a draft gets its own id', async () => {
    expect((await publish()).uid).toMatch(UID_FORMAT);
  });

  it('the migration fills existing rows, and inserts that send no id still work', async () => {
    const { sql } = orm;
    const statements = readFileSync(MIGRATION, 'utf8').split(
      '--> statement-breakpoint',
    );
    const rollback = new Error('rollback');
    type Row = { id: number; uid: string };
    await db
      .transaction(async (tx) => {
        const rows = async (query: ReturnType<typeof sql>) =>
          (await tx.execute(query)).rows as Row[];
        const quest = (slug: string, draftId: number | null, at: string) =>
          rows(sql`insert into space_quests (space_id, slug, name, origin_kind, status, source_draft_id, created_at)
            values (${spaceId}, ${slug}, 'Old', 'app', 'active', ${draftId}, ${at}) returning id`);
        const draft = (at: string) =>
          rows(sql`insert into space_quest_drafts (space_id, author_person_id, payload, created_at)
            values (${spaceId}, ${person}, '{}', ${at}) returning id`);

        await tx.execute(sql`alter table space_quests drop column uid`);
        await tx.execute(sql`alter table space_quest_drafts drop column uid`);
        const [withQuests] = await draft('2026-01-01');
        const [alone] = await draft('2026-01-02');
        const [first] = await quest('old-1', withQuests!.id, '2026-02-01');
        const [second] = await quest('old-2', withQuests!.id, '2026-02-02');
        const [noDraft] = await quest('old-3', null, '2026-02-03');

        for (const statement of statements)
          await tx.execute(sql.raw(statement));

        const quests = await rows(
          sql`select id, uid from space_quests order by id`,
        );
        const allDrafts = await rows(
          sql`select id, uid from space_quest_drafts order by id`,
        );
        const uidOf = (list: Row[], id: number) =>
          list.find((row) => row.id === id)!.uid;
        for (const list of [quests, allDrafts]) {
          for (const row of list) expect(row.uid).toMatch(UID_FORMAT);
          expect(new Set(list.map((row) => row.uid)).size).toBe(list.length);
        }
        const shared = uidOf(allDrafts, withQuests!.id);
        expect(uidOf(quests, first!.id)).toBe(shared);
        expect(uidOf(quests, second!.id)).not.toBe(shared);
        expect(quests.map((row) => row.uid)).not.toContain(
          uidOf(allDrafts, alone!.id),
        );
        // The time part comes from `created_at`: 2026-02-02 sorts before 2026-02-03.
        expect(uidOf(quests, second!.id) < uidOf(quests, noDraft!.id)).toBe(
          true,
        );

        // The previous version of the app sends no id.
        const [late] = await quest('old-4', null, '2026-02-04');
        const [stored] = await rows(
          sql`select id, uid from space_quests where id = ${late!.id}`,
        );
        expect(stored!.uid).toMatch(UID_FORMAT);
        throw rollback;
      })
      .catch((error: unknown) => {
        if (error !== rollback) throw error;
      });
  });
});
