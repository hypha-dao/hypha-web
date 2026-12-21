import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the link-once rule for a signal's discussion room (#2837): of several
 * links at once exactly one is stored and every caller gets that room; a stored room is never
 * replaced; blank counts as none; archived signals may get a room; the signal's `updated_at` is
 * left alone. Runs only when a database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`); use a
 * throwaway database that has run the migrations. It creates its own rows (prefixed
 * `room-once-`) and deletes them after. Matrix is not used: room creation is faked.
 */
vi.mock('server-only', () => ({}));
vi.mock('../../../matrix/server/room-membership', () => {
  let n = 0;
  return {
    createBotOwnedRoom: vi.fn(async () => {
      // Taken before the pause, so concurrent calls get different rooms.
      const made = ++n;
      // A short pause so concurrent calls all reach the link step together.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { roomId: `!room-once-made-${made}:matrix.example` };
    }),
  };
});
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `room-once-${Date.now()}`;

describe.skipIf(!HAS_DB)('link a signal room once (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let t: typeof import('@hypha-platform/storage-postgres');
  let linkSignalRoomIfNone: typeof import('../link-signal-room')['linkSignalRoomIfNone'];
  let ensureSignalRoom: typeof import('../ensure-signal-room')['ensureSignalRoom'];
  let createCoherence: typeof import('../mutations')['createCoherence'];
  let appOrigin: typeof import('../../../origin')['appOrigin'];
  let eq: typeof import('drizzle-orm')['eq'];
  let like: typeof import('drizzle-orm')['like'];
  let inArray: typeof import('drizzle-orm')['inArray'];
  let spaceId: number;
  let otherSpaceId: number;
  let count = 0;

  const room = (name: string) => `!${PREFIX}-${name}:matrix.example`;
  const UPDATED_AT = new Date('2020-01-02T03:04:05.000Z');

  const signal = async (
    over: { roomId?: string | null; archived?: boolean } = {},
  ) => {
    count += 1;
    // Created through the data layer (which records the origin), then given a fixed `updated_at`.
    const made = await createCoherence(
      {
        creatorId: null,
        spaceId,
        slug: `${PREFIX}-${count}`,
        title: 'T',
        description: 'D',
        type: 'Need',
        priority: 'medium',
        tags: [],
        archived: over.archived ?? false,
      },
      { db, origin: appOrigin() },
    );
    await db
      .update(t.coherences)
      .set({ roomId: over.roomId ?? null, updatedAt: UPDATED_AT })
      .where(eq(t.coherences.id, made.id));
    return { id: made.id, slug: made.slug };
  };
  const stored = async (id: number) => {
    const [row] = await db
      .select({
        roomId: t.coherences.roomId,
        updatedAt: t.coherences.updatedAt,
      })
      .from(t.coherences)
      .where(eq(t.coherences.id, id));
    return row!;
  };

  beforeAll(async () => {
    t = await import('@hypha-platform/storage-postgres');
    db = t.db;
    ({ linkSignalRoomIfNone } = await import('../link-signal-room'));
    ({ ensureSignalRoom } = await import('../ensure-signal-room'));
    ({ createCoherence } = await import('../mutations'));
    ({ appOrigin } = await import('../../../origin'));
    ({ eq, like, inArray } = await import('drizzle-orm'));
    const spaces = await db
      .insert(t.spaces)
      .values([
        { title: 'A', slug: `${PREFIX}-a` },
        { title: 'B', slug: `${PREFIX}-b` },
      ])
      .returning();
    spaceId = spaces[0]!.id;
    otherSpaceId = spaces[1]!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(t.coherences).where(like(t.coherences.slug, `${PREFIX}%`));
    await db
      .delete(t.spaces)
      .where(inArray(t.spaces.id, [spaceId, otherSpaceId]));
  });

  it('links a room to a signal that has none, and leaves updated_at alone', async () => {
    const s = await signal();
    expect(
      await linkSignalRoomIfNone(
        { signalId: s.id, spaceId, roomId: ` ${room('one')} ` },
        { db },
      ),
    ).toEqual({ linked: true, roomId: room('one') });
    const row = await stored(s.id);
    expect(row.roomId).toBe(room('one'));
    expect(row.updatedAt.toISOString()).toBe(UPDATED_AT.toISOString());
  });

  it('never replaces a stored room and returns it', async () => {
    const s = await signal({ roomId: room('kept') });
    expect(
      await linkSignalRoomIfNone(
        { signalId: s.id, spaceId, roomId: room('new') },
        { db },
      ),
    ).toEqual({ linked: false, roomId: room('kept') });
    expect((await stored(s.id)).roomId).toBe(room('kept'));
  });

  it.each([
    ['spaces', '   '],
    ['a tab', '\t'],
    ['mixed whitespace', ' \r\n\t '],
  ])('treats a blank room (%s) as none', async (name, blank) => {
    const s = await signal({ roomId: blank });
    const roomId = room(`blank-${name.replace(/ /g, '-')}`);
    expect(
      await linkSignalRoomIfNone({ signalId: s.id, spaceId, roomId }, { db }),
    ).toEqual({ linked: true, roomId });
  });

  it('links a room to an archived signal, as the app does', async () => {
    const s = await signal({ archived: true });
    expect(
      await linkSignalRoomIfNone(
        { signalId: s.id, spaceId, roomId: room('archived') },
        { db },
      ),
    ).toEqual({ linked: true, roomId: room('archived') });
  });

  it('touches nothing for a signal of another space or one that does not exist', async () => {
    const s = await signal();
    expect(
      await linkSignalRoomIfNone(
        { signalId: s.id, spaceId: otherSpaceId, roomId: room('x') },
        { db },
      ),
    ).toEqual({ linked: false, roomId: null });
    expect((await stored(s.id)).roomId).toBeNull();
    expect(
      await linkSignalRoomIfNone(
        { signalId: 2_147_483_000, spaceId, roomId: room('y') },
        { db },
      ),
    ).toEqual({ linked: false, roomId: null });
  });

  it('stores exactly one of several links at once, and every caller gets that room', async () => {
    const s = await signal();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        linkSignalRoomIfNone(
          { signalId: s.id, spaceId, roomId: room(`race-${i}`) },
          { db },
        ),
      ),
    );
    const kept = (await stored(s.id)).roomId;
    expect(results.filter((r) => r.linked)).toHaveLength(1);
    for (const r of results) expect(r.roomId).toBe(kept);
  });

  it('opens one room for several requests at once (the whole server step)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const s = await signal();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        ensureSignalRoom({ slug: s.slug! }, { db }),
      ),
    );
    const kept = (await stored(s.id)).roomId;
    expect(kept).toMatch(/^!room-once-made-/);
    for (const r of results)
      expect(r).toMatchObject({ ok: true, roomId: kept });
    expect(results.filter((r) => r.ok && r.created)).toHaveLength(1);
    expect(await ensureSignalRoom({ slug: s.slug! }, { db })).toEqual({
      ok: true,
      roomId: kept,
      created: false,
    });
  });
});
