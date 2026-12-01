import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of linking a discussion room to a signal only once (#2610 batch 4a): of two
 * links at once exactly one wins, a linked room is never replaced, an archived signal or a signal
 * of another space gets none, and `updated_at` is left alone. Runs only when a database URL is set
 * (`BRANCH_DB_URL` or `DEFAULT_DB_URL`); use a throwaway database that has run the migrations. It
 * creates its own rows (prefixed `mcp-batch4a-room-`) and deletes them after.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `mcp-batch4a-room-${Date.now()}`;

describe.skipIf(!HAS_DB)('linking a signal room once (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let t: typeof import('@hypha-platform/storage-postgres');
  let q: typeof import('../signal-discussion-queries');
  let writes: typeof import('../signal-write-store');
  let mcpClientOrigin: typeof import('../../../origin')['mcpClientOrigin'];
  let eq: typeof import('drizzle-orm')['eq'];
  let like: typeof import('drizzle-orm')['like'];
  let spaceId: number;
  let otherSpaceId: number;
  let personId: number;

  const room = (name: string) => `!${PREFIX}-${name}:matrix.example`;
  const signal = async (
    slug: string,
    over: { roomId?: string | null; archived?: boolean | null } = {},
  ) => {
    // Created through the data layer (which records the origin), then set up for the case.
    const made = await writes.createSignalUnlessDuplicate(
      {
        spaceId,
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
        roomId: over.roomId ?? null,
        archived: over.archived === undefined ? false : over.archived,
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      })
      .where(eq(t.coherences.id, made.signal.id));
    return made.signal.id;
  };
  const stored = async (id: number) =>
    (
      await db
        .select({
          roomId: t.coherences.roomId,
          updatedAt: t.coherences.updatedAt,
        })
        .from(t.coherences)
        .where(eq(t.coherences.id, id))
    )[0]!;

  beforeAll(async () => {
    t = await import('@hypha-platform/storage-postgres');
    db = t.db;
    q = await import('../signal-discussion-queries');
    writes = await import('../signal-write-store');
    ({ mcpClientOrigin } = await import('../../../origin'));
    ({ eq, like } = await import('drizzle-orm'));
    const spaces = await db
      .insert(t.spaces)
      .values([
        { title: 'A', slug: `${PREFIX}-a` },
        { title: 'B', slug: `${PREFIX}-b` },
      ])
      .returning();
    spaceId = spaces[0]!.id;
    otherSpaceId = spaces[1]!.id;
    const [person] = await db
      .insert(t.people)
      .values({ sub: `${PREFIX}-sub`, slug: PREFIX })
      .returning();
    personId = person!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(t.coherences).where(like(t.coherences.slug, `${PREFIX}%`));
    await db.delete(t.people).where(like(t.people.slug, `${PREFIX}%`));
    await db.delete(t.spaces).where(like(t.spaces.slug, `${PREFIX}%`));
  });

  it('links a room to a signal without one, and leaves updated_at alone', async () => {
    const id = await signal('first');
    const r = await q.linkSignalRoomIfNone(
      { signalId: id, spaceId, roomId: room('one') },
      { db },
    );
    expect(r).toEqual({ linked: true, roomId: room('one') });
    const row = await stored(id);
    expect(row.roomId).toBe(room('one'));
    expect(row.updatedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('never replaces a linked room; reports the one it has', async () => {
    const id = await signal('linked', { roomId: room('kept') });
    const r = await q.linkSignalRoomIfNone(
      { signalId: id, spaceId, roomId: room('new') },
      { db },
    );
    expect(r).toEqual({ linked: false, roomId: room('kept') });
    expect((await stored(id)).roomId).toBe(room('kept'));
  });

  it('a blank room counts as none', async () => {
    const id = await signal('blank', { roomId: '   ' });
    const r = await q.linkSignalRoomIfNone(
      { signalId: id, spaceId, roomId: room('b') },
      { db },
    );
    expect(r.linked).toBe(true);
  });

  it('of many links at once, exactly one wins and all report it', async () => {
    const id = await signal('race');
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        q.linkSignalRoomIfNone(
          { signalId: id, spaceId, roomId: room(`race-${i}`) },
          { db },
        ),
      ),
    );
    const winners = results.filter((r) => r.linked);
    expect(winners).toHaveLength(1);
    const kept = (await stored(id)).roomId;
    expect(kept).toBe(winners[0]!.roomId);
    for (const r of results) expect(r.roomId).toBe(kept);
  });

  it('an archived signal gets no room; a null archived flag counts as not archived', async () => {
    const archived = await signal('archived', { archived: true });
    expect(
      await q.linkSignalRoomIfNone(
        { signalId: archived, spaceId, roomId: room('a') },
        { db },
      ),
    ).toEqual({ linked: false, roomId: null });
    expect((await stored(archived)).roomId).toBeNull();

    const unknown = await signal('null-archived', { archived: null });
    expect(
      (
        await q.linkSignalRoomIfNone(
          { signalId: unknown, spaceId, roomId: room('n') },
          { db },
        )
      ).linked,
    ).toBe(true);
  });

  it('a signal of another space is not touched', async () => {
    const id = await signal('other-space');
    expect(
      await q.linkSignalRoomIfNone(
        { signalId: id, spaceId: otherSpaceId, roomId: room('x') },
        { db },
      ),
    ).toEqual({ linked: false, roomId: null });
    expect((await stored(id)).roomId).toBeNull();
  });

  it('the room lookup returns the title and the creator', async () => {
    const id = await signal('lookup');
    const found = await q.findSignalRoom(
      { spaceId, slug: `${PREFIX}-lookup` },
      { db },
    );
    expect(found).toMatchObject({
      id,
      title: 'T',
      creatorId: personId,
      roomId: null,
    });
  });
});
