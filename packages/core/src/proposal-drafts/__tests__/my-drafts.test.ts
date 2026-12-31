import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { MY_DRAFTS_MAX, listMyDrafts, sortMyDrafts } from '../server/my-drafts';
import type { MyDraftItem } from '../types';
import { draftRow, recordingDb } from './recording-db';

const ME = 7;

/** A quest draft joined to its space, in the order `listMyDrafts` selects it. */
const questRow = (over: {
  id: number;
  name?: string;
  spaceId?: number;
  spaceSlug?: string;
  spaceTitle?: string;
  updatedAt: string;
}) => [
  over.id,
  over.name ?? 'Clean water',
  over.spaceId ?? 3,
  over.spaceSlug ?? 'sandbox',
  over.spaceTitle ?? 'Sandbox',
  '2026-12-01 08:00:00',
  over.updatedAt,
];

function db(proposals: unknown[][], quests: unknown[][]) {
  return recordingDb(({ sql }) =>
    sql.includes('"space_quest_drafts"') ? quests : proposals,
  );
}

describe('listMyDrafts', () => {
  it('returns quest drafts and proposal drafts in one list, most recently edited first', async () => {
    const { db: database } = db(
      [
        draftRow({
          id: 5,
          title: 'Fund the garden',
          updatedAt: '2026-12-04 10:00:00',
        }),
        draftRow({
          id: 6,
          title: '',
          proposalType: 'collective-agreement',
          spaceId: 4,
          spaceSlug: 'vault-test',
          spaceTitle: 'Vault Test',
          updatedAt: '2026-12-02 10:00:00',
        }),
      ],
      [
        questRow({ id: 9, updatedAt: '2026-12-05 10:00:00' }),
        questRow({
          id: 8,
          name: 'Older quest',
          updatedAt: '2026-12-03 10:00:00',
        }),
      ],
    );
    const drafts = await listMyDrafts({ personId: ME }, { db: database });
    expect(drafts.map((draft) => draft.key)).toEqual([
      'quest:9',
      'proposal:5',
      'quest:8',
      'proposal:6',
    ]);
    expect(drafts[0]).toEqual({
      key: 'quest:9',
      id: 9,
      kind: 'quest',
      title: 'Clean water',
      proposalType: null,
      proposalTypeLabel: null,
      spaceId: 3,
      spaceSlug: 'sandbox',
      spaceName: 'Sandbox',
      resumeUrl: '/en/dho/sandbox/quests/new?draft=9',
      updatedAt: '2026-12-05T10:00:00.000Z',
      createdAt: '2026-12-01T08:00:00.000Z',
    });
    expect(drafts[1]).toEqual({
      key: 'proposal:5',
      id: 5,
      kind: 'proposal',
      title: 'Fund the garden',
      proposalType: 'deploy-funds',
      proposalTypeLabel: 'Funding',
      spaceId: 3,
      spaceSlug: 'sandbox',
      spaceName: 'Sandbox',
      resumeUrl: '/en/dho/sandbox/agreements/create/deploy-funds?draft=5',
      updatedAt: '2026-12-04T10:00:00.000Z',
      createdAt: '2026-12-01T09:00:00.000Z',
    });
    expect(drafts[3]).toMatchObject({
      kind: 'proposal',
      title: '',
      proposalType: 'collective-agreement',
      spaceSlug: 'vault-test',
      resumeUrl: '/en/dho/vault-test/agreements/create?draft=6',
    });
  });

  it('reads only this person’s drafts, of both kinds', async () => {
    const { db: database, sent } = db([], []);
    await listMyDrafts({ personId: ME }, { db: database });
    expect(sent).toHaveLength(2);
    const proposals = sent.find(({ sql }) =>
      sql.includes('"proposal_drafts"'),
    )!;
    const quests = sent.find(({ sql }) =>
      sql.includes('"space_quest_drafts"'),
    )!;
    expect(proposals.sql).toContain('"proposal_drafts"."author_person_id" = $');
    expect(proposals.params).toContain(ME);
    expect(quests.sql).toContain('"space_quest_drafts"."author_person_id" = $');
    expect(quests.params).toContain(ME);
    // Authored only: a quest draft someone else invited this person onto is not "mine".
    expect(quests.sql).not.toContain('selectedLeadPersonId');
    // Payloads are never read for the list.
    expect(proposals.sql).not.toContain('"payload"');
  });

  it('can also list quest drafts the person was invited onto, when asked', async () => {
    const { db: database, sent } = db([], []);
    await listMyDrafts(
      { personId: ME, includeInvitedQuestDrafts: true },
      { db: database },
    );
    const quests = sent.find(({ sql }) =>
      sql.includes('"space_quest_drafts"'),
    )!;
    expect(quests.sql).toContain('selectedLeadPersonId');
    expect(quests.sql).toContain('"space_quest_drafts"."author_person_id" = $');
  });

  it('uses the given language in every resume link', async () => {
    const { db: database } = db(
      [draftRow({ id: 5 })],
      [questRow({ id: 9, updatedAt: '2026-12-05 10:00:00' })],
    );
    const drafts = await listMyDrafts(
      { personId: ME, lang: 'de' },
      { db: database },
    );
    expect(drafts.map((draft) => draft.resumeUrl)).toEqual([
      '/de/dho/sandbox/quests/new?draft=9',
      '/de/dho/sandbox/agreements/create/deploy-funds?draft=5',
    ]);
  });

  it('caps the combined list at the limit, keeping the most recent', async () => {
    const { db: database, sent } = db(
      [
        draftRow({ id: 1, updatedAt: '2026-12-01 10:00:00' }),
        draftRow({ id: 2, updatedAt: '2026-12-03 10:00:00' }),
      ],
      [
        questRow({ id: 3, updatedAt: '2026-12-02 10:00:00' }),
        questRow({ id: 4, updatedAt: '2026-12-04 10:00:00' }),
      ],
    );
    const drafts = await listMyDrafts(
      { personId: ME, limit: 2 },
      { db: database },
    );
    expect(drafts.map((draft) => draft.key)).toEqual(['quest:4', 'proposal:2']);
    // Each kind is read up to the limit, so the merged top is exact.
    for (const statement of sent) expect(statement.params).toContain(2);
  });

  it('keeps the limit within bounds', async () => {
    const { db: database, sent } = db([], []);
    await listMyDrafts({ personId: ME, limit: 10_000 }, { db: database });
    for (const statement of sent) {
      expect(statement.params).toContain(MY_DRAFTS_MAX);
    }
    const again = db([], []);
    await listMyDrafts({ personId: ME, limit: 0 }, { db: again.db });
    for (const statement of again.sent) expect(statement.params).toContain(1);
  });

  it('an empty result is an empty list', async () => {
    const { db: database } = db([], []);
    expect(await listMyDrafts({ personId: ME }, { db: database })).toEqual([]);
  });
});

describe('sortMyDrafts', () => {
  const item = (over: Partial<MyDraftItem>): MyDraftItem => ({
    key: 'proposal:1',
    id: 1,
    kind: 'proposal',
    title: '',
    proposalType: 'airdrop',
    proposalTypeLabel: 'Airdrop',
    spaceId: 1,
    spaceSlug: 's',
    spaceName: 'S',
    resumeUrl: '/',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...over,
  });

  it('orders by last edit, then by kind, then by newest id, and leaves its input alone', () => {
    const input = [
      item({ key: 'a', id: 1, updatedAt: '2026-12-01T00:00:00.000Z' }),
      item({
        key: 'b',
        id: 2,
        kind: 'quest',
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
      item({ key: 'c', id: 3, updatedAt: '2026-12-01T00:00:00.000Z' }),
      item({ key: 'd', id: 4, updatedAt: '2026-12-09T00:00:00.000Z' }),
    ];
    const copy = [...input];
    expect(sortMyDrafts(input).map((draft) => draft.key)).toEqual([
      'd',
      'c',
      'a',
      'b',
    ]);
    expect(input).toEqual(copy);
  });
});
