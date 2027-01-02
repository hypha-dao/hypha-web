import { describe, expect, it } from 'vitest';
import { QUEST_LIST_FILTERS } from '../constants';
import {
  applyPredictedClosedProposalStatuses,
  applyProposalStatusesToOverview,
  applyWithdrawnQuestProposals,
  hasPublishedQuestProposal,
  isRejectedProposedQuest,
  questListBucket,
  questOverviewCounts,
} from '../proposal-list-status';
import type { QuestRecord, SpaceQuestsOverview } from '../types';

function quest(
  partial: Partial<QuestRecord> & Pick<QuestRecord, 'id' | 'status'>,
): QuestRecord {
  return {
    uid: `quest_${partial.id}`,
    spaceId: 1,
    spaceSlug: 'sandbox',
    spaceTitle: 'Sandbox',
    slug: `quest-${partial.id}`,
    name: `Quest ${partial.id}`,
    goal: '',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    targetDate: null,
    leadPersonId: null,
    leadName: '',
    leadAvatarUrl: null,
    origin: { kind: 'app', clientLabel: null },
    creatorPersonId: null,
    proposalDocumentId: null,
    proposalSlug: null,
    proposalWeb3Id: null,
    proposalStatus: null,
    acceptedAt: null,
    chatRoomId: null,
    health: {
      state: 'on_track',
      marker: 80,
      summary: '',
      updatesThisWeek: 0,
      lastUpdateAt: null,
      generatedAt: null,
      daysToTarget: null,
    },
    stewardHealthSummaries: false,
    memberUpdateAlerts: false,
    deliverablesEnabled: false,
    milestones: [],
    members: [],
    deliverables: [],
    updates: [],
    tasks: [],
    latestUpdateLine: null,
    latestUpdateAt: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

describe('rejected quest list status', () => {
  it('places Rejected after Completed in the status filter', () => {
    expect(QUEST_LIST_FILTERS).toEqual([
      'active',
      'proposed',
      'paused',
      'completed',
      'rejected',
    ]);
  });

  it('keeps a proposed quest under Proposed until its proposal is rejected', () => {
    const voting = quest({
      id: 1,
      status: 'proposed',
      proposalStatus: 'onVoting',
      proposalWeb3Id: 4,
    });
    const unknown = quest({ id: 2, status: 'proposed', proposalStatus: null });
    expect(isRejectedProposedQuest(voting)).toBe(false);
    expect(isRejectedProposedQuest(unknown)).toBe(false);
    expect(hasPublishedQuestProposal(voting)).toBe(true);
    expect(hasPublishedQuestProposal(unknown)).toBe(false);
    expect(questListBucket(voting)).toBe('proposed');
    expect(questListBucket(unknown)).toBe('unpublished');
    expect(
      isRejectedProposedQuest({ status: 'active', proposalStatus: 'rejected' }),
    ).toBe(false);
  });

  it('does not count an unpublished proposed quest as On voting', () => {
    const orphan = quest({
      id: 8,
      status: 'proposed',
      proposalDocumentId: null,
      proposalWeb3Id: null,
      proposalStatus: null,
    });
    expect(questListBucket(orphan)).toBe('unpublished');
    expect(questOverviewCounts([orphan])).toEqual({
      active: 0,
      proposed: 0,
      paused: 0,
      completed: 0,
      rejected: 0,
      archived: 0,
      total: 0,
    });
  });

  it('moves a proposed quest to Active when its proposal was accepted', () => {
    const accepted = quest({
      id: 7,
      status: 'proposed',
      proposalDocumentId: 20,
      proposalWeb3Id: 8,
      proposalStatus: 'accepted',
    });
    expect(questListBucket(accepted)).toBe('active');
  });

  it('hides a rejected stamp that has no on-chain proposal', () => {
    const orphan = quest({
      id: 13,
      slug: 'brand-groundwork-brand-key-voice-and-canvas',
      status: 'proposed',
      proposalDocumentId: null,
      proposalWeb3Id: null,
      proposalStatus: 'rejected',
    });
    const confirmed = quest({
      id: 14,
      slug: 'iac-terraform-hypha-energy-azure',
      status: 'proposed',
      proposalWeb3Id: 7,
      proposalStatus: 'rejected',
    });
    expect(hasPublishedQuestProposal(orphan)).toBe(false);
    expect(questListBucket(orphan)).toBe('unpublished');
    expect(questListBucket(confirmed)).toBe('rejected');
    expect(questOverviewCounts([orphan, confirmed])).toEqual({
      active: 0,
      proposed: 0,
      paused: 0,
      completed: 0,
      rejected: 1,
      archived: 0,
      total: 1,
    });
  });

  it('moves a proposed quest to Rejected when the proposal status is rejected', () => {
    const rejected = quest({
      id: 3,
      status: 'proposed',
      proposalDocumentId: 11,
      proposalWeb3Id: 6,
      proposalStatus: 'rejected',
    });
    expect(isRejectedProposedQuest(rejected)).toBe(true);
    expect(questListBucket(rejected)).toBe('rejected');
    expect(questListBucket(quest({ id: 4, status: 'completed' }))).toBe(
      'completed',
    );
    expect(questListBucket(quest({ id: 5, status: 'archived' }))).toBe(
      'archived',
    );
  });

  it('stamps proposal status from the outcome map and recounts Proposed without the rejected quests', () => {
    const overview: SpaceQuestsOverview = {
      spaceSlug: 'sandbox',
      spaceTitle: 'Sandbox',
      quests: [
        quest({
          id: 1,
          status: 'proposed',
          proposalDocumentId: 10,
          proposalWeb3Id: 4,
        }),
        quest({
          id: 2,
          status: 'proposed',
          proposalDocumentId: 11,
          proposalWeb3Id: 5,
        }),
        quest({ id: 3, status: 'proposed', proposalDocumentId: 13 }),
        quest({ id: 4, status: 'active', proposalDocumentId: 12 }),
        quest({ id: 5, status: 'completed' }),
        quest({ id: 6, status: 'archived' }),
      ],
      counts: questOverviewCounts([]),
    };

    const next = applyProposalStatusesToOverview(
      overview,
      new Map([
        [10, 'onVoting'],
        [11, 'rejected'],
        [12, 'accepted'],
      ]),
    );

    expect(next.quests.find((item) => item.id === 1)?.proposalStatus).toBe(
      'onVoting',
    );
    expect(next.quests.find((item) => item.id === 2)?.proposalStatus).toBe(
      'rejected',
    );
    expect(next.quests.find((item) => item.id === 3)?.proposalStatus).toBe(
      null,
    );
    expect(questListBucket(next.quests[0]!)).toBe('proposed');
    expect(questListBucket(next.quests[1]!)).toBe('rejected');
    expect(questListBucket(next.quests[2]!)).toBe('unpublished');
    expect(next.counts).toEqual({
      active: 1,
      proposed: 1,
      paused: 0,
      completed: 1,
      rejected: 1,
      archived: 1,
      total: 4,
    });
  });

  it('rejects a closed unconfirmed vote only when the quest has an on-chain id', () => {
    const linked = quest({
      id: 9,
      status: 'proposed',
      proposalWeb3Id: 44,
      proposalStatus: 'onVoting',
    });
    const unlinked = quest({
      id: 10,
      slug: 'pilot-meter',
      status: 'proposed',
      proposalStatus: 'onVoting',
    });
    const stillOpen = quest({
      id: 11,
      status: 'proposed',
      proposalWeb3Id: 45,
      proposalStatus: 'onVoting',
    });
    const linkedOpenSameSlug = quest({
      id: 12,
      slug: 'pilot-meter',
      status: 'proposed',
      proposalWeb3Id: 45,
      proposalStatus: 'onVoting',
    });
    const next = applyPredictedClosedProposalStatuses(
      [linked, unlinked, stillOpen, linkedOpenSameSlug],
      {
        byWeb3Id: new Map([[44, 'rejected']]),
        bySlug: new Map([['pilot-meter', 'rejected']]),
      },
    );
    expect(next[0]?.proposalStatus).toBe('rejected');
    expect(next[1]?.proposalStatus).toBe('rejected');
    expect(next[1]?.proposalWeb3Id).toBeNull();
    expect(next[2]?.proposalStatus).toBe('onVoting');
    expect(next[3]?.proposalStatus).toBe('onVoting');
    expect(questListBucket(next[0]!)).toBe('rejected');
    expect(questListBucket(next[1]!)).toBe('unpublished');
    expect(questListBucket(next[2]!)).toBe('proposed');
    expect(questListBucket(next[3]!)).toBe('proposed');
  });

  it('hides Energy withdrawn proposals instead of counting predicted reject', () => {
    // Real hypha-energy rows (space 453, web3 658). SELECT + chain, not GET.
    const brand = quest({
      id: 21,
      slug: 'brand-groundwork-brand-key-voice-and-canvas',
      status: 'proposed',
      proposalDocumentId: 5997,
      proposalWeb3Id: 6235,
      proposalStatus: 'onVoting',
    });
    const email = quest({
      id: 14,
      slug: 'email-calendar-office-and-cloud',
      status: 'proposed',
      proposalDocumentId: 5990,
      proposalWeb3Id: 6228,
      proposalStatus: 'onVoting',
    });
    const invoice = quest({
      id: 8,
      slug: 'e-invoicing-and-self-billing',
      status: 'proposed',
      proposalDocumentId: 5984,
      proposalWeb3Id: 6222,
      proposalStatus: 'onVoting',
    });
    const iac = quest({
      id: 28,
      slug: 'iac-terraform-hypha-energy-azure',
      status: 'proposed',
      proposalDocumentId: 6014,
      proposalWeb3Id: 6252,
      proposalStatus: 'rejected',
    });
    const competitive = quest({
      id: 30,
      slug: 'competitive-analysis-market-position-m-36',
      status: 'proposed',
      proposalDocumentId: 6039,
      proposalWeb3Id: 6274,
      proposalStatus: 'onVoting',
    });
    const pilot = quest({
      id: 31,
      slug: 'pilot-meter-data-p4-via-energyid-and-a-p1-do',
      status: 'proposed',
      proposalDocumentId: 6040,
      proposalWeb3Id: 6275,
      proposalStatus: 'onVoting',
    });
    const withdrawn = new Set([6235, 6228, 6222]);
    const next = applyWithdrawnQuestProposals(
      applyPredictedClosedProposalStatuses(
        [brand, email, invoice, iac, competitive, pilot],
        {
          byWeb3Id: new Map([
            [6235, 'rejected'],
            [6228, 'rejected'],
            [6222, 'rejected'],
            [6274, 'rejected'],
            [6275, 'rejected'],
          ]),
          withdrawnIds: withdrawn,
        },
      ),
      withdrawn,
    );

    expect(questListBucket(next[0]!)).toBe('unpublished');
    expect(questListBucket(next[1]!)).toBe('unpublished');
    expect(questListBucket(next[2]!)).toBe('unpublished');
    expect(questListBucket(next[3]!)).toBe('rejected');
    expect(questListBucket(next[4]!)).toBe('rejected');
    expect(questListBucket(next[5]!)).toBe('rejected');
    expect(next[0]?.proposalWeb3Id).toBe(6235);
    expect(next[0]?.proposalDocumentId).toBe(5997);
    expect(next[0]?.proposalWithdrawn).toBe(true);
    expect(next[0]?.proposalStatus).toBeNull();
    expect(questOverviewCounts(next)).toEqual({
      active: 0,
      proposed: 0,
      paused: 0,
      completed: 0,
      rejected: 3,
      archived: 0,
      total: 3,
    });

    const neighbors = next.filter((item) => {
      const bucket = questListBucket(item);
      return bucket !== 'archived' && bucket !== 'unpublished';
    });
    expect(neighbors.map((item) => item.slug)).toEqual([
      'iac-terraform-hypha-energy-azure',
      'competitive-analysis-market-position-m-36',
      'pilot-meter-data-p4-via-energyid-and-a-p1-do',
    ]);
  });
});
