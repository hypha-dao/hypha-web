import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the discussion lookups (#2610 batch 3): the room of a signal of one space,
 * how many records point at a room, a person's Matrix accounts and the names of accounts. Runs only
 * when a database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`); use a throwaway database that
 * has run the migrations. It creates its own rows (prefixed `mcp-batch3-`) and deletes them after.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `mcp-batch3-${Date.now()}`;

describe.skipIf(!HAS_DB)('signal discussion lookups (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let t: typeof import('@hypha-platform/storage-postgres');
  let q: typeof import('../signal-discussion-queries');
  let writes: typeof import('../signal-write-store');
  let mcpClientOrigin: typeof import('../../../origin')['mcpClientOrigin'];
  let eq: typeof import('drizzle-orm')['eq'];
  let inArray: typeof import('drizzle-orm')['inArray'];
  let like: typeof import('drizzle-orm')['like'];
  let spaceId: number;
  let otherSpaceId: number;
  let personId: number;

  const sub = `${PREFIX}-sub`;
  const room = (name: string) => `!${PREFIX}-${name}:matrix.example`;
  const mxid = (name: string) => `@${PREFIX}-${name}:matrix.example`;
  const signal = async (
    slug: string,
    roomId: string | null,
    over: { spaceId?: number; archived?: boolean } = {},
  ) => {
    // Created through the data layer (which records the origin), then given its room.
    const made = await writes.createSignalUnlessDuplicate(
      {
        spaceId: over.spaceId ?? spaceId,
        creatorId: personId,
        type: 'Need',
        title: 'T',
        description: 'D',
        tags: [],
      },
      {
        fingerprint: `${PREFIX}:${slug}`,
        windowSeconds: 600,
        sameContent: () => false,
      },
      {
        db,
        origin: mcpClientOrigin({
          clientId: 'https://client.example/meta.json',
          clientName: 'Example AI',
        }),
      },
    );
    await db
      .update(t.coherences)
      .set({
        slug: `${PREFIX}-${slug}`,
        roomId,
        archived: over.archived ?? false,
      })
      .where(eq(t.coherences.id, made.signal.id));
    return made.signal.id;
  };

  beforeAll(async () => {
    t = await import('@hypha-platform/storage-postgres');
    db = t.db;
    q = await import('../signal-discussion-queries');
    writes = await import('../signal-write-store');
    ({ mcpClientOrigin } = await import('../../../origin'));
    ({ eq, inArray, like } = await import('drizzle-orm'));
    const spaces = await db
      .insert(t.spaces)
      .values([
        { title: 'A', slug: `${PREFIX}-a` },
        { title: 'B', slug: `${PREFIX}-b`, chatRoomId: room('space') },
      ])
      .returning();
    spaceId = spaces[0]!.id;
    otherSpaceId = spaces[1]!.id;
    const [person] = await db
      .insert(t.people)
      .values({
        sub,
        name: 'Ana',
        surname: ' Example ',
        email: `${PREFIX}@example.invalid`,
        slug: PREFIX,
      })
      .returning();
    personId = person!.id;
    await db.insert(t.matrixUserLinks).values([
      {
        environment: 'production',
        privyUserId: sub,
        matrixUserId: mxid('prod'),
        encryptedAccessToken: 'x',
      },
      {
        environment: 'preview',
        privyUserId: sub,
        matrixUserId: mxid('prev'),
        encryptedAccessToken: 'y',
      },
    ]);
  });

  afterAll(async () => {
    if (!db) return;
    await db
      .delete(t.matrixUserLinks)
      .where(like(t.matrixUserLinks.privyUserId, `${PREFIX}%`));
    await db.delete(t.documents).where(like(t.documents.slug, `${PREFIX}%`));
    await db.delete(t.coherences).where(like(t.coherences.slug, `${PREFIX}%`));
    await db
      .delete(t.spaces)
      .where(inArray(t.spaces.id, [spaceId, otherSpaceId]));
    await db.delete(t.people).where(like(t.people.slug, `${PREFIX}%`));
  });

  it('finds the room of a signal of its own space only', async () => {
    await signal('one', ` ${room('one')} `);
    await signal('none', null, { archived: true });
    expect(
      await q.findSignalRoom({ spaceId, slug: `${PREFIX}-one` }, { db }),
    ).toMatchObject({
      title: 'T',
      creatorId: personId,
      archived: false,
      roomId: room('one'),
    });
    expect(
      await q.findSignalRoom({ spaceId, slug: `${PREFIX}-none` }, { db }),
    ).toMatchObject({ archived: true, roomId: null });
    expect(
      await q.findSignalRoom(
        { spaceId: otherSpaceId, slug: `${PREFIX}-one` },
        { db },
      ),
    ).toBeNull();
  });

  it('says which records point at a room', async () => {
    const of = async (name: string) => {
      const found = await q.findRoomBindings({ roomId: room(name) }, { db });
      return [found.signalIds.length, found.elsewhere];
    };
    expect(await of('nobody')).toEqual([0, false]);
    const own = await signal('bound', room('bound'));
    expect(await q.findRoomBindings({ roomId: room('bound') }, { db })).toEqual(
      { signalIds: [own], sectionIds: [], documentIds: [], elsewhere: false },
    );
    expect(await of('space')).toEqual([0, true]);
    await signal('points-at-space', room('space'));
    expect(await of('space')).toEqual([1, true]);
    // An archived signal of another space counts.
    await signal('bound-too', room('bound'), {
      spaceId: otherSpaceId,
      archived: true,
    });
    expect(await of('bound')).toEqual([2, false]);
    await signal('with-proposal', room('proposal'));
    await db.insert(t.documents).values({
      creatorId: personId,
      spaceId,
      slug: `${PREFIX}-doc`,
      title: 'P',
      chatRoomId: room('proposal'),
    });
    const proposalBindings = await q.findRoomBindings(
      { roomId: room('proposal') },
      { db },
    );
    expect(proposalBindings.signalIds).toHaveLength(1);
    expect(proposalBindings.documentIds).toHaveLength(1);
    expect(proposalBindings.elsewhere).toBe(false);
    const shared = room('shared-context');
    await db.insert(t.spaceContextSections).values([
      {
        spaceId,
        sectionKey: 'mission',
        markdown: 'A',
        chatRoomId: shared,
      },
      {
        spaceId: otherSpaceId,
        sectionKey: 'mission',
        markdown: 'B',
        chatRoomId: shared,
      },
    ]);
    const sharedBindings = await q.findRoomBindings({ roomId: shared }, { db });
    expect(sharedBindings.sectionIds).toHaveLength(2);
    expect(sharedBindings.signalIds).toEqual([]);
    expect(sharedBindings.documentIds).toEqual([]);
    expect(sharedBindings.elsewhere).toBe(false);
    // The same answer for many rooms at once, the stored padding ignored.
    await signal('padded', ` ${room('padded')} `);
    const names = ['nobody', 'bound', 'space', 'proposal', 'padded'];
    expect(
      await q.findBoundRoomIds(
        { roomIds: [...names.map(room), shared] },
        { db },
      ),
    ).toEqual(new Set([...names.slice(1).map(room), shared]));
    expect(await q.findBoundRoomIds({ roomIds: [] }, { db })).toEqual(
      new Set(),
    );
  });

  it('lists a person’s accounts in every environment, and the names of accounts', async () => {
    const links = await q.findPersonMatrixLinks({ personId }, { db });
    expect(links.map((l) => [l.environment, l.matrixUserId]).sort()).toEqual([
      ['preview', mxid('prev')],
      ['production', mxid('prod')],
    ]);
    expect(
      await q.findPersonMatrixLinks({ personId: personId + 1_000_000 }, { db }),
    ).toEqual([]);
    const names = await q.selectMatrixAccountNames(
      { matrixUserIds: [mxid('prod'), mxid('prev'), mxid('gone')] },
      { db },
    );
    expect([...names.entries()].sort()).toEqual([
      [mxid('prev'), 'Ana Example'],
      [mxid('prod'), 'Ana Example'],
    ]);
    expect(
      (await q.selectMatrixAccountNames({ matrixUserIds: [] }, { db })).size,
    ).toBe(0);
  });

  it('finds one person’s account in one environment', async () => {
    const find = (personId: number, environment: string | null) =>
      q.findPersonMatrixAccount({ personId, environment }, { db });
    expect(await find(personId, 'production')).toBe(mxid('prod'));
    expect(await find(personId, 'preview')).toBe(mxid('prev'));
    expect(await find(personId, 'development')).toBeNull();
    expect(await find(personId, 'unknown')).toBeNull();
    expect(await find(personId, null)).toBeNull();
    expect(await find(personId + 1_000_000, 'production')).toBeNull();
  });
});
