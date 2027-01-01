import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  countProposalDrafts,
  findProposalDraft,
  findProposalDrafts,
  insertProposalDraft,
  insertProposalDraftUnlessDuplicate,
  mergeProposalDraftFields,
  removeProposalDraft,
  replaceProposalDraftPayload,
  sameProposalDraftContent,
} from '../server/store';
import { PROPOSAL_DRAFT_STORED_MAX_BYTES } from '../payload';
import { draftRow, recordingDb, tableRow, type Sent } from './recording-db';

const ME = 7;
const AUTHOR_FILTER = '"proposal_drafts"."author_person_id" = $';

/** The statement names the author column and carries this person's id as a parameter. */
function expectOwnedBy(statement: Sent, personId: number) {
  expect(statement.sql).toContain(AUTHOR_FILTER);
  expect(statement.params).toContain(personId);
}

describe('proposal draft store: every statement is scoped to the author', () => {
  it('reads one draft only by id and author', async () => {
    const { db, sent } = recordingDb(() => [
      draftRow({ id: 5, payload: { title: 'Fund the garden' } }),
    ]);
    const draft = await findProposalDraft(
      { draftId: 5, authorPersonId: ME },
      { db },
    );
    expect(sent).toHaveLength(1);
    expectOwnedBy(sent[0]!, ME);
    expect(sent[0]!.sql).toContain('"proposal_drafts"."id" = $');
    expect(draft).toMatchObject({
      id: 5,
      spaceId: 3,
      spaceSlug: 'sandbox',
      proposalType: 'deploy-funds',
      payload: { title: 'Fund the garden' },
    });
  });

  it("someone else's draft is not found: the database returns no row for this author", async () => {
    // The row exists for person 8; the WHERE names person 7, so nothing comes back.
    const { db, sent } = recordingDb(() => []);
    expect(
      await findProposalDraft({ draftId: 5, authorPersonId: ME }, { db }),
    ).toBeNull();
    expectOwnedBy(sent[0]!, ME);
  });

  it('lists only the author’s drafts, newest first, without reading payloads', async () => {
    const { db, sent } = recordingDb(() => [
      draftRow({ id: 9, updatedAt: '2026-12-05 10:00:00' }),
      draftRow({ id: 4, updatedAt: '2026-12-03 10:00:00' }),
    ]);
    const drafts = await findProposalDrafts({ authorPersonId: ME }, { db });
    expectOwnedBy(sent[0]!, ME);
    expect(sent[0]!.sql).toContain(
      'order by "proposal_drafts"."updated_at" desc',
    );
    expect(sent[0]!.sql).not.toContain('"payload"');
    expect(drafts.map((draft) => draft.id)).toEqual([9, 4]);
    expect(drafts[0]).not.toHaveProperty('payload');
  });

  it('filters the list by space and by proposal type, still by author', async () => {
    const { db, sent } = recordingDb(() => []);
    await findProposalDrafts(
      { authorPersonId: ME, spaceId: 3, proposalType: 'airdrop' },
      { db },
    );
    expectOwnedBy(sent[0]!, ME);
    expect(sent[0]!.sql).toContain('"proposal_drafts"."space_id" = $');
    expect(sent[0]!.sql).toContain('"proposal_drafts"."proposal_type" = $');
    expect(sent[0]!.params).toEqual(expect.arrayContaining([ME, 3, 'airdrop']));
  });

  it('an empty list of spaces matches nothing and sends no query', async () => {
    const { db, sent } = recordingDb();
    expect(
      await findProposalDrafts({ authorPersonId: ME, spaceIds: [] }, { db }),
    ).toEqual([]);
    expect(
      await findProposalDrafts({ authorPersonId: ME, spaceSlugs: [] }, { db }),
    ).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('filters the list by space slugs, still by author', async () => {
    const { db, sent } = recordingDb(() => []);
    await findProposalDrafts(
      { authorPersonId: ME, spaceSlugs: ['sandbox', 'vault-test'], limit: 9 },
      { db },
    );
    expectOwnedBy(sent[0]!, ME);
    expect(sent[0]!.sql).toContain('"spaces"."slug" in ($2, $3)');
    expect(sent[0]!.params).toEqual([ME, 'sandbox', 'vault-test', 9]);
  });

  it('leaves out a draft of a type this version does not know', async () => {
    const { db } = recordingDb(() => [
      draftRow({ id: 1, proposalType: 'from-the-future' }),
      draftRow({ id: 2 }),
    ]);
    const drafts = await findProposalDrafts({ authorPersonId: ME }, { db });
    expect(drafts.map((draft) => draft.id)).toEqual([2]);
  });

  it('counts only the author’s drafts in the space', async () => {
    const { db, sent } = recordingDb(() => [[4]]);
    expect(
      await countProposalDrafts({ authorPersonId: ME, spaceId: 3 }, { db }),
    ).toBe(4);
    expectOwnedBy(sent[0]!, ME);
  });

  it('stores a new draft under the author it is given, then reads it back as theirs', async () => {
    const { db, sent } = recordingDb(({ sql }) =>
      sql.startsWith('insert')
        ? [tableRow({ id: 11 })]
        : [draftRow({ id: 11, payload: { title: 'Fund the garden' } })],
    );
    const draft = await insertProposalDraft(
      {
        spaceId: 3,
        authorPersonId: ME,
        proposalType: 'deploy-funds',
        title: 'Fund the garden',
        payload: { title: 'Fund the garden' },
      },
      { db },
    );
    expect(sent[0]!.sql).toMatch(/^insert into "proposal_drafts"/);
    expect(sent[0]!.params).toEqual(
      expect.arrayContaining([3, ME, 'deploy-funds', 'Fund the garden']),
    );
    expectOwnedBy(sent[1]!, ME);
    expect(draft.id).toBe(11);
  });

  it('replaces a payload only on the author’s own draft, in the same space and of the same type', async () => {
    const { db, sent } = recordingDb(({ sql }) =>
      sql.startsWith('update')
        ? [tableRow({ id: 5 })]
        : [draftRow({ id: 5, payload: { title: 'New' } })],
    );
    const draft = await replaceProposalDraftPayload(
      {
        draftId: 5,
        authorPersonId: ME,
        spaceId: 3,
        proposalType: 'deploy-funds',
        title: 'New',
        payload: { title: 'New' },
      },
      { db },
    );
    expect(sent[0]!.sql).toMatch(/^update "proposal_drafts"/);
    expectOwnedBy(sent[0]!, ME);
    expect(sent[0]!.sql).toContain('"proposal_drafts"."space_id" = $');
    expect(sent[0]!.sql).toContain('"proposal_drafts"."proposal_type" = $');
    // Without an expected time the save is not tied to an earlier one.
    expect(sent[0]!.sql).not.toContain('"proposal_drafts"."updated_at" = $');
    expect(draft).toMatchObject({ ok: true, draft: { id: 5 } });
  });

  it("replacing someone else's draft changes nothing and reports none", async () => {
    const { db, sent } = recordingDb(() => []);
    expect(
      await replaceProposalDraftPayload(
        {
          draftId: 5,
          authorPersonId: ME,
          spaceId: 3,
          proposalType: 'deploy-funds',
          title: 'Mine now',
          payload: { title: 'Mine now' },
        },
        { db },
      ),
    ).toEqual({ ok: false, error: 'not_found' });
    // The update ran with the author in its WHERE; no row matched, so no second read.
    expect(sent).toHaveLength(1);
    expectOwnedBy(sent[0]!, ME);
  });

  describe('replacing with the save the form builds on (expectedUpdatedAt)', () => {
    const STORED_AT = '2026-12-02T09:00:00.000Z';
    const replace = (
      db: never,
      expectedUpdatedAt: string,
      over: { spaceId?: number } = {},
    ) =>
      replaceProposalDraftPayload(
        {
          draftId: 5,
          authorPersonId: ME,
          spaceId: over.spaceId ?? 3,
          proposalType: 'deploy-funds',
          title: 'From this form',
          payload: { title: 'From this form' },
          expectedUpdatedAt,
        },
        { db },
      );

    /**
     * One stored draft of this person, last saved at STORED_AT. The update finds it only when
     * the statement asks for exactly that save, as the database would.
     */
    function oneDraft(stored: { title: string } = { title: 'Stored' }) {
      let writes = 0;
      const recording = recordingDb(({ sql, params }) => {
        if (!sql.startsWith('update')) {
          return [
            draftRow({
              id: 5,
              title: stored.title,
              updatedAt: '2026-12-02 09:00:00',
              payload: { title: stored.title },
            }),
          ];
        }
        if (
          sql.includes('"proposal_drafts"."updated_at" = $') &&
          !params.includes(STORED_AT)
        ) {
          return [];
        }
        writes += 1;
        return [tableRow({ id: 5 })];
      });
      return { ...recording, writes: () => writes };
    }

    it('a stale time writes nothing and answers conflict with the stored draft', async () => {
      const { db, sent, writes } = oneDraft({ title: 'Saved in another tab' });
      const result = await replace(db, '2026-12-01T00:00:00.000Z');
      expect(result).toMatchObject({
        ok: false,
        error: 'conflict',
        draft: {
          id: 5,
          updatedAt: STORED_AT,
          payload: { title: 'Saved in another tab' },
        },
      });
      expect(writes()).toBe(0);
      // One update, tied to the expected save and to the author; then one read as the author.
      expect(sent).toHaveLength(2);
      expect(sent[0]!.sql).toMatch(/^update "proposal_drafts"/);
      expect(sent[0]!.sql).toContain('"proposal_drafts"."updated_at" = $');
      expect(sent[0]!.params).toContain('2026-12-01T00:00:00.000Z');
      expectOwnedBy(sent[0]!, ME);
      expect(sent[1]!.sql).toMatch(/^select/);
      expectOwnedBy(sent[1]!, ME);
    });

    it('the current time replaces the draft', async () => {
      const { db, sent, writes } = oneDraft();
      const result = await replace(db, STORED_AT);
      expect(result).toMatchObject({ ok: true, draft: { id: 5 } });
      expect(writes()).toBe(1);
      expect(sent[0]!.params).toContain(STORED_AT);
      expectOwnedBy(sent[0]!, ME);
    });

    it("someone else's draft is not found, whatever time is given", async () => {
      // Nothing comes back for this author: neither from the update nor from the read.
      const { db, sent } = recordingDb(() => []);
      expect(await replace(db, '2026-12-01T00:00:00.000Z')).toEqual({
        ok: false,
        error: 'not_found',
      });
      expectOwnedBy(sent[0]!, ME);
      expectOwnedBy(sent[1]!, ME);
    });

    it('a draft of another space is not found, not a conflict', async () => {
      const { db, writes } = oneDraft();
      expect(
        await replace(db, '2026-12-01T00:00:00.000Z', { spaceId: 99 }),
      ).toEqual({ ok: false, error: 'not_found' });
      expect(writes()).toBe(0);
    });

    it('a time that cannot be read writes nothing', async () => {
      const { db, sent, writes } = oneDraft();
      expect(await replace(db, 'yesterday')).toMatchObject({
        ok: false,
        error: 'conflict',
      });
      expect(writes()).toBe(0);
      expect(sent.some(({ sql }) => sql.startsWith('update'))).toBe(false);
    });
  });

  it('merges fields into the author’s own draft in one statement', async () => {
    const { db, sent } = recordingDb(({ sql }) =>
      sql.startsWith('update')
        ? [tableRow({ id: 5 })]
        : [draftRow({ id: 5, payload: { title: 'New', description: 'Kept' } })],
    );
    const result = await mergeProposalDraftFields(
      {
        draftId: 5,
        authorPersonId: ME,
        fields: { title: 'New' },
        cleared: ['videoUrl'],
      },
      { db },
    );
    expect(sent[0]!.sql).toMatch(/^update "proposal_drafts"/);
    expectOwnedBy(sent[0]!, ME);
    // Cleared names are removed and the given fields laid over what is stored.
    expect(sent[0]!.sql).toContain('::text[]) || ');
    expect(sent[0]!.params).toEqual(
      expect.arrayContaining(['videoUrl', JSON.stringify({ title: 'New' })]),
    );
    expect(result).toMatchObject({ ok: true, draft: { id: 5 } });
  });

  it("merging into someone else's draft is not found", async () => {
    const { db, sent } = recordingDb(() => []);
    expect(
      await mergeProposalDraftFields(
        { draftId: 5, authorPersonId: ME, fields: { title: 'x' }, cleared: [] },
        { db },
      ),
    ).toEqual({ ok: false, error: 'not_found' });
    expectOwnedBy(sent[0]!, ME);
  });

  it('a merge that expects an older save is a conflict when the draft is still theirs', async () => {
    const { db, sent } = recordingDb(({ sql }) =>
      sql.startsWith('update') ? [] : [draftRow({ id: 5, payload: {} })],
    );
    expect(
      await mergeProposalDraftFields(
        {
          draftId: 5,
          authorPersonId: ME,
          fields: { title: 'x' },
          cleared: [],
          expectedUpdatedAt: '2026-12-01T00:00:00.000Z',
        },
        { db },
      ),
    ).toEqual({ ok: false, error: 'conflict' });
    expect(sent[0]!.sql).toContain('"proposal_drafts"."updated_at" = $');
    expectOwnedBy(sent[1]!, ME);
  });

  it('a merge that would make the draft too large writes nothing and says so', async () => {
    const { db, sent } = recordingDb(({ sql }) =>
      sql.startsWith('update')
        ? []
        : [
            draftRow({
              id: 5,
              payload: {},
              updatedAt: '2026-12-02 09:00:00',
            }),
          ],
    );
    // The size of what would be stored is part of the one statement that writes it.
    expect(
      await mergeProposalDraftFields(
        { draftId: 5, authorPersonId: ME, fields: { title: 'x' }, cleared: [] },
        { db },
      ),
    ).toEqual({ ok: false, error: 'too_large' });
    expect(sent[0]!.sql).toMatch(/octet_length\(\(.*\)::text\) <= \$/);
    expect(sent[0]!.params).toContain(PROPOSAL_DRAFT_STORED_MAX_BYTES);
    expectOwnedBy(sent[0]!, ME);
    expectOwnedBy(sent[1]!, ME);

    // The same when the caller expected exactly the save that is there.
    expect(
      await mergeProposalDraftFields(
        {
          draftId: 5,
          authorPersonId: ME,
          fields: { title: 'x' },
          cleared: [],
          expectedUpdatedAt: '2026-12-02T09:00:00.000Z',
        },
        { db },
      ),
    ).toEqual({ ok: false, error: 'too_large' });
  });

  it('an unreadable expected time is a conflict and writes nothing', async () => {
    const { db, sent } = recordingDb();
    expect(
      await mergeProposalDraftFields(
        {
          draftId: 5,
          authorPersonId: ME,
          fields: { title: 'x' },
          cleared: [],
          expectedUpdatedAt: 'yesterday',
        },
        { db },
      ),
    ).toEqual({ ok: false, error: 'conflict' });
    expect(sent).toHaveLength(0);
  });

  it('removes only the author’s own draft', async () => {
    const mine = recordingDb(() => [tableRow({ id: 5 })]);
    expect(
      await removeProposalDraft(
        { draftId: 5, authorPersonId: ME },
        { db: mine.db },
      ),
    ).toBe(true);
    expect(mine.sent[0]!.sql).toMatch(/^delete from "proposal_drafts"/);
    expectOwnedBy(mine.sent[0]!, ME);

    const theirs = recordingDb(() => []);
    expect(
      await removeProposalDraft(
        { draftId: 5, authorPersonId: ME },
        { db: theirs.db },
      ),
    ).toBe(false);
    expectOwnedBy(theirs.sent[0]!, ME);
  });
});

describe('insertProposalDraftUnlessDuplicate', () => {
  const draft = {
    spaceId: 3,
    authorPersonId: ME,
    proposalType: 'deploy-funds' as const,
    title: 'Fund the garden',
    payload: { title: 'Fund the garden', description: 'Soil and seeds' },
  };
  const rule = { windowSeconds: 600, maxDrafts: 25 };

  function db(options: { recent?: unknown[][]; held?: number }) {
    return recordingDb(({ sql }) => {
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.startsWith('insert')) return [tableRow({ id: 21 })];
      if (sql.includes('count(')) return [[options.held ?? 0]];
      return options.recent ?? [];
    });
  }

  it('takes the per-person lock first, then stores a new draft', async () => {
    const { db: database, sent } = db({});
    expect(
      await insertProposalDraftUnlessDuplicate(draft, rule, { db: database }),
    ).toEqual({ kind: 'created', id: 21 });
    expect(sent[0]!.sql).toContain('pg_advisory_xact_lock');
    expect(sent[0]!.params).toContain(`3:${ME}`);
    expectOwnedBy(sent[1]!, ME);
    expectOwnedBy(sent[2]!, ME);
    expect(sent[3]!.sql).toMatch(/^insert into "proposal_drafts"/);
  });

  it('returns the earlier draft when the same content was just stored, whatever the key order', async () => {
    const { db: database, sent } = db({
      recent: [
        [20, { description: 'Soil and seeds', title: 'Fund the garden' }],
      ],
    });
    expect(
      await insertProposalDraftUnlessDuplicate(draft, rule, { db: database }),
    ).toEqual({ kind: 'duplicate', id: 20 });
    expect(sent.some(({ sql }) => sql.startsWith('insert'))).toBe(false);
  });

  it('refuses a new draft at the cap', async () => {
    const { db: database, sent } = db({ held: 25 });
    expect(
      await insertProposalDraftUnlessDuplicate(draft, rule, { db: database }),
    ).toEqual({ kind: 'limit' });
    expect(sent.some(({ sql }) => sql.startsWith('insert'))).toBe(false);
  });

  it('compares content, not key order', () => {
    expect(
      sameProposalDraftContent(
        { a: 1, b: { c: [1, { d: 2, e: 3 }] } },
        { b: { c: [1, { e: 3, d: 2 }] }, a: 1 },
      ),
    ).toBe(true);
    expect(sameProposalDraftContent({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});
