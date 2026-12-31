import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';
import {
  allowSlugRetry,
  claimSpace,
  isSlugFree,
  isSlugTakenBeyondHypha,
  releaseSlug,
  reserveSlug,
} from '../store';
import { SLUG_HOLD_MS, SLUG_RETRY_MS } from '../../../app-operations/status';

/**
 * The Space-to-channel index (#2784) on a real database: one answer when two channels race for a
 * slug or an on-chain Space, Hypha's Spaces indexed by the trigger in the transaction that writes
 * them, and the backfill of migration 0133.
 *
 * Runs only when CHANNEL_TEST_PLATFORM_DATABASE_URL is set: a throwaway database with every
 * migration applied, never a shared, preview or production one.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 300_000 });

const URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const RUN = `${Date.now() % 1_000_000}`;
const WEB3 = 910_000_000 + Number(RUN) * 20;
const MIGRATION = resolve(
  __dirname,
  '../../../../../storage-postgres/migrations/0133_space_channel_index.sql',
);

describe.skipIf(!URL)('Space-to-channel index (database)', () => {
  let pool: Pool;
  let db: { db: never };
  const A = randomUUID();
  const B = randomUUID();
  const slug = (name: string) => `idx-${RUN}-${name}`;
  const now = () => new Date();
  const holder = (channelId: string, op: string, sub = 'did:test:ann') => ({
    channelId,
    operationId: `op_idx${RUN}${op}`,
    sub,
  });
  /** As approve does: the signing window, then the hold. */
  const approved = (at = now(), signingMs = 600_000) => ({
    now: at,
    until: {
      retryFrom: new Date(at.getTime() + signingMs),
      expiresAt: new Date(at.getTime() + SLUG_HOLD_MS),
    },
  });
  /** As a reported hash does: the wallet sent it. */
  const held = (at = now()) => ({
    now: now(),
    until: {
      retryFrom: new Date(at.getTime() + SLUG_RETRY_MS),
      expiresAt: new Date(at.getTime() + SLUG_HOLD_MS),
    },
    sent: true,
  });

  const q = (text: string, values: unknown[] = []) => pool.query(text, values);
  const slugRow = async (s: string) =>
    (await q('select * from space_slugs where slug = $1', [s])).rows[0];
  const ownerOf = async (id: number) =>
    (
      await q('select channel_id from space_owners where web3_space_id = $1', [
        id,
      ])
    ).rows[0]?.channel_id;
  const hyphaSpace = (s: string, web3SpaceId: number | null = null) =>
    q(
      `insert into spaces (title, slug, description, web3_space_id) values ('T', $1, 'x', $2)`,
      [s, web3SpaceId],
    );
  const duplicate = (constraint: string) =>
    expect.objectContaining({ code: '23505', constraint });

  beforeAll(async () => {
    pool = new Pool({ connectionString: URL, max: 10 });
    db = { db: drizzle(pool) as never };
    for (const [id, name] of [
      [A, 'a'],
      [B, 'b'],
    ])
      await q(
        `insert into channels (id, slug, display_name) values ($1, $2, $2)`,
        [id, `idx-${RUN}-${name}`],
      );
  });

  afterAll(async () => {
    if (!pool) return;
    await q(`delete from spaces where slug like $1`, [`idx-${RUN}-%`]);
    await q(`delete from space_slugs where slug like $1`, [`idx-${RUN}-%`]);
    await q(`delete from space_owners where web3_space_id between $1 and $2`, [
      WEB3,
      WEB3 + 19,
    ]);
    await q(`delete from channels where id = any($1::uuid[])`, [[A, B]]);
    await pool.end();
  });

  it('gives a slug to one of two channels that ask at once', async () => {
    const s = slug('race');
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        reserveSlug(
          s,
          holder(i % 2 ? A : B, `race${i}`, `did:test:${i}`),
          approved(),
          db,
        ),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('gives a slug to either a channel or a new Hypha Space, never both', async () => {
    for (let i = 0; i < 6; i += 1) {
      const s = slug(`mixed${i}`);
      const [reserved, created] = await Promise.allSettled([
        reserveSlug(s, holder(A, `mixed${i}`), approved(), db),
        hyphaSpace(s),
      ]);
      const channelHasIt = reserved.status === 'fulfilled' && reserved.value;
      const hyphaHasIt = created.status === 'fulfilled';
      expect([channelHasIt, hyphaHasIt].filter(Boolean)).toHaveLength(1);
      expect((await slugRow(s)).channel_id).toBe(
        channelHasIt ? A : HYPHA_CHANNEL_ID,
      );
    }
  });

  it('records one on-chain Space in one channel only', async () => {
    const claims = await Promise.all([
      claimSpace(
        slug('one-a'),
        holder(A, 'one-a'),
        { web3SpaceId: WEB3, now: now() },
        db,
      ),
      claimSpace(
        slug('one-b'),
        holder(B, 'one-b'),
        { web3SpaceId: WEB3, now: now() },
        db,
      ),
    ]);
    expect([...claims].sort()).toEqual(['claimed', 'other_channel']);
    const [winner, loser] =
      claims[0] === 'claimed' ? ['one-a', 'one-b'] : ['one-b', 'one-a'];
    expect((await slugRow(slug(winner))).state).toBe('owned');
    // Refused whole: the loser's slug was not taken either.
    expect(await slugRow(slug(loser))).toBeUndefined();
    await expect(hyphaSpace(slug('one-h'), WEB3)).rejects.toEqual(
      duplicate('space_owners_web3_space_id'),
    );
    expect(
      (await q('select 1 from spaces where slug = $1', [slug('one-h')]))
        .rowCount,
    ).toBe(0);
  });

  it('refuses a Hypha Space to a channel', async () => {
    await hyphaSpace(slug('hypha'), WEB3 + 1);
    expect(await ownerOf(WEB3 + 1)).toBe(HYPHA_CHANNEL_ID);
    expect(
      await reserveSlug(slug('hypha'), holder(A, 'h'), approved(), db),
    ).toBe(false);
    expect(
      await claimSpace(
        slug('hypha-2'),
        holder(A, 'h2'),
        { web3SpaceId: WEB3 + 1, now: now() },
        db,
      ),
    ).toBe('other_channel');
  });

  it('indexes several Hypha rows on one on-chain id, as the data may have', async () => {
    await hyphaSpace(slug('dup-1'), WEB3 + 2);
    await hyphaSpace(slug('dup-2'), WEB3 + 2);
    expect((await slugRow(slug('dup-2'))).web3_space_id).toBe(WEB3 + 2);
  });

  it('a rename takes the new slug and frees the old one', async () => {
    await hyphaSpace(slug('old'), WEB3 + 3);
    const rename = (to: string) =>
      q('update spaces set slug = $1 where web3_space_id = $2', [to, WEB3 + 3]);
    await rename(slug('new'));
    expect((await slugRow(slug('new'))).web3_space_id).toBe(WEB3 + 3);
    expect(
      await reserveSlug(slug('old'), holder(A, 'old'), approved(), db),
    ).toBe(true);
    // The channel has the old one now: going back is refused, and nothing changes.
    await expect(rename(slug('old'))).rejects.toEqual(
      duplicate('spaces_slug_unique'),
    );
    expect(
      (await q('select slug from spaces where web3_space_id = $1', [WEB3 + 3]))
        .rows[0].slug,
    ).toBe(slug('new'));
    expect((await slugRow(slug('new'))).state).toBe('owned');
  });

  it('other edits, with the slug sent unchanged, leave the index alone', async () => {
    await hyphaSpace(slug('edit'), WEB3 + 4);
    const before = await slugRow(slug('edit'));
    await q(
      `update spaces set slug = slug, title = 'Other', flags = '["archived"]' where slug = $1`,
      [slug('edit')],
    );
    expect(await slugRow(slug('edit'))).toEqual(before);
  });

  it('a rolled back create leaves no index entry; a deleted Space frees its slug', async () => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(
        `insert into spaces (title, slug, description) values ('T', $1, 'x')`,
        [slug('undone')],
      );
      await client.query('rollback');
    } finally {
      client.release();
    }
    expect(await slugRow(slug('undone'))).toBeUndefined();
    await hyphaSpace(slug('gone'), WEB3 + 5);
    await q('delete from spaces where slug = $1', [slug('gone')]);
    expect(await slugRow(slug('gone'))).toBeUndefined();
    expect(await ownerOf(WEB3 + 5)).toBe(HYPHA_CHANNEL_ID);
  });

  it('a sent operation keeps its slug: 1 hour from the same person, 24 hours from others', async () => {
    const s = slug('renew');
    const h = holder(A, 'renew');
    const at = now();
    const later = (ms: number) => new Date(at.getTime() + ms);
    expect(await reserveSlug(s, h, approved(at), db)).toBe(true);
    // The retry moves from the end of the signing window to the hour.
    expect(await reserveSlug(s, h, held(at), db)).toBe(true);
    expect(await slugRow(s)).toMatchObject({
      retry_from: later(SLUG_RETRY_MS),
      expires_at: later(SLUG_HOLD_MS),
    });
    const free = (sub: string, ms: number) =>
      isSlugFree(s, { sub, channelId: A, now: later(ms) }, db);
    expect(await free('did:test:ann', SLUG_RETRY_MS - 1)).toBe(false);
    expect(await free('did:test:ann', SLUG_RETRY_MS)).toBe(true);
    expect(await free('did:test:bob', SLUG_HOLD_MS - 1)).toBe(false);
    expect(await free('did:test:bob', SLUG_HOLD_MS)).toBe(true);
    const taken = (ms: number) =>
      isSlugTakenBeyondHypha(s, { now: later(ms) }, db);
    expect(await taken(SLUG_HOLD_MS - 1)).toBe(true);
    expect(await taken(SLUG_HOLD_MS)).toBe(false);
  });

  it('a sent operation that holds its slug again does not take it back from a newer try', async () => {
    const s = slug('newer');
    const first = holder(A, 'newer1');
    const newer = holder(A, 'newer2');
    const before = new Date(Date.now() - SLUG_RETRY_MS - 1_000);
    await reserveSlug(s, first, held(before), db);
    expect(await reserveSlug(s, newer, approved(), db)).toBe(true);
    expect(await reserveSlug(s, first, held(before), db)).toBe(false);
    expect((await slugRow(s)).operation_id).toBe(newer.operationId);
  });

  it('the same person waits for the end of the reservation in another channel', async () => {
    const s = slug('elsewhere');
    const at = new Date(Date.now() - SLUG_RETRY_MS - 1_000);
    await reserveSlug(s, holder(A, 'here'), held(at), db);
    const free = (channelId: string, when = now()) =>
      isSlugFree(s, { sub: 'did:test:ann', channelId, now: when }, db);
    expect(await free(A)).toBe(true);
    expect(await free(B)).toBe(false);
    expect(await reserveSlug(s, holder(B, 'there'), approved(), db)).toBe(
      false,
    );
    expect(await free(B, new Date(at.getTime() + SLUG_HOLD_MS))).toBe(true);
  });

  it('every reservation needs an end', async () => {
    await expect(
      q(
        `insert into space_slugs (slug, channel_id, state, operation_id) values ($1, $2, 'reserved', 'op_x')`,
        [slug('endless'), A],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'space_slugs_state_check',
    });
  });

  it('the same person can try again after a wallet error, others only after the hold', async () => {
    const s = slug('retry');
    const first = holder(A, 'retry1');
    await reserveSlug(s, first, approved(), db);
    const again = () => reserveSlug(s, holder(A, 'retry2'), approved(), db);
    const free = (sub: string | null, at = now()) =>
      isSlugFree(s, { sub, channelId: A, now: at }, db);
    // While the wallet may still be asked, not even the same person.
    expect(await free('did:test:ann')).toBe(false);
    expect(await again()).toBe(false);
    await allowSlugRetry(s, first, { now: new Date(Date.now() - 1_000) }, db);
    expect(await free('did:test:ann')).toBe(true);
    expect(await free('did:test:bob')).toBe(false);
    expect(await free(null)).toBe(false);
    expect(
      await reserveSlug(s, holder(B, 'bob', 'did:test:bob'), approved(), db),
    ).toBe(false);
    expect(await again()).toBe(true);
    const later = new Date(Date.now() + SLUG_HOLD_MS + 1_000);
    expect(await free(null, later)).toBe(true);
    expect(
      await reserveSlug(
        s,
        holder(B, 'bob', 'did:test:bob'),
        approved(later),
        db,
      ),
    ).toBe(true);
  });

  it('a late hash takes the slug back when nobody has it, and not from its new holder', async () => {
    const past = new Date(Date.now() - 2 * SLUG_HOLD_MS);
    const late = holder(A, 'late');
    await reserveSlug(slug('late'), late, approved(past), db);
    expect(await reserveSlug(slug('late'), late, held(), db)).toBe(true);
    await reserveSlug(slug('late-2'), late, approved(past), db);
    await reserveSlug(
      slug('late-2'),
      holder(B, 'new', 'did:test:bob'),
      approved(),
      db,
    );
    expect(await reserveSlug(slug('late-2'), late, held(), db)).toBe(false);
    expect(
      await claimSpace(
        slug('late-2'),
        late,
        { web3SpaceId: WEB3 + 6, now: now() },
        db,
      ),
    ).toBe('slug_taken');
    // Refused whole: no owner entry either.
    expect(await ownerOf(WEB3 + 6)).toBeUndefined();
  });

  it('a Hypha Space can have a slug whose reservation ran out, not a live one', async () => {
    const past = new Date(Date.now() - 2 * SLUG_HOLD_MS);
    await reserveSlug(
      slug('ran-out'),
      holder(A, 'ran-out'),
      approved(past),
      db,
    );
    await hyphaSpace(slug('ran-out'));
    expect(await slugRow(slug('ran-out'))).toMatchObject({
      channel_id: HYPHA_CHANNEL_ID,
      state: 'owned',
      operation_id: null,
    });
    await reserveSlug(slug('live'), holder(A, 'live'), held(), db);
    await expect(hyphaSpace(slug('live'))).rejects.toEqual(
      duplicate('spaces_slug_unique'),
    );
  });

  it('a claim repeats for the same operation, so a failed channel write can go on', async () => {
    const s = slug('again');
    const h = holder(A, 'again');
    const space = { web3SpaceId: WEB3 + 7, now: now() };
    await reserveSlug(s, h, held(), db);
    expect(await claimSpace(s, h, space, db)).toBe('claimed');
    expect(await claimSpace(s, h, space, db)).toBe('claimed');
    expect(await claimSpace(s, holder(A, 'other'), space, db)).toBe(
      'slug_taken',
    );
    await releaseSlug(s, holder(A, 'other'), { web3SpaceId: WEB3 + 7 }, db);
    expect((await slugRow(s)).state).toBe('owned');
    // Without the on-chain id only a reservation is given up, never a claim.
    await releaseSlug(s, h, {}, db);
    expect((await slugRow(s)).state).toBe('owned');
    await releaseSlug(s, h, { web3SpaceId: WEB3 + 8 }, db);
    expect((await slugRow(s)).state).toBe('owned');
    await releaseSlug(s, h, { web3SpaceId: WEB3 + 7 }, db);
    expect(await slugRow(s)).toBeUndefined();
  });

  it('a late repeat of an approval keeps a retry the person already has, and never ends the hold earlier', async () => {
    const s = slug('stale');
    const h = holder(A, 'stale');
    const at = now();
    await reserveSlug(s, h, approved(at), db);
    await allowSlugRetry(s, h, { now: new Date(at.getTime() - 1_000) }, db);
    const before = await slugRow(s);
    // The same operation's approval, delayed: an earlier hold end, a later retry.
    expect(
      await reserveSlug(s, h, approved(new Date(at.getTime() - 60_000)), db),
    ).toBe(true);
    const after = await slugRow(s);
    expect(after.retry_from).toEqual(before.retry_from);
    expect(after.expires_at).toEqual(before.expires_at);
    expect(
      await isSlugFree(
        s,
        { sub: 'did:test:ann', channelId: A, now: now() },
        db,
      ),
    ).toBe(true);
  });

  it("a claim on the Hypha channel is taken only by its own Space's row", async () => {
    const s = slug('hypha-claim');
    const h = holder(HYPHA_CHANNEL_ID, 'hypha-claim');
    await reserveSlug(s, h, held(), db);
    expect(
      await claimSpace(s, h, { web3SpaceId: WEB3 + 15, now: now() }, db),
    ).toBe('claimed');
    // Its channel write is still to come: the Hypha app sees the slug as taken, and cannot take it.
    expect(await isSlugTakenBeyondHypha(s, { now: now() }, db)).toBe(true);
    await expect(hyphaSpace(s, WEB3 + 16)).rejects.toEqual(
      duplicate('spaces_slug_unique'),
    );
    expect(await slugRow(s)).toMatchObject({
      web3_space_id: WEB3 + 15,
      operation_id: h.operationId,
    });
    // The operation's own write goes through, and keeps the operation's claim.
    await hyphaSpace(s, WEB3 + 15);
    expect(await slugRow(s)).toMatchObject({
      channel_id: HYPHA_CHANNEL_ID,
      state: 'owned',
      web3_space_id: WEB3 + 15,
      operation_id: h.operationId,
    });
  });

  it("the Hypha app's check sees other channels' slugs and live reservations", async () => {
    const taken = (s: string, at = now()) =>
      isSlugTakenBeyondHypha(s, { now: at }, db);
    await reserveSlug(slug('seen'), holder(A, 'seen'), approved(), db);
    expect(await taken(slug('seen'))).toBe(true);
    expect(
      await taken(slug('seen'), new Date(Date.now() + 2 * SLUG_HOLD_MS)),
    ).toBe(false);
    await claimSpace(
      slug('seen'),
      holder(A, 'seen'),
      { web3SpaceId: WEB3 + 8, now: now() },
      db,
    );
    expect(await taken(slug('seen'))).toBe(true);
    expect(await taken(slug('never'))).toBe(false);
  });

  /** Runs the migration's statements, then undoes them all. */
  const migrateAndUndo = async (
    prepare: string[],
    check: (
      read: (
        text: string,
        values?: unknown[],
      ) => Promise<Record<string, unknown>[]>,
    ) => Promise<void>,
  ) => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      for (const text of prepare) await client.query(text);
      for (const text of readFileSync(MIGRATION, 'utf8').split(
        '--> statement-breakpoint',
      ))
        await client.query(text);
      await check(
        async (text, values) => (await client.query(text, values)).rows,
      );
    } finally {
      await client.query('rollback');
      client.release();
    }
  };

  it('the backfill indexes what was written without the trigger, and can be repeated', async () => {
    await migrateAndUndo(
      [
        `drop trigger spaces_channel_index on spaces`,
        `insert into spaces (title, slug, description, web3_space_id) values
           ('T', '${slug('bf-1')}', 'x', ${WEB3 + 9}), ('T', '${slug(
          'bf-2',
        )}', 'x', ${WEB3 + 9}),
           ('T', '${slug('BF-Odd Slug')}', 'x', null)`,
        `update spaces set slug = '${slug('bf-renamed')}' where slug = '${slug(
          'bf-2',
        )}'`,
      ],
      async (read) => {
        const rows = await read(
          `select slug, web3_space_id from space_slugs where slug ilike $1 and state = 'owned' order by slug`,
          [`idx-${RUN}-bf-%`],
        );
        expect(rows).toHaveLength(3);
        expect(rows).toContainEqual({
          slug: slug('BF-Odd Slug'),
          web3_space_id: null,
        });
        expect(rows).toContainEqual({
          slug: slug('bf-renamed'),
          web3_space_id: WEB3 + 9,
        });
        expect(
          await read(
            'select channel_id from space_owners where web3_space_id = $1',
            [WEB3 + 9],
          ),
        ).toEqual([{ channel_id: HYPHA_CHANNEL_ID }]);
        expect(
          await read(
            `select 1 from pg_trigger where tgname = 'spaces_channel_index'`,
          ),
        ).toHaveLength(1);
      },
    );
  });

  it('a repeat of the backfill gives a reused Hypha slug the on-chain id of its new Space', async () => {
    await migrateAndUndo(
      [
        `insert into spaces (title, slug, description, web3_space_id) values ('T', '${slug(
          'bf-reused',
        )}', 'x', ${WEB3 + 17})`,
        `drop trigger spaces_channel_index on spaces`,
        `delete from spaces where slug = '${slug('bf-reused')}'`,
        `insert into spaces (title, slug, description, web3_space_id) values ('T', '${slug(
          'bf-reused',
        )}', 'x', ${WEB3 + 18})`,
      ],
      async (read) => {
        expect(
          await read(
            `select web3_space_id from space_slugs where slug = $1 and state = 'owned'`,
            [slug('bf-reused')],
          ),
        ).toEqual([{ web3_space_id: WEB3 + 18 }]);
      },
    );
  });

  it('the trigger function refuses to run for any table but spaces', async () => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(
        'create temp table fake_spaces (slug text, web3_space_id integer)',
      );
      await client.query(
        'create trigger t after insert on fake_spaces for each row execute function spaces_channel_index()',
      );
      await expect(
        client.query(`insert into fake_spaces values ('x', 1)`),
      ).rejects.toMatchObject({ code: '42501' });
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('the backfill stops when a Space cannot be indexed as Hypha’s', async () => {
    await reserveSlug(slug('clash'), holder(A, 'clash'), held(), db);
    await expect(
      migrateAndUndo(
        [
          `drop trigger spaces_channel_index on spaces`,
          `insert into spaces (title, slug, description) values ('T', '${slug(
            'clash',
          )}', 'x')`,
        ],
        async () => undefined,
      ),
    ).rejects.toThrow(/1 Space\(s\) are not indexed/);
  });
});
