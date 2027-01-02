import { describe, expect, it } from 'vitest';
import type {
  QuestRecord,
  SignalWorkflowConfig,
} from '@hypha-platform/core/client';
import {
  groupQuestsByColumn,
  groupQuestsByLane,
  questDomainDotClass,
  stampQuestsFromAgreementDocuments,
  withChainRejectedProposals,
} from '../quest-board-groups';

function quest(
  partial: Partial<QuestRecord> & Pick<QuestRecord, 'slug' | 'name' | 'status'>,
): QuestRecord {
  return {
    id: 1,
    uid: 'quest_01h455vb4pex5vsknk084sn02q',
    spaceId: 1,
    spaceSlug: 'sandbox',
    spaceTitle: 'Sandbox',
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
    creatorPersonId: null,
    origin: { kind: 'app', clientLabel: null },
    proposalDocumentId: null,
    proposalSlug: null,
    proposalWeb3Id: null,
    proposalStatus: null,
    acceptedAt: null,
    chatRoomId: null,
    health: {
      state: 'on_track',
      marker: 0,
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

const workflow: SignalWorkflowConfig = {
  statuses: [],
  boards: [
    { slug: 'general', name: 'General', color: 'neutral', position: 0 },
    { slug: 'product', name: 'Product', color: 'accent', position: 1 },
    {
      slug: 'old',
      name: 'Old',
      color: 'error',
      position: 2,
      archived: true,
    },
  ],
};

describe('quest board groups', () => {
  it('puts a rejected proposal in the rejected column', () => {
    const columns = groupQuestsByColumn([
      quest({
        slug: 'voting',
        name: 'Voting',
        status: 'proposed',
        proposalStatus: 'onVoting',
        proposalWeb3Id: 4,
      }),
      quest({
        slug: 'down',
        name: 'Down',
        status: 'proposed',
        proposalStatus: 'rejected',
        proposalWeb3Id: 5,
      }),
      quest({ slug: 'gone', name: 'Gone', status: 'archived' }),
    ]);

    expect(columns.proposed.map((item) => item.slug)).toEqual(['voting']);
    expect(columns.rejected.map((item) => item.slug)).toEqual(['down']);
    expect(columns.active).toEqual([]);
  });

  it('hides a proposed quest that never got a published proposal', () => {
    const columns = groupQuestsByColumn([
      quest({ slug: 'orphan', name: 'Orphan', status: 'proposed' }),
      quest({
        slug: 'brand-groundwork-brand-key-voice-and-canvas',
        name: 'Brand groundwork',
        status: 'proposed',
        proposalStatus: 'rejected',
      }),
      quest({
        slug: 'voting',
        name: 'Voting',
        status: 'proposed',
        proposalStatus: 'onVoting',
        proposalWeb3Id: 4,
      }),
    ]);
    expect(columns.proposed.map((item) => item.slug)).toEqual(['voting']);
    expect(columns.rejected).toEqual([]);
    expect(columns.active).toEqual([]);
    expect(columns.paused).toEqual([]);
    expect(columns.completed).toEqual([]);
  });

  it('moves a proposed quest to Rejected when the chain vote was not accepted', () => {
    const open = quest({
      slug: 'open',
      name: 'Open',
      status: 'proposed',
      proposalWeb3Id: 4,
      proposalStatus: 'onVoting',
    });
    const lost = quest({
      slug: 'lost',
      name: 'Lost',
      status: 'proposed',
      proposalWeb3Id: 9,
      proposalStatus: null,
    });
    const withdrawn = quest({
      slug: 'pulled',
      name: 'Pulled',
      status: 'proposed',
      proposalWeb3Id: 9,
      proposalStatus: 'onVoting',
    });

    const stamped = withChainRejectedProposals([open, lost], [9n], []);
    expect(
      groupQuestsByColumn(stamped).rejected.map((item) => item.slug),
    ).toEqual(['lost']);
    expect(
      groupQuestsByColumn(stamped).proposed.map((item) => item.slug),
    ).toEqual(['open']);

    const kept = withChainRejectedProposals([withdrawn], [9n], [9n]);
    expect(groupQuestsByColumn(kept).proposed).toEqual([]);
    expect(groupQuestsByColumn(kept).rejected).toEqual([]);
    expect(kept[0]?.proposalWithdrawn).toBe(true);
    expect(kept[0]?.proposalStatus).toBeNull();
  });

  it('hides Energy withdrawn proposals that already carry a rejected stamp', () => {
    const brand = quest({
      id: 21,
      slug: 'brand-groundwork-brand-key-voice-and-canvas',
      name: 'Brand groundwork',
      status: 'proposed',
      proposalDocumentId: 5997,
      proposalWeb3Id: 6235,
      proposalStatus: 'rejected',
    });
    const iac = quest({
      id: 28,
      slug: 'iac-terraform-hypha-energy-azure',
      name: 'IAC Terraform',
      status: 'proposed',
      proposalDocumentId: 6014,
      proposalWeb3Id: 6252,
      proposalStatus: 'rejected',
    });
    const stamped = withChainRejectedProposals(
      [brand, iac],
      [6252],
      [6235, 6228, 6222],
    );
    const columns = groupQuestsByColumn(stamped);
    expect(columns.rejected.map((item) => item.slug)).toEqual([
      'iac-terraform-hypha-energy-azure',
    ]);
    expect(columns.proposed).toEqual([]);
    expect(stamped[0]?.proposalWithdrawn).toBe(true);
    expect(stamped[0]?.proposalStatus).toBeNull();
    expect(stamped[0]?.proposalWeb3Id).toBe(6235);
  });

  it('moves a proposed quest to Active when the chain vote was accepted', () => {
    const passed = quest({
      slug: 'passed',
      name: 'Passed',
      status: 'proposed',
      proposalWeb3Id: 12,
      proposalStatus: 'onVoting',
    });
    const voting = quest({
      slug: 'voting',
      name: 'Voting',
      status: 'proposed',
      proposalWeb3Id: 4,
      proposalStatus: 'onVoting',
    });
    const columns = groupQuestsByColumn(
      withChainRejectedProposals([passed, voting], [], [], [12n]),
    );
    expect(columns.active.map((item) => item.slug)).toEqual(['passed']);
    expect(columns.proposed.map((item) => item.slug)).toEqual(['voting']);
  });

  it('lanes quests by domain and sends a missing domain to the default board', () => {
    const lanes = groupQuestsByLane(
      [
        quest({ slug: 'plain', name: 'Plain', status: 'active' }),
        quest({
          slug: 'built',
          name: 'Built',
          status: 'active',
          domain: 'product',
        }),
        quest({
          slug: 'retired',
          name: 'Retired',
          status: 'paused',
          domain: 'old',
        }),
      ],
      workflow,
    );

    expect(lanes.map((lane) => lane.domain.slug)).toEqual([
      'general',
      'product',
    ]);
    expect(lanes[0]?.columns.active.map((item) => item.slug)).toEqual([
      'plain',
    ]);
    expect(lanes[0]?.columns.paused.map((item) => item.slug)).toEqual([
      'retired',
    ]);
    expect(lanes[1]?.columns.active.map((item) => item.slug)).toEqual([
      'built',
    ]);
  });

  it('keeps proposed status until withdrawal data has loaded', () => {
    const voting = quest({
      slug: 'maybe',
      name: 'Maybe',
      status: 'proposed',
      proposalWeb3Id: 9,
      proposalStatus: 'onVoting',
    });
    const pending = withChainRejectedProposals([voting], [9n], undefined);
    expect(pending[0]?.proposalStatus).toBe('onVoting');
    const loaded = withChainRejectedProposals([voting], [9n], []);
    expect(loaded[0]?.proposalStatus).toBe('rejected');
  });

  it('falls back to the default workflow when every board is archived', () => {
    const lanes = groupQuestsByLane(
      [quest({ slug: 'plain', name: 'Plain', status: 'active' })],
      {
        statuses: [],
        boards: [
          {
            slug: 'old',
            name: 'Old',
            color: 'error',
            position: 0,
            archived: true,
          },
        ],
      },
    );
    expect(lanes.length).toBeGreaterThan(0);
    expect(lanes.some((lane) => lane.columns.active.length > 0)).toBe(true);
  });

  it('keeps a rejected stamp unpublished unless an agreement supplies an on-chain id', () => {
    const marker = (slug: string) =>
      `<!-- hypha-quest-proposal:start\n${encodeURIComponent(
        JSON.stringify({ name: slug, questSlug: slug }),
      )}\nhypha-quest-proposal:end -->`;
    const orphan = quest({
      slug: 'brand-groundwork-brand-key-voice-and-canvas',
      name: 'Brand groundwork',
      status: 'proposed',
      proposalStatus: 'rejected',
    });
    const lost = quest({
      slug: 'lost',
      name: 'Lost',
      status: 'proposed',
      proposalStatus: 'rejected',
    });
    const stamped = stampQuestsFromAgreementDocuments([orphan, lost], {
      onVoting: [],
      accepted: [],
      rejected: [{ id: 2, description: marker('lost'), web3ProposalId: 9 }],
    });
    const columns = groupQuestsByColumn(stamped);
    expect(columns.rejected.map((item) => item.slug)).toEqual(['lost']);
    expect(
      stamped.find((item) => item.slug === orphan.slug)?.proposalWeb3Id,
    ).toBeNull();
    expect(stamped.find((item) => item.slug === 'lost')?.proposalWeb3Id).toBe(
      9,
    );
  });

  it('does not reject an open linked proposal from an older slug match', () => {
    const marker = (slug: string) =>
      `<!-- hypha-quest-proposal:start\n${encodeURIComponent(
        JSON.stringify({ name: slug, questSlug: slug }),
      )}\nhypha-quest-proposal:end -->`;
    const open = quest({
      slug: 'pilot-meter',
      name: 'Pilot',
      status: 'proposed',
      proposalWeb3Id: 45,
      proposalStatus: 'onVoting',
    });
    const stamped = stampQuestsFromAgreementDocuments([open], {
      onVoting: [],
      accepted: [],
      rejected: [
        {
          id: 2,
          description: marker('pilot-meter'),
          web3ProposalId: 44,
        },
      ],
    });
    expect(stamped[0]?.proposalStatus).toBe('onVoting');
    expect(stamped[0]?.proposalWeb3Id).toBe(45);
    expect(groupQuestsByColumn(stamped).rejected).toEqual([]);
    expect(
      groupQuestsByColumn(stamped).proposed.map((item) => item.slug),
    ).toEqual(['pilot-meter']);
  });

  it('does not copy an open agreement id onto a predicted rejection', () => {
    const marker = (slug: string) =>
      `<!-- hypha-quest-proposal:start\n${encodeURIComponent(
        JSON.stringify({ name: slug, questSlug: slug }),
      )}\nhypha-quest-proposal:end -->`;
    const predicted = quest({
      slug: 'pilot-meter',
      name: 'Pilot',
      status: 'proposed',
      proposalStatus: 'rejected',
    });
    const stamped = stampQuestsFromAgreementDocuments([predicted], {
      onVoting: [
        {
          id: 3,
          description: marker('pilot-meter'),
          web3ProposalId: 45,
        },
      ],
      accepted: [],
      rejected: [],
    });
    expect(stamped[0]?.proposalStatus).toBe('rejected');
    expect(stamped[0]?.proposalWeb3Id).toBeNull();
    expect(groupQuestsByColumn(stamped).rejected).toEqual([]);
  });

  it('moves an unlinked quest to Rejected when its agreement was rejected', () => {
    const voting = quest({
      slug: 'voting',
      name: 'Voting',
      status: 'proposed',
      proposalStatus: 'onVoting',
    });
    const lost = quest({
      slug: 'lost',
      name: 'Lost',
      status: 'proposed',
      proposalStatus: 'onVoting',
    });
    const linked = quest({
      slug: 'linked-lost',
      name: 'Linked',
      status: 'proposed',
      proposalDocumentId: 8,
    });
    const marker = (slug: string) =>
      `<!-- hypha-quest-proposal:start\n${encodeURIComponent(
        JSON.stringify({ name: slug, questSlug: slug }),
      )}\nhypha-quest-proposal:end -->`;
    const stamped = stampQuestsFromAgreementDocuments([voting, lost, linked], {
      onVoting: [{ id: 1, description: marker('voting'), web3ProposalId: 4 }],
      accepted: [],
      rejected: [
        { id: 2, description: marker('lost'), web3ProposalId: 9 },
        { id: 8, web3ProposalId: 10 },
      ],
    });
    const columns = groupQuestsByColumn(stamped);
    expect(columns.proposed.map((item) => item.slug)).toEqual(['voting']);
    expect(columns.rejected.map((item) => item.slug)).toEqual([
      'lost',
      'linked-lost',
    ]);
    expect(stamped.find((item) => item.slug === 'lost')?.proposalWeb3Id).toBe(
      9,
    );
    expect(
      stamped.find((item) => item.slug === 'linked-lost')?.proposalWeb3Id,
    ).toBe(10);
  });

  it('prefers a finished agreement over a stale on-voting marker for the same slug', () => {
    const marker = (slug: string) =>
      `<!-- hypha-quest-proposal:start\n${encodeURIComponent(
        JSON.stringify({ name: slug, questSlug: slug }),
      )}\nhypha-quest-proposal:end -->`;
    const lost = quest({
      slug: 'lost',
      name: 'Lost',
      status: 'proposed',
      proposalStatus: 'onVoting',
    });
    const passed = quest({
      slug: 'passed',
      name: 'Passed',
      status: 'proposed',
      proposalStatus: 'onVoting',
    });
    const columns = groupQuestsByColumn(
      stampQuestsFromAgreementDocuments([lost, passed], {
        onVoting: [
          { id: 1, description: marker('lost'), web3ProposalId: 4 },
          { id: 3, description: marker('passed'), web3ProposalId: 6 },
        ],
        accepted: [{ id: 4, description: marker('passed'), web3ProposalId: 7 }],
        rejected: [{ id: 2, description: marker('lost'), web3ProposalId: 5 }],
      }),
    );
    expect(columns.rejected.map((item) => item.slug)).toEqual(['lost']);
    expect(columns.active.map((item) => item.slug)).toEqual(['passed']);
    expect(columns.proposed.map((item) => item.slug)).toEqual([]);
  });

  it('maps domain colors to the existing color tokens', () => {
    expect(questDomainDotClass('accent')).toBe('bg-domain-blue');
    expect(questDomainDotClass('warn')).toBe('bg-warning-9');
    expect(questDomainDotClass('success')).toBe('bg-success-9');
    expect(questDomainDotClass('error')).toBe('bg-error-9');
    expect(questDomainDotClass('neutral')).toBe('bg-neutral-9');
    expect(questDomainDotClass('sky')).toBe('bg-domain-sky');
    expect(questDomainDotClass('teal')).toBe('bg-domain-teal');
    expect(questDomainDotClass('indigo')).toBe('bg-domain-indigo');
    expect(questDomainDotClass('purple')).toBe('bg-domain-purple');
    expect(questDomainDotClass('pink')).toBe('bg-domain-pink');
    expect(questDomainDotClass('orange')).toBe('bg-domain-orange');
    expect(questDomainDotClass(null)).toBe('bg-neutral-9');
  });
});
