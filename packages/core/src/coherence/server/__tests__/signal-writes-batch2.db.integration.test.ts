import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the signal writes of #2775 (batch 2 of #2610): create on a chosen board,
 * the space-scoped lookup, the partial update (only the given fields, `updated_at`, the archived
 * guard, no task field touched) and the vote store (insert, unchanged, replace, remove, archived,
 * concurrency). Runs only when a database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`); use a
 * throwaway database that has run the migrations. It creates its own rows (slugs prefixed
 * `mcp-batch2-`) and deletes them afterwards.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `mcp-batch2-${Date.now()}`;

describe.skipIf(!HAS_DB)('signal writes of batch 2 (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let tables: typeof import('@hypha-platform/storage-postgres');
  let writes: typeof import('../signal-write-store');
  let votes: typeof import('../signal-vote-store');
  let origins: typeof import('../../../origin');
  let sql: typeof import('drizzle-orm')['sql'];
  let eq: typeof import('drizzle-orm')['eq'];
  let and: typeof import('drizzle-orm')['and'];
  let spaceId: number;
  let otherSpaceId: number;
  let person: number;
  let other: number;

  const origin = () =>
    origins.mcpClientOrigin({
      clientId: 'https://client.example/meta.json',
      clientName: 'Example AI',
    });
  let n = 0;
  const create = (space = spaceId, board?: string) => {
    n += 1;
    return writes.createSignalUnlessDuplicate(
      {
        spaceId: space,
        creatorId: person,
        type: 'Need',
        title: `T${n}`,
        description: `D${n}`,
        tags: ['water'],
        ...(board !== undefined ? { board } : {}),
      },
      {
        fingerprint: `${PREFIX}:${n}`,
        windowSeconds: 600,
        sameContent: () => false,
      },
      { db, origin: origin() },
    );
  };
  const rowOf = async (id: number) =>
    (
      await db
        .select()
        .from(tables.coherences)
        .where(eq(tables.coherences.id, id))
    )[0]!;
  const voteRow = async (signalId: number, personId: number) =>
    (
      await db
        .select()
        .from(tables.coherenceUpvotes)
        .where(
          and(
            eq(tables.coherenceUpvotes.coherenceId, signalId),
            eq(tables.coherenceUpvotes.personId, personId),
          ),
        )
    )[0];
  const vote = (
    signalId: number,
    direction: 'up' | 'down',
    votingPower: string,
    personId = person,
  ) =>
    votes.castSignalVote(
      {
        signalId,
        personId,
        direction,
        votingPower,
        maxVotingPower: '1000',
        tokenDecimals: 18,
      },
      { db },
    );

  beforeAll(async () => {
    writes = await import('../signal-write-store');
    votes = await import('../signal-vote-store');
    origins = await import('../../../origin');
    tables = await import('@hypha-platform/storage-postgres');
    db = tables.db;
    ({ sql, eq, and } = await import('drizzle-orm'));

    // A valid workflow needs at least one status; the app's default statuses are used.
    const { DEFAULT_SIGNAL_WORKFLOW } = await import('../../signal-workflow');
    const workflow = {
      statuses: DEFAULT_SIGNAL_WORKFLOW.statuses,
      boards: [
        { slug: 'general', name: 'General', color: 'neutral', position: 0 },
        { slug: 'ops', name: 'Ops', color: 'neutral', position: 1 },
        {
          slug: 'old',
          name: 'Old',
          color: 'neutral',
          position: 2,
          archived: true,
        },
      ],
    };
    [spaceId, otherSpaceId] = (await Promise.all(
      ['a', 'b'].map(
        async (k) =>
          (
            await db
              .insert(tables.spaces)
              .values({
                title: `${PREFIX}-${k}`,
                slug: `${PREFIX}-${k}`,
                signalWorkflow: workflow,
              } as never)
              .returning({ id: tables.spaces.id })
          )[0]!.id,
      ),
    )) as [number, number];
    [person, other] = (await Promise.all(
      ['ada', 'bob'].map(
        async (k) =>
          (
            await db
              .insert(tables.people)
              .values({
                sub: `${PREFIX}-${k}`,
                slug: `${PREFIX}-${k}`,
                name: k,
              } as never)
              .returning({ id: tables.people.id })
          )[0]!.id,
      ),
    )) as [number, number];
  });

  afterAll(async () => {
    if (!db) return;
    await db.execute(
      sql`delete from coherences where space_id in (${spaceId}, ${otherSpaceId})`,
    );
    await db.execute(
      sql`delete from spaces where id in (${spaceId}, ${otherSpaceId})`,
    );
    await db.execute(sql`delete from people where id in (${person}, ${other})`);
  });

  it('creates on a chosen active board, on the default board without one, and refuses an archived board', async () => {
    const onOps = await create(spaceId, 'ops');
    expect(onOps.signal.board).toBe('ops');
    expect((await rowOf(onOps.signal.id)).board).toBe('ops');
    const onDefault = await create();
    expect(onDefault.signal.board).toBe('general');
    await expect(create(spaceId, 'old')).rejects.toBeInstanceOf(
      writes.UnknownBoardError,
    );
    await expect(create(spaceId, 'nope')).rejects.toBeInstanceOf(
      writes.UnknownBoardError,
    );
  });

  it('finds signals by slug in the given space only', async () => {
    const here = await create();
    const there = await create(otherSpaceId);
    const found = await writes.findSignalsInSpace(
      { spaceId, slugs: [here.signal.slug, there.signal.slug, 'coh-none'] },
      { db },
    );
    expect(found.map((s) => s.id)).toEqual([here.signal.id]);
    expect(found[0]).toMatchObject({
      creatorId: person,
      archived: false,
      board: 'general',
      tags: ['water'],
    });
  });

  it('updates only the given fields, sets updated_at, and leaves every task field as it was', async () => {
    const { signal } = await create();
    await db.execute(
      sql`update coherences set updated_at = now() - interval '1 day', due_at = now() + interval '3 days', progress_status = 'todo', priority = 'high' where id = ${signal.id}`,
    );
    const before = await rowOf(signal.id);
    const r = await writes.updateSignalFields(
      {
        signalId: signal.id,
        spaceId,
        expectArchived: false,
        patch: { title: 'New', tags: ['a', 'b'], board: 'ops', type: 'Need' },
      },
      { db },
    );
    expect(r).toMatchObject({
      outcome: 'updated',
      changed: ['title', 'tags', 'board'],
    });
    const after = await rowOf(signal.id);
    expect(after).toMatchObject({
      title: 'New',
      tags: ['a', 'b'],
      board: 'ops',
      type: 'Need',
      description: before.description,
      dueAt: before.dueAt,
      progressStatus: 'todo',
      priority: 'high',
      assigneeIds: before.assigneeIds,
      originKind: before.originKind,
      originClientId: before.originClientId,
      createdAt: before.createdAt,
    });
    expect(after.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
  });

  it('returns the row as stored, and refuses a board that is no longer active', async () => {
    const { signal } = await create();
    // Moved by someone else after a lookup; this edit only changes the title.
    await db.execute(
      sql`update coherences set board = 'ops' where id = ${signal.id}`,
    );
    const r = await writes.updateSignalFields(
      {
        signalId: signal.id,
        spaceId,
        expectArchived: false,
        patch: { title: 'Kept board' },
      },
      { db },
    );
    expect(r).toMatchObject({
      outcome: 'updated',
      changed: ['title'],
      signal: { title: 'Kept board', board: 'ops', archived: false },
    });
    await expect(
      writes.updateSignalFields(
        {
          signalId: signal.id,
          spaceId,
          expectArchived: false,
          patch: { board: 'old', title: 'Never' },
        },
        { db },
      ),
    ).rejects.toBeInstanceOf(writes.UnknownBoardError);
    expect(await rowOf(signal.id)).toMatchObject({
      title: 'Kept board',
      board: 'ops',
    });
  });

  it('an update with nothing new writes nothing, not even updated_at', async () => {
    const { signal } = await create();
    const before = await rowOf(signal.id);
    const r = await writes.updateSignalFields(
      {
        signalId: signal.id,
        spaceId,
        expectArchived: false,
        patch: { title: before.title, tags: ['water'] },
      },
      { db },
    );
    expect(r).toMatchObject({
      outcome: 'unchanged',
      signal: { title: before.title, tags: ['water'] },
    });
    expect((await rowOf(signal.id)).updatedAt).toEqual(before.updatedAt);
  });

  it('archives and unarchives; a changed archived state or another space is a conflict that writes nothing', async () => {
    const { signal } = await create();
    expect(
      await writes.updateSignalFields(
        {
          signalId: signal.id,
          spaceId,
          expectArchived: false,
          patch: { archived: true },
        },
        { db },
      ),
    ).toMatchObject({ outcome: 'updated', changed: ['archived'] });
    // The feature saw it unarchived, but it is archived now.
    expect(
      await writes.updateSignalFields(
        {
          signalId: signal.id,
          spaceId,
          expectArchived: false,
          patch: { title: 'Late' },
        },
        { db },
      ),
    ).toEqual({ outcome: 'conflict' });
    expect(
      await writes.updateSignalFields(
        {
          signalId: signal.id,
          spaceId: otherSpaceId,
          expectArchived: true,
          patch: { archived: false },
        },
        { db },
      ),
    ).toEqual({ outcome: 'conflict' });
    expect((await rowOf(signal.id)).title).not.toBe('Late');
    expect(
      await writes.updateSignalFields(
        {
          signalId: signal.id,
          spaceId,
          expectArchived: true,
          patch: { archived: false },
        },
        { db },
      ),
    ).toMatchObject({ outcome: 'updated' });
    expect((await rowOf(signal.id)).archived).toBe(false);
  });

  it('votes: insert, unchanged, change of power, change of direction, remove, remove again', async () => {
    const { signal } = await create();
    expect(await vote(signal.id, 'up', '500')).toEqual({
      outcome: 'written',
      previous: null,
    });
    const first = await voteRow(signal.id, person);
    expect(first).toMatchObject({
      direction: 'up',
      votingPower: '500',
      maxVotingPower: '1000',
      tokenDecimals: 18,
    });

    expect(await vote(signal.id, 'up', '500')).toEqual({
      outcome: 'unchanged',
      previous: 'up',
    });
    expect((await voteRow(signal.id, person))!.updatedAt).toEqual(
      first!.updatedAt,
    );

    expect(await vote(signal.id, 'up', '250')).toEqual({
      outcome: 'written',
      previous: 'up',
    });
    expect(await vote(signal.id, 'down', '250')).toEqual({
      outcome: 'written',
      previous: 'up',
    });
    expect((await voteRow(signal.id, person))!.direction).toBe('down');

    expect(
      await votes.removeSignalVote(
        { signalId: signal.id, personId: person },
        { db },
      ),
    ).toEqual({ outcome: 'written', previous: 'down' });
    expect(await voteRow(signal.id, person)).toBeUndefined();
    expect(
      await votes.removeSignalVote(
        { signalId: signal.id, personId: person },
        { db },
      ),
    ).toEqual({ outcome: 'unchanged', previous: null });
  });

  it('votes on an archived signal write nothing', async () => {
    const { signal } = await create();
    await vote(signal.id, 'up', '1', other);
    await db.execute(
      sql`update coherences set archived = true where id = ${signal.id}`,
    );
    expect(await vote(signal.id, 'up', '1')).toEqual({ outcome: 'archived' });
    expect(
      await votes.removeSignalVote(
        { signalId: signal.id, personId: other },
        { db },
      ),
    ).toEqual({ outcome: 'archived' });
    expect(await voteRow(signal.id, person)).toBeUndefined();
    expect(await voteRow(signal.id, other)).toBeDefined();
  });

  it('concurrent identical votes store one row, written once', async () => {
    const { signal } = await create();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => vote(signal.id, 'up', '7')),
    );
    expect(results.filter((r) => r.outcome === 'written')).toHaveLength(1);
    expect(results.filter((r) => r.outcome === 'unchanged')).toHaveLength(4);
    const rows = await db
      .select()
      .from(tables.coherenceUpvotes)
      .where(eq(tables.coherenceUpvotes.coherenceId, signal.id));
    expect(rows).toHaveLength(1);
  });
});
