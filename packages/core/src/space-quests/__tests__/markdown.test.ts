import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { parseCreateAgreementWeb2 } from '../../governance/parse-create-agreement-web2';
import { schemaCreateAgreementWeb2 } from '../../governance/validation';
import {
  QUEST_DOCUMENT_LABEL,
  QUEST_PROPOSAL_DESCRIPTION_LIMIT,
} from '../constants';
import {
  buildQuestProposalDescription,
  canMemberEditQuest,
  claimedProposedQuestActivation,
  embeddedQuestProposalMatchesQuest,
  buildEmbeddedQuestProposalPayload,
  isViewerQuestLead,
  mergeRefinedQuestDeliverables,
  mergeRefinedQuestMembers,
  mergeRefinedQuestMilestones,
  parseQuestProposalFromDescription,
  questRecordToProposalDraft,
  questRefineLeadFields,
  slugifyQuestName,
  stripQuestProposalMarker,
  stripViewerYouMarker,
  submittedPublicationTermsMatch,
  withoutPlaceholderLeadDuplicates,
  type EmbeddedQuestProposalPayload,
} from '../markdown';
import type { QuestDraftInput } from '../types';

const draft: QuestDraftInput = {
  name: 'Onboarding matcher',
  goal: 'Match every new joiner to 3 Spaces within their first day.',
  scopeIn: ['Interest survey', 'Matching from Space Context'],
  scopeOut: ['Paid placements'],
  successCriteria: '- 60% join a suggested Space in 7 days',
  rewards: [
    { amount: '2,500', token: 'USDC' },
    { amount: '0.4', token: 'ETH' },
    { amount: '', token: 'HYPHA' },
  ],
  targetDate: 'Jan 15, 2027',
  leadName: 'Vlad K. (you)',
  milestones: [
    {
      name: 'Survey + data',
      description: 'Survey live',
      dueDate: 'Nov 27',
      ownerName: 'Maria S.',
    },
  ],
  members: [
    {
      memberName: 'Maria S.',
      roleLabel: 'Member',
      responsibilities: ['Survey UX', ' '],
    },
  ],
};

describe('quest proposal description', () => {
  it('round-trips the structured quest behind a readable summary', () => {
    const description = buildQuestProposalDescription(
      draft,
      'onboarding-matcher',
    );
    expect(description.startsWith(draft.goal)).toBe(true);
    expect(stripQuestProposalMarker(description)).toBe(draft.goal);

    const parsed = parseQuestProposalFromDescription(description);
    expect(parsed?.questSlug).toBe('onboarding-matcher');
    expect(parsed?.scopeIn).toEqual(draft.scopeIn);
    expect(parsed?.rewards).toEqual([
      { amount: '2,500', token: 'USDC' },
      { amount: '0.4', token: 'ETH' },
    ]);
    expect(parsed?.milestones[0]).toMatchObject({
      order: 1,
      dueDate: 'Nov 27',
    });
    expect(parsed?.members[0]?.responsibilities).toEqual(['Survey UX']);
  });

  it('ignores descriptions without a quest marker', () => {
    expect(parseQuestProposalFromDescription('Plain proposal')).toBeNull();
    expect(parseQuestProposalFromDescription(null)).toBeNull();
  });

  it('matches a proposal only when every term matches the quest', () => {
    const slug = 'onboarding-matcher';
    const description = buildQuestProposalDescription(draft, slug);
    const parsed = parseQuestProposalFromDescription(description);
    const quest = {
      slug,
      name: draft.name.trim(),
      goal: draft.goal.trim(),
      scopeIn: draft.scopeIn,
      scopeOut: draft.scopeOut,
      scopeInMarkdown: '',
      scopeOutMarkdown: '',
      successCriteria: draft.successCriteria.trim(),
      rewards: draft.rewards.filter(
        (reward) => reward.amount.trim() && reward.token.trim(),
      ),
      targetDate: draft.targetDate,
      leadName: draft.leadName.trim(),
      milestones: draft.milestones.map((milestone, index) => ({
        order: index + 1,
        name: milestone.name.trim(),
        description: milestone.description.trim(),
        dueDate: milestone.dueDate?.trim() || null,
        ownerName: milestone.ownerName?.trim() || null,
      })),
      members: draft.members.map((member, index) => ({
        order: index + 1,
        memberName: member.memberName.trim(),
        roleLabel: member.roleLabel ?? null,
        responsibilities: member.responsibilities
          .map((item) => item.trim())
          .filter(Boolean),
      })),
    };

    expect(parsed && embeddedQuestProposalMatchesQuest(parsed, quest)).toBe(
      true,
    );
    expect(
      parsed &&
        embeddedQuestProposalMatchesQuest(parsed, {
          ...quest,
          goal: 'A different goal',
        }),
    ).toBe(false);
    expect(
      parsed &&
        embeddedQuestProposalMatchesQuest(parsed, {
          ...quest,
          slug: 'same-terms-other-slug',
        }),
    ).toBe(false);
    expect(
      parsed &&
        embeddedQuestProposalMatchesQuest(
          {
            ...(parsed as EmbeddedQuestProposalPayload),
            questSlug: slug,
            goal: 'Changed after the quest was saved',
          },
          quest,
        ),
    ).toBe(false);
    expect(
      embeddedQuestProposalMatchesQuest(
        { name: draft.name } as EmbeddedQuestProposalPayload,
        quest,
      ),
    ).toBe(false);
  });

  it('keeps a lone placeholder lead and drops the invented duties', () => {
    const members = withoutPlaceholderLeadDuplicates([
      {
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery', 'Unblock reviews'],
      },
    ]);
    expect(members).toEqual([
      {
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead',
        responsibilities: [],
      },
    ]);
  });

  it('drops a placeholder lead when that person already has a real assignment', () => {
    const members = withoutPlaceholderLeadDuplicates([
      {
        personId: 7,
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery', 'Unblock reviews'],
      },
      {
        personId: 7,
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead / QA runner',
        responsibilities: [
          'Run the create flow for tip 397c602e9 and own the numbered evidence set (E1-E9)',
          'Own the final PASS/FAIL checklist and the go/no-go call for this tip',
        ],
      },
      {
        personId: 8,
        memberName: 'Grok Test',
        roleLabel: 'Writer',
        responsibilities: ['Write the notes'],
      },
    ]);
    expect(members.map((member) => member.roleLabel)).toEqual([
      'Lead / QA runner',
      'Writer',
    ]);
  });

  it('does not collapse two people who share a display name', () => {
    const members = withoutPlaceholderLeadDuplicates([
      {
        personId: 7,
        memberName: 'Alex',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery', 'Unblock reviews'],
      },
      {
        personId: 8,
        memberName: 'Alex',
        roleLabel: 'Writer',
        responsibilities: ['Write the notes'],
      },
    ]);
    expect(members.map((member) => member.personId)).toEqual([7, 8]);
    expect(members[0]?.responsibilities).toEqual([]);
    expect(members[1]?.responsibilities).toEqual(['Write the notes']);
  });

  it('uses the display name when a row has no person id', () => {
    const members = withoutPlaceholderLeadDuplicates([
      {
        memberName: 'Alex',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery'],
      },
      {
        personId: 8,
        memberName: 'Alex',
        roleLabel: 'Writer',
        responsibilities: ['Write the notes'],
      },
    ]);
    expect(members.map((member) => member.roleLabel)).toEqual(['Writer']);
  });

  it('keeps milestone progress and member ids when a refine matches by name', () => {
    const milestones = mergeRefinedQuestMilestones(
      [
        {
          id: 4,
          name: 'Inspect lists',
          description: 'Capture the roster',
          dueDate: '2026-11-06',
          ownerName: 'Vlad Hramtsov',
          ownerPersonId: 7,
          status: 'in_progress',
        },
      ],
      [
        {
          name: 'Inspect lists',
          description: 'Capture the roster again',
          ownerName: 'Vlad Hramtsov',
        },
      ],
      () => 99,
    );
    expect(milestones).toEqual([
      {
        id: 4,
        name: 'Inspect lists',
        description: 'Capture the roster again',
        dueDate: '2026-11-06',
        ownerName: 'Vlad Hramtsov',
        ownerPersonId: 7,
        status: 'in_progress',
      },
    ]);

    const members = mergeRefinedQuestMembers(
      [
        {
          id: 3,
          personId: 7,
          memberName: 'Vlad Hramtsov',
          roleLabel: 'Lead / QA runner',
          responsibilities: ['Own the checklist'],
        },
        {
          id: 9,
          personId: 8,
          memberName: 'Grok Test',
          roleLabel: 'Writer',
          responsibilities: ['Write the notes'],
        },
      ],
      [
        {
          memberName: 'Vlad Hramtsov',
          responsibilities: ['Own the checklist', 'Flag mismatches'],
        },
      ],
      (name) => (name === 'New Person' ? 11 : null),
    );
    expect(members.map((member) => member.personId)).toEqual([7, 8]);
    expect(members[0]).toMatchObject({
      id: 3,
      roleLabel: 'Lead / QA runner',
      responsibilities: ['Own the checklist', 'Flag mismatches'],
    });
    expect(members[1]?.id).toBe(9);
  });

  it('keeps a saved role and still applies a model role to new members', () => {
    const members = mergeRefinedQuestMembers(
      [
        {
          id: 3,
          personId: 7,
          memberName: 'Vlad Hramtsov',
          roleLabel: 'Lead / QA runner',
          responsibilities: ['Own the checklist'],
        },
        {
          id: 4,
          personId: 8,
          memberName: 'Open Role',
          roleLabel: '   ',
          responsibilities: [],
        },
      ],
      [
        {
          memberName: 'Vlad Hramtsov',
          roleLabel: 'Scribe',
          responsibilities: ['Own the checklist'],
        },
        {
          memberName: 'Open Role',
          roleLabel: 'Reviewer',
        },
        {
          memberName: 'Ada Lovelace',
          roleLabel: 'Researcher',
          responsibilities: ['Read the notes'],
        },
        {
          memberName: 'No Role',
        },
      ],
      () => null,
    );
    expect(members.map((member) => member.roleLabel)).toEqual([
      'Lead / QA runner',
      'Reviewer',
      'Researcher',
      'Participant',
    ]);
  });

  it('keeps omitted deliverables and updates matching names', () => {
    const deliverables = mergeRefinedQuestDeliverables(
      [
        {
          id: 2,
          name: 'Spec note',
          url: 'https://example.com/spec',
          note: 'v1',
        },
        {
          id: 3,
          name: 'Checklist',
          url: null,
          note: 'Keep this row',
        },
      ],
      [
        {
          name: 'spec note',
          url: 'https://example.com/spec-v2',
          note: 'v2',
        },
        {
          name: 'Preview',
          url: 'https://example.com/preview',
        },
      ],
    );
    expect(deliverables).toEqual([
      {
        id: 2,
        name: 'spec note',
        url: 'https://example.com/spec-v2',
        note: 'v2',
      },
      {
        id: 3,
        name: 'Checklist',
        url: null,
        note: 'Keep this row',
      },
      {
        name: 'Preview',
        url: 'https://example.com/preview',
        note: null,
      },
    ]);
  });

  it('keeps every saved deliverable when the assistant sends none', () => {
    expect(
      mergeRefinedQuestDeliverables(
        [{ id: 4, name: 'Spec', url: null, note: 'keep' }],
        [],
      ),
    ).toEqual([{ id: 4, name: 'Spec', url: null, note: 'keep' }]);
  });

  it('omits both lead fields unless the actor is the lead and the name resolves', () => {
    expect(
      questRefineLeadFields({
        actorIsLead: false,
        requestedLeadName: 'Ada Lovelace',
        resolvedPersonId: 12,
      }),
    ).toBeNull();
    expect(
      questRefineLeadFields({
        actorIsLead: true,
        requestedLeadName: 'Ada Lovelace',
        resolvedPersonId: null,
      }),
    ).toBeNull();
    expect(
      questRefineLeadFields({
        actorIsLead: true,
        requestedLeadName: '   ',
        resolvedPersonId: 12,
      }),
    ).toBeNull();
    expect(
      questRefineLeadFields({
        actorIsLead: true,
        requestedLeadName: ' Ada Lovelace ',
        resolvedPersonId: 0,
      }),
    ).toBeNull();
    expect(
      questRefineLeadFields({
        actorIsLead: true,
        requestedLeadName: ' Ada Lovelace ',
        resolvedPersonId: 12,
      }),
    ).toEqual({ leadName: 'Ada Lovelace', leadPersonId: 12 });
  });

  it('records the acceptance post only when the proposed-row update changed a row', () => {
    expect(claimedProposedQuestActivation(0)).toBe(false);
    expect(claimedProposedQuestActivation(1)).toBe(true);
  });

  it('marks lead only by role or exact cleaned name', () => {
    const withLead = buildEmbeddedQuestProposalPayload({
      ...draft,
      leadName: 'Vlad K. (you)',
      members: [
        {
          memberName: 'Vlad K.',
          roleLabel: 'Member',
          responsibilities: ['Own the checklist'],
        },
        {
          memberName: 'Vlad',
          roleLabel: 'Member',
          responsibilities: ['Help'],
        },
        {
          memberName: 'Maria S.',
          roleLabel: 'lead',
          responsibilities: ['Survey UX'],
        },
      ],
    });
    expect(withLead.members.map((member) => member.isLead)).toEqual([
      true,
      false,
      true,
    ]);

    const emptyLead = buildEmbeddedQuestProposalPayload({
      ...draft,
      leadName: '   ',
      members: [
        {
          memberName: 'Maria S.',
          roleLabel: 'Member',
          responsibilities: ['Survey UX'],
        },
      ],
    });
    expect(emptyLead.members[0]?.isLead).toBe(false);
  });

  it('drops a lead row whose duties are only a subset of the placeholders', () => {
    const members = withoutPlaceholderLeadDuplicates([
      {
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery'],
      },
      {
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead / QA runner',
        responsibilities: ['Check the roster'],
      },
    ]);
    expect(members).toEqual([
      {
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead / QA runner',
        responsibilities: ['Check the roster'],
      },
    ]);
  });

  it('matches a proposal built from the saved quest', () => {
    const slug = 'onboarding-matcher';
    const quest = {
      slug,
      name: draft.name.trim(),
      goal: draft.goal.trim(),
      scopeIn: draft.scopeIn,
      scopeOut: draft.scopeOut,
      scopeInMarkdown: '',
      scopeOutMarkdown: '',
      successCriteria: draft.successCriteria.trim(),
      rewards: draft.rewards.filter(
        (reward) => reward.amount.trim() && reward.token.trim(),
      ),
      targetDate: draft.targetDate,
      leadName: draft.leadName.trim(),
      milestones: draft.milestones.map((milestone, index) => ({
        order: index + 1,
        name: milestone.name.trim(),
        description: milestone.description.trim(),
        dueDate: milestone.dueDate?.trim() || null,
        ownerName: milestone.ownerName?.trim() || null,
      })),
      members: draft.members.map((member, index) => ({
        order: index + 1,
        memberName: member.memberName.trim(),
        roleLabel: member.roleLabel ?? null,
        responsibilities: member.responsibilities
          .map((item) => item.trim())
          .filter(Boolean),
      })),
    };
    const description = buildQuestProposalDescription(
      questRecordToProposalDraft(quest),
      slug,
    );
    const parsed = parseQuestProposalFromDescription(description);
    expect(parsed && embeddedQuestProposalMatchesQuest(parsed, quest)).toBe(
      true,
    );
  });

  it('slugifies quest names', () => {
    expect(slugifyQuestName('  Space Context MVP!  ')).toBe(
      'space-context-mvp',
    );
    expect(slugifyQuestName('***')).toBe('quest');
    expect(slugifyQuestName('Hello---World')).toBe('hello-world');
    expect(
      slugifyQuestName(`${'-'.repeat(400)}Space Context${'-'.repeat(400)}`),
    ).toBe('space-context');
    expect(slugifyQuestName(`${'a'.repeat(80)}`)).toBe('a'.repeat(44));
  });

  it('strips a viewer you-marker without a backtracking regex', () => {
    expect(stripViewerYouMarker('Vlad K. (you)')).toBe('Vlad K.');
    expect(stripViewerYouMarker(`Vlad K.${' '.repeat(80)}(YOU)`)).toBe(
      'Vlad K.',
    );
    expect(stripViewerYouMarker('Maria S.')).toBe('Maria S.');
    expect(stripViewerYouMarker('İ (you)')).toBe('İ');
  });
});

describe('quest permissions', () => {
  const quest = {
    leadPersonId: 7,
    leadName: 'Vlad K.',
    status: 'active' as const,
    members: [
      {
        id: 1,
        questId: 1,
        personId: 9,
        memberName: 'Maria S.',
        memberAvatarUrl: null,
        roleLabel: 'Member',
        responsibilities: [],
        order: 0,
      },
    ],
  };

  it('lets the lead and quest members edit, and blocks everyone else', () => {
    expect(canMemberEditQuest({ id: 7 }, quest)).toBe(true);
    expect(canMemberEditQuest({ id: 9 }, quest)).toBe(true);
    expect(canMemberEditQuest({ id: 42, name: 'Someone Else' }, quest)).toBe(
      false,
    );
    expect(canMemberEditQuest(null, quest)).toBe(false);
    expect(
      canMemberEditQuest({ id: 7 }, { ...quest, status: 'archived' }),
    ).toBe(false);
  });

  it('only treats the lead as lead', () => {
    expect(isViewerQuestLead({ id: 7 }, quest)).toBe(true);
    expect(isViewerQuestLead({ id: 9 }, quest)).toBe(false);
  });

  it('requires a verified person id and never authorizes by display name', () => {
    const unresolved = {
      ...quest,
      leadPersonId: null,
      leadName: 'Vlad K.',
      members: [
        {
          ...quest.members[0]!,
          personId: null,
          memberName: 'Maria S.',
        },
      ],
    };
    expect(canMemberEditQuest({ id: 42, name: 'Vlad K.' }, unresolved)).toBe(
      false,
    );
    expect(canMemberEditQuest({ id: 42, name: 'Maria S.' }, unresolved)).toBe(
      false,
    );
    expect(isViewerQuestLead({ id: 42, name: 'Vlad K.' }, unresolved)).toBe(
      false,
    );
    expect(canMemberEditQuest({ name: 'Vlad K.' }, unresolved)).toBe(false);
    expect(isViewerQuestLead({ name: 'Vlad K.' }, unresolved)).toBe(false);
    expect(canMemberEditQuest({ id: 42, name: 'Vlad K.' }, quest)).toBe(false);
    expect(canMemberEditQuest({ id: 42, name: 'Maria S.' }, quest)).toBe(false);
    expect(isViewerQuestLead({ id: 42, name: 'Vlad K.' }, quest)).toBe(false);
  });
});

/** Visible text from the quest that the 4000 character cap rejected. */
const screenshotGoal =
  'Establish and document how Hypha could serve as Antipartido’s training, communication and governance layer, so its members can onboard citizens into Hypha-backed training instead of building that infrastructure from scratch. The deliverable is a written integration recommendation — covering which layers Antipartido could adopt first and how the two platforms would interact — not a launch commitment.';

function repeatText(text: string, times: number) {
  return Array.from({ length: times }, () => text).join(' ');
}

function screenshotQuestDraft(times: number): QuestDraftInput {
  return {
    name: 'Antipartido x Hypha',
    goal: repeatText(screenshotGoal, times),
    scopeIn: [
      'Map the three integration layers — training (5 electoral roles), communication (sectional to national rooms) and governance — and note where each Hypha capability fits.',
      'Hands-on sandbox testing of Antipartido’s existing flows.',
      'Recommend which layers Antipartido could adopt first, in what order, with dependencies and interaction points between the two platforms.',
      'Deliver a written integration recommendation document for the 150 members and the board to review.',
    ].map((item) => repeatText(item, times)),
    scopeOut: [
      'Building training, chat or voting infrastructure in this quest.',
      'Committing to the 20 November launch or to any partnership/legal agreement.',
      'Replacing or modifying the existing Antipartido app.',
    ].map((item) => repeatText(item, times)),
    successCriteria: repeatText(
      [
        'The written integration recommendation is delivered and reviewed by both Hypha and Antipartido.',
        'The document states which layer(s) Antipartido would adopt first, in what order, and the dependencies between them.',
        'Both parties can state the agreed next steps from the document, each with a named owner on the Hypha or Antipartido side.',
        'No open question remains about what happens after the recommendation — either side can point to the next action and who holds it.',
      ]
        .map((line) => `- ${line}`)
        .join('\n'),
      times,
    ),
    rewards: [],
    targetDate: '16 November 2026',
    leadName: 'Vlad Hramtsov',
    milestones: [],
    members: [
      {
        memberName: 'Vlad Hramtsov',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery', 'Unblock reviews'],
      },
      {
        memberName: 'Gerardo Roza',
        roleLabel: 'Integration expert',
        responsibilities: [
          repeatText(
            'Evaluate whether the suggested integration is possible.',
            times,
          ),
        ],
      },
      {
        memberName: 'Alex Prate',
        roleLabel: 'Communication/Reviewer',
        responsibilities: [
          repeatText('Keep contact between Hypha and Antipartido.', times),
          repeatText(
            'Approve and evaluate the integration and cooperation recommendation document.',
            times,
          ),
        ],
      },
    ],
  };
}

describe('quest proposal length', () => {
  it('accepts a quest about five times the screenshot that exceeded 4000 characters', () => {
    expect(QUEST_PROPOSAL_DESCRIPTION_LIMIT).toBeGreaterThanOrEqual(20_000);

    const description = buildQuestProposalDescription(
      screenshotQuestDraft(5),
      'q'.repeat(52),
    );
    expect(description.length).toBeGreaterThan(4000);
    expect(description.length).toBeLessThanOrEqual(
      QUEST_PROPOSAL_DESCRIPTION_LIMIT,
    );

    const parsedPayload = parseQuestProposalFromDescription(description);
    expect(parsedPayload?.goal).toBe(repeatText(screenshotGoal, 5));
    expect(parsedPayload?.members).toHaveLength(3);

    const parsed = parseCreateAgreementWeb2({
      title: 'Antipartido x Hypha',
      description,
      creatorId: 1,
      spaceId: 1,
      label: QUEST_DOCUMENT_LABEL,
    });
    expect(parsed.description).toBe(description);

    expect(() =>
      schemaCreateAgreementWeb2.parse({
        title: 'Antipartido x Hypha',
        description,
        creatorId: 1,
        spaceId: 1,
      }),
    ).toThrow(ZodError);

    expect(() =>
      parseCreateAgreementWeb2({
        title: 'Antipartido x Hypha',
        description: 'x'.repeat(QUEST_PROPOSAL_DESCRIPTION_LIMIT + 1),
        creatorId: 1,
        spaceId: 1,
        label: QUEST_DOCUMENT_LABEL,
      }),
    ).toThrow(ZodError);
  });
});

describe('submittedPublicationTermsMatch', () => {
  const terms = {
    name: 'Garden',
    goal: 'Plant beds',
    scopeIn: ['Soil'],
    scopeOut: ['Paving'],
    scopeInMarkdown: '- Soil',
    scopeOutMarkdown: '- Paving',
    successCriteria: 'Beds ready',
    rewards: [{ amount: '10', token: 'USDC' }],
    targetDate: '2026-01-01',
    leadPersonId: 7,
    leadName: 'Ada Lovelace',
    members: [
      {
        personId: 7,
        memberName: 'Ada Lovelace',
        roleLabel: 'Lead',
        responsibilities: ['Overall delivery'],
      },
    ],
  };

  it('matches when normalized publication terms are the same', () => {
    expect(
      submittedPublicationTermsMatch(terms, {
        ...terms,
        goal: '  Plant beds  ',
        rewards: [
          { amount: '10', token: 'USDC' },
          { amount: '', token: 'HYPHA' },
        ],
      }),
    ).toBe(true);
  });

  it('does not match when the goal differs', () => {
    expect(
      submittedPublicationTermsMatch(terms, {
        ...terms,
        goal: 'new-goal-sentinel',
      }),
    ).toBe(false);
  });

  it('matches normalized milestones, tasks, and deliverables', () => {
    expect(
      submittedPublicationTermsMatch(
        {
          ...terms,
          milestones: [
            {
              id: 11,
              order: 1,
              name: 'Draft the brief',
              description: 'Write it',
              dueDate: '2026-01-02',
              ownerName: 'Ada Lovelace',
            },
          ],
          tasks: [
            {
              milestoneId: 11,
              title: 'Outline',
              type: 'engineering',
              description: 'First pass',
              assignees: [{ personId: 7, name: 'Ada Lovelace' }],
            },
          ],
          deliverables: [
            {
              order: 1,
              name: 'Brief',
              url: 'https://example.test/brief',
              note: 'PDF',
            },
          ],
        },
        {
          ...terms,
          milestones: [
            {
              name: '  Draft the brief  ',
              description: ' Write it ',
              dueDate: '2026-01-02',
              ownerName: 'Ada Lovelace',
              tasks: [
                {
                  title: ' Outline ',
                  description: ' First pass ',
                  assigneePersonId: 7,
                  assigneeName: 'Ada Lovelace',
                },
              ],
            },
          ],
          deliverables: [
            {
              name: ' Brief ',
              url: ' https://example.test/brief ',
              note: ' PDF ',
            },
            { name: '', url: 'https://example.test/empty', note: '' },
          ],
        },
      ),
    ).toBe(true);
  });

  it('does not match when a milestone name differs', () => {
    expect(
      submittedPublicationTermsMatch(
        {
          ...terms,
          milestones: [
            {
              name: 'old-milestone-sentinel',
              description: '',
              dueDate: null,
              ownerName: null,
            },
          ],
        },
        {
          ...terms,
          milestones: [
            {
              name: 'new-milestone-sentinel',
              description: '',
              dueDate: null,
              ownerName: null,
            },
          ],
        },
      ),
    ).toBe(false);
  });
});
