import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Two Compass sections in different spaces must not share a discussion room.
 * Commenting on either is refused as `room_not_bound` before any Matrix read,
 * join or send. Runs only when `BRANCH_DB_URL` or `DEFAULT_DB_URL` is set.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../../data-access/connection', () => ({
  connectionFor: () => holder.db,
}));
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: async () => ({ ok: true }),
}));

const openPerson = vi.hoisted(() => vi.fn());
const openBot = vi.hoisted(() => vi.fn());
const join = vi.hoisted(() => vi.fn());
vi.mock('../../data-access/person-matrix', () => ({
  MatrixRequestError: class MatrixRequestError extends Error {},
  openPersonMatrix: (...args: unknown[]) => openPerson(...args),
  openBotMatrix: () => openBot(),
  joinPersonToRoom: (...args: unknown[]) => join(...args),
}));

import { commentCompassSection } from '../comment-compass-section';
import { mcpClientOrigin } from '../../origin';

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `mcp-compass-room-${Date.now()}`;
const ROOM = `!${PREFIX}-shared:matrix.example`;
const CHANNEL_ID = '11111111-1111-4111-8111-111111111111';

describe.skipIf(!HAS_DB)(
  'comment Compass section shared room (database)',
  () => {
    let db: typeof import('@hypha-platform/storage-postgres')['db'];
    let t: typeof import('@hypha-platform/storage-postgres');
    let inArray: typeof import('drizzle-orm')['inArray'];
    let like: typeof import('drizzle-orm')['like'];
    let spaceA: number;
    let spaceB: number;
    let personId: number;

    const origin = mcpClientOrigin({
      clientId: 'https://client.example/meta.json',
      clientName: 'Example AI',
    });
    const caller = {
      kind: 'user' as const,
      person: { id: 0 },
      address: '0x1',
      via: {
        clientId: 'https://client.example/meta.json',
        scopes: ['spaces:read', 'compass:write'],
        spaceGrants: null,
        clientName: 'Example AI',
      },
    };
    const run = (spaceSlug: string) =>
      commentCompassSection(
        { spaceSlug, sectionKey: 'mission', text: 'I agree' },
        { actor: caller as never, origin, channelId: CHANNEL_ID },
        {
          rateLimiter: { take: async () => ({ ok: true }) },
          environment: null,
        },
      );

    beforeAll(async () => {
      t = await import('@hypha-platform/storage-postgres');
      db = t.db;
      holder.db = db;
      ({ inArray, like } = await import('drizzle-orm'));
      const spaces = await db
        .insert(t.spaces)
        .values([
          { title: 'A', slug: `${PREFIX}-a` },
          { title: 'B', slug: `${PREFIX}-b` },
        ])
        .returning();
      spaceA = spaces[0]!.id;
      spaceB = spaces[1]!.id;
      const [person] = await db
        .insert(t.people)
        .values({
          sub: `${PREFIX}-sub`,
          name: 'Ana',
          surname: 'Example',
          email: `${PREFIX}@example.invalid`,
          slug: PREFIX,
        })
        .returning();
      personId = person!.id;
      caller.person.id = personId;
      await db.insert(t.spaceContextSections).values([
        {
          spaceId: spaceA,
          sectionKey: 'mission',
          markdown: 'A',
          chatRoomId: ROOM,
        },
        {
          spaceId: spaceB,
          sectionKey: 'mission',
          markdown: 'B',
          chatRoomId: ROOM,
        },
      ]);
    });

    afterAll(async () => {
      if (!db) return;
      await db
        .delete(t.spaceContextSections)
        .where(inArray(t.spaceContextSections.spaceId, [spaceA, spaceB]));
      await db.delete(t.spaces).where(inArray(t.spaces.id, [spaceA, spaceB]));
      await db.delete(t.people).where(like(t.people.slug, `${PREFIX}%`));
    });

    beforeAll(() => {
      openPerson.mockReset();
      openBot.mockReset();
      join.mockReset();
    });

    it('commenting on either section is room_not_bound before Matrix', async () => {
      for (const slug of [`${PREFIX}-a`, `${PREFIX}-b`]) {
        openPerson.mockClear();
        openBot.mockClear();
        join.mockClear();
        const r = await run(slug);
        expect(r).toMatchObject({
          ok: false,
          field: 'room',
          reason: 'room_not_bound',
        });
        expect(openPerson).not.toHaveBeenCalled();
        expect(openBot).not.toHaveBeenCalled();
        expect(join).not.toHaveBeenCalled();
      }
    });
  },
);
