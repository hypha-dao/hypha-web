import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The create form's hold on a slug (#2784) on a real database: taken for everyone else, given up
 * in the transaction that writes the Space, or when the try ends.
 *
 * Runs only when CHANNEL_TEST_PLATFORM_DATABASE_URL is set: a throwaway database with every
 * migration applied, never a shared, preview or production one.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('../../../data-access/connection', () => ({
  connectionFor: () => state.db,
}));

import { isSlugTakenBeyondHypha } from '../../../space-index/server/store';
import { SLUG_HOLD_MS, SLUG_RETRY_MS } from '../../../app-operations/status';
import {
  MAX_FORM_HOLDS,
  holdSlugForForm,
  releaseSlugForForm,
} from '../form-slug-hold';
import { createSpace } from '../mutations';

const RUN = `${Date.now() % 1_000_000}`;

describe.skipIf(!URL)('create form slug hold (database)', () => {
  let pool: Pool;
  const slug = (name: string) => `form-${RUN}-${name}`;
  const sub = (name: string) => `did:test:form-${RUN}-${name}`;
  /** A new try of this person's, or the one named. */
  const by = (who: string, id: string = randomUUID()) => ({ sub: who, id });
  const later = (ms: number) => new Date(Date.now() + ms);
  const rows = async (s: string) =>
    (await pool.query('select * from space_slugs where slug = $1', [s])).rows;
  const taken = (s: string, who: string | null, now = new Date()) =>
    isSlugTakenBeyondHypha(s, { now, sub: who }, { db: state.db as never });
  const create = (s: string, formHoldOf?: string) =>
    createSpace({ title: 'T', slug: s, description: 'x' } as never, {
      db: state.db as never,
      formHoldOf,
    });

  beforeAll(() => {
    pool = new Pool({ connectionString: URL, max: 5 });
    state.db = drizzle(pool);
  });
  afterAll(async () => {
    const like = [`form-${RUN}-%`];
    await pool.query('delete from spaces where slug like $1', like);
    await pool.query('delete from space_slugs where slug like $1', like);
    await pool.end();
  });

  it('holds a free slug for 24 hours, 1 hour against the same person', async () => {
    const at = new Date();
    const s = slug('times');
    await expect(holdSlugForForm(s, by(sub('a')), { now: at })).resolves.toBe(
      'held',
    );
    const [row] = await rows(s);
    expect(row.state).toBe('reserved');
    expect(row.expires_at.getTime() - at.getTime()).toBe(SLUG_HOLD_MS);
    expect(row.retry_from.getTime() - at.getTime()).toBe(SLUG_RETRY_MS);

    await expect(holdSlugForForm(s, by(sub('b')))).resolves.toBe('taken');
    await expect(holdSlugForForm(s, by(sub('a')))).resolves.toBe('taken');
    expect(await taken(s, null)).toBe(true);
    expect(await taken(s, sub('a'))).toBe(true);

    const afterRetry = later(SLUG_RETRY_MS + 1_000);
    expect(await taken(s, sub('a'), afterRetry)).toBe(false);
    expect(await taken(s, sub('b'), afterRetry)).toBe(true);
    expect(await taken(s, null, later(SLUG_HOLD_MS + 1_000))).toBe(false);
    await expect(
      holdSlugForForm(s, by(sub('a')), { now: afterRetry }),
    ).resolves.toBe('held');
  });

  it('a Space that has the slug refuses the hold', async () => {
    const s = slug('exists');
    await create(s);
    await expect(holdSlugForForm(s, by(sub('a')))).resolves.toBe('taken');
  });

  it('saving the Space gives the hold up with it', async () => {
    const s = slug('saved');
    await holdSlugForForm(s, by(sub('c')));
    await expect(create(s, sub('c'))).resolves.toMatchObject({ slug: s });
    const [row] = await rows(s);
    expect(row).toMatchObject({
      state: 'owned',
      operation_id: null,
      expires_at: null,
    });
  });

  it("another person's hold still refuses the Space, and stays", async () => {
    const s = slug('other');
    await holdSlugForForm(s, by(sub('d')));
    await expect(create(s, sub('e'))).rejects.toThrow();
    expect((await rows(s))[0]).toMatchObject({
      state: 'reserved',
      reserved_for_sub: sub('d'),
    });
  });

  it('a Space that cannot be written keeps the hold until it is released', async () => {
    const s = slug('failed');
    const mine = by(sub('f'));
    await holdSlugForForm(s, mine);
    await expect(
      createSpace({ title: null, slug: s } as never, {
        db: state.db as never,
        formHoldOf: sub('f'),
      }),
    ).rejects.toThrow();
    expect(await rows(s)).toHaveLength(1);
    // Not another person's, though they know the id, and not another try of the same person.
    await releaseSlugForForm(s, by(sub('e'), mine.id));
    await releaseSlugForForm(s, by(sub('f')));
    expect(await rows(s)).toHaveLength(1);
    await releaseSlugForForm(s, mine);
    expect(await rows(s)).toHaveLength(0);
  });

  it('keeps to the limit when many are asked at once', async () => {
    const results = await Promise.all(
      Array.from({ length: MAX_FORM_HOLDS * 3 }, (_, i) =>
        holdSlugForForm(slug(`burst-${i}`), by(sub('h'))),
      ),
    );
    expect(results.filter((r) => r === 'held')).toHaveLength(MAX_FORM_HOLDS);
  });

  it(`holds at most ${MAX_FORM_HOLDS} slugs for one person`, async () => {
    for (let i = 0; i < MAX_FORM_HOLDS; i++)
      await expect(
        holdSlugForForm(slug(`cap-${i}`), by(sub('g'))),
      ).resolves.toBe('held');
    await expect(holdSlugForForm(slug('cap-over'), by(sub('g')))).resolves.toBe(
      'skipped',
    );
    expect(await rows(slug('cap-over'))).toHaveLength(0);
    // One of the names already held adds none.
    await expect(
      holdSlugForForm(slug('cap-0'), by(sub('g')), {
        now: later(SLUG_RETRY_MS + 1_000),
      }),
    ).resolves.toBe('held');
  });

  it("another person's try id does not take the hold over", async () => {
    const s = slug('try-id');
    const first = by(sub('i'));
    await holdSlugForForm(s, first);
    await expect(holdSlugForForm(s, by(sub('j'), first.id))).resolves.toBe(
      'taken',
    );
    await expect(holdSlugForForm(s, first)).resolves.toBe('held');
  });
});
