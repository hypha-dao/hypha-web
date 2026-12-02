import {
  DEFAULT_SIGNAL_WORKFLOW,
  QUEST_LIST_FILTERS,
  parseQuestProposalFromDescription,
  questListBucket,
  resolveEffectiveBoard,
  type QuestListFilter,
  type QuestRecord,
  type SignalWorkflowConfig,
} from '@hypha-platform/core/client';

/** Lifecycle order for the board. Rejected is a derived bucket. */
export const QUEST_BOARD_COLUMNS = [
  'proposed',
  'active',
  'paused',
  'completed',
  'rejected',
] as const satisfies readonly QuestListFilter[];

export type QuestBoardColumn = (typeof QUEST_BOARD_COLUMNS)[number];

export type QuestDomainChoice = {
  slug: string;
  name: string;
  color: string;
};

export type QuestBoardColumns = Record<QuestBoardColumn, QuestRecord[]>;

export function questDomainDotClass(color: string | null | undefined): string {
  switch (color) {
    case 'accent':
      return 'bg-domain-blue';
    case 'warn':
    case 'warning':
      return 'bg-warning-9';
    case 'success':
      return 'bg-success-9';
    case 'error':
      return 'bg-error-9';
    case 'sky':
      return 'bg-domain-sky';
    case 'teal':
      return 'bg-domain-teal';
    case 'indigo':
      return 'bg-domain-indigo';
    case 'purple':
      return 'bg-domain-purple';
    case 'pink':
      return 'bg-domain-pink';
    case 'orange':
      return 'bg-domain-orange';
    default:
      return 'bg-neutral-9';
  }
}

export function questDomainChoices(
  workflow: SignalWorkflowConfig | null | undefined,
): QuestDomainChoice[] {
  const boards = workflow?.boards?.length
    ? workflow.boards
    : DEFAULT_SIGNAL_WORKFLOW.boards;
  return boards
    .filter((board) => !board.archived)
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((board) => ({
      slug: board.slug,
      name: board.name,
      color: board.color,
    }));
}

function emptyColumns(): QuestBoardColumns {
  return {
    proposed: [],
    active: [],
    paused: [],
    completed: [],
    rejected: [],
  };
}

/**
 * Move a proposed quest with the same chain lists the agreements board uses.
 * Accepted becomes Active. Rejected becomes Rejected. A withdrawal is hidden,
 * even if a closed-vote stamp already said rejected. While those lists are
 * still loading, the quests stay as stored.
 */
export function withChainRejectedProposals(
  quests: readonly QuestRecord[],
  rejectedIds: readonly (bigint | number)[] | null | undefined,
  withdrawnIds: readonly (bigint | number)[] | null | undefined,
  acceptedIds?: readonly (bigint | number)[] | null,
): QuestRecord[] {
  if (withdrawnIds == null && rejectedIds == null && acceptedIds == null) {
    return [...quests];
  }
  if (withdrawnIds == null) return [...quests];
  const rejected = new Set((rejectedIds ?? []).map((id) => Number(id)));
  const accepted = new Set((acceptedIds ?? []).map((id) => Number(id)));
  const withdrawn = new Set((withdrawnIds ?? []).map((id) => Number(id)));
  return quests.map((quest) => {
    if (quest.status !== 'proposed') return quest;
    const proposalId = quest.proposalWeb3Id;
    if (proposalId == null) return quest;
    const id = Number(proposalId);
    if (withdrawn.has(id)) {
      return { ...quest, proposalWithdrawn: true, proposalStatus: null };
    }
    if (quest.proposalStatus === 'rejected') return quest;
    if (accepted.has(id)) {
      return { ...quest, status: 'active', proposalStatus: 'accepted' };
    }
    if (rejectedIds != null && rejected.has(id)) {
      return { ...quest, proposalStatus: 'rejected' };
    }
    return quest;
  });
}

export type AgreementQuestProposal = {
  id: number;
  web3ProposalId?: number | null;
  description?: string | null;
  status?: 'accepted' | 'rejected' | 'onVoting';
};

/**
 * Prefer a finished vote over an in-progress one when the same quest slug (or
 * id) appears on more than one agreement. Ranking `onVoting` highest used to
 * keep rejected/accepted quests stuck in On voting.
 */
const AGREEMENT_STATUS_RANK = {
  onVoting: 1,
  accepted: 2,
  rejected: 2,
} as const;

type AgreementProposalStatus = keyof typeof AGREEMENT_STATUS_RANK;

function rememberAgreementStatus<K>(
  map: Map<K, AgreementProposalStatus>,
  key: K,
  status: AgreementProposalStatus,
) {
  const previous = map.get(key);
  if (
    !previous ||
    AGREEMENT_STATUS_RANK[status] >= AGREEMENT_STATUS_RANK[previous]
  ) {
    map.set(key, status);
  }
}

/**
 * Bucket quests with the same lists the agreements tab shows.
 * A linked proposal follows that document. A quest whose proposal was never
 * linked still follows the quest payload embedded in the agreement.
 */
export function stampQuestsFromAgreementDocuments(
  quests: readonly QuestRecord[],
  groups: {
    onVoting: readonly AgreementQuestProposal[];
    accepted: readonly AgreementQuestProposal[];
    rejected: readonly AgreementQuestProposal[];
  },
): QuestRecord[] {
  const byId = new Map<number, AgreementProposalStatus>();
  const byIdWeb3 = new Map<number, number>();
  const byWeb3 = new Map<number, AgreementProposalStatus>();
  const bySlug = new Map<
    string,
    { status: AgreementProposalStatus; web3Id: number | null }
  >();
  for (const status of ['onVoting', 'accepted', 'rejected'] as const) {
    for (const doc of groups[status]) {
      rememberAgreementStatus(byId, doc.id, status);
      if (doc.web3ProposalId != null) {
        rememberAgreementStatus(byWeb3, Number(doc.web3ProposalId), status);
        byIdWeb3.set(doc.id, Number(doc.web3ProposalId));
      }
      const slug = parseQuestProposalFromDescription(
        doc.description,
      )?.questSlug;
      if (!slug) continue;
      const previous = bySlug.get(slug);
      if (
        !previous ||
        AGREEMENT_STATUS_RANK[status] >= AGREEMENT_STATUS_RANK[previous.status]
      ) {
        bySlug.set(slug, {
          status,
          web3Id: doc.web3ProposalId ?? previous?.web3Id ?? null,
        });
      }
    }
  }

  return quests.map((quest) => {
    if (quest.status !== 'proposed') {
      return quest;
    }
    let status: AgreementProposalStatus | undefined;
    let matchedWeb3: number | null | undefined;
    if (quest.proposalDocumentId != null) {
      status = byId.get(quest.proposalDocumentId);
      matchedWeb3 = byIdWeb3.get(quest.proposalDocumentId);
      if (!status && quest.proposalWeb3Id != null) {
        status = byWeb3.get(Number(quest.proposalWeb3Id));
      }
    } else if (quest.proposalWeb3Id != null) {
      status = byWeb3.get(Number(quest.proposalWeb3Id));
    } else {
      const slugMatch = bySlug.get(quest.slug);
      status = slugMatch?.status;
      matchedWeb3 = slugMatch?.web3Id;
    }
    const proposalWeb3Id = quest.proposalWeb3Id ?? matchedWeb3 ?? null;
    if (quest.proposalStatus === 'rejected') {
      if (proposalWeb3Id === quest.proposalWeb3Id) return quest;
      // A predicted reject has no source id. Copy one only from a rejected
      // agreement so an open proposal for the same slug cannot inherit it.
      if (status !== 'rejected') return quest;
      return { ...quest, proposalWeb3Id };
    }
    if (status === 'rejected') {
      return { ...quest, proposalStatus: 'rejected', proposalWeb3Id };
    }
    if (status === 'accepted') {
      return {
        ...quest,
        status: 'active',
        proposalStatus: 'accepted',
        proposalWeb3Id,
      };
    }
    if (status === 'onVoting') {
      return { ...quest, proposalStatus: 'onVoting', proposalWeb3Id };
    }
    return quest;
  });
}

function columnOf(quest: QuestRecord): QuestBoardColumn | null {
  const bucket = questListBucket(quest);
  return (QUEST_LIST_FILTERS as readonly string[]).includes(bucket) &&
    bucket !== 'archived'
    ? (bucket as QuestBoardColumn)
    : null;
}

export function groupQuestsByColumn(quests: QuestRecord[]): QuestBoardColumns {
  const columns = emptyColumns();
  for (const quest of quests) {
    const column = columnOf(quest);
    if (column) columns[column].push(quest);
  }
  return columns;
}

export function groupQuestsByLane(
  quests: QuestRecord[],
  workflow: SignalWorkflowConfig | null | undefined,
): Array<{ domain: QuestDomainChoice; columns: QuestBoardColumns }> {
  const config: SignalWorkflowConfig =
    workflow && workflow.boards.some((board) => !board.archived)
      ? workflow
      : DEFAULT_SIGNAL_WORKFLOW;
  const lanes = new Map<
    string,
    { domain: QuestDomainChoice; columns: QuestBoardColumns }
  >();
  for (const domain of questDomainChoices(config)) {
    lanes.set(domain.slug, { domain, columns: emptyColumns() });
  }
  for (const quest of quests) {
    const column = columnOf(quest);
    if (!column) continue;
    const slug = resolveEffectiveBoard(quest.domain, config);
    const lane = lanes.get(slug);
    if (lane) lane.columns[column].push(quest);
  }
  return [...lanes.values()];
}
