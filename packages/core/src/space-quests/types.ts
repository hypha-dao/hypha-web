import type {
  QuestHealthState,
  QuestMilestoneStatus,
  QuestStatus,
  QuestTaskActivityKind,
  QuestTaskStatus,
  QuestTaskType,
  QuestUpdateKind,
} from './constants';
import type { OriginView } from '../origin';

export type QuestReward = {
  amount: string;
  token: string;
};

export type QuestMilestoneRecord = {
  id: number;
  questId: number;
  order: number;
  name: string;
  description: string;
  dueDate: string | null;
  ownerPersonId: number | null;
  ownerName: string | null;
  status: QuestMilestoneStatus;
};

export type QuestTaskAssigneeRecord = {
  personId: number;
  name: string;
  avatarUrl: string | null;
};

export type QuestTaskChecklistItemRecord = {
  id: number;
  text: string;
  done: boolean;
  order: number;
};

export type QuestTaskActivityRecord = {
  id: number;
  taskId: number;
  actorId: number | null;
  actorName: string;
  actorAvatarUrl: string | null;
  kind: QuestTaskActivityKind;
  from?: string | null;
  to?: string | null;
  assigneeId?: number | null;
  assigneeName?: string | null;
  createdAt: string;
};

export type QuestTaskRecord = {
  id: number;
  questId: number;
  milestoneId: number;
  slug: string;
  title: string;
  description: string;
  status: QuestTaskStatus;
  type: QuestTaskType;
  assigneeIds: number[];
  assignees: QuestTaskAssigneeRecord[];
  checklist: QuestTaskChecklistItemRecord[];
  activity: QuestTaskActivityRecord[];
  createdByPersonId: number | null;
  createdByName: string | null;
  createdByAvatarUrl: string | null;
  chatRoomId: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

export type QuestDraftTaskInput = {
  title: string;
  type?: QuestTaskType;
  description?: string;
  status?: QuestTaskStatus;
  assigneePersonId?: number | null;
  assigneeName?: string | null;
  assigneeAvatarUrl?: string | null;
};

export type QuestMemberRecord = {
  id: number;
  questId: number;
  personId: number | null;
  memberName: string;
  memberAvatarUrl: string | null;
  roleLabel: string | null;
  responsibilities: string[];
  order: number;
  isLead?: boolean;
};

export type QuestDeliverableRecord = {
  id: number;
  questId: number;
  name: string;
  url: string | null;
  note: string | null;
  order: number;
  updatedByPersonId: number | null;
  updatedByName: string | null;
  updatedAt: string;
};

export type QuestUpdateLink = {
  label: string;
  url: string;
  kind?: 'pr' | 'preview' | 'doc' | 'link';
};

export type QuestUpdateChangeItem = {
  label: string;
  format: 'text' | 'short';
  action: 'updated' | 'added' | 'removed' | 'reordered';
  before?: string | null;
  after?: string | null;
};

export type QuestUpdateChange = {
  entity: 'quest' | 'milestone' | 'member' | 'deliverable';
  field: string;
  action: 'updated' | 'added' | 'removed' | 'reordered';
  before?: string | null;
  after?: string | null;
  format?: 'text' | 'short';
  items?: QuestUpdateChangeItem[];
};

export type QuestUpdateRecord = {
  id: number;
  questId: number;
  authorPersonId: number | null;
  authorName: string;
  authorAvatarUrl: string | null;
  kind: QuestUpdateKind;
  /** The path that wrote this update. Set by the server, never editable. */
  origin: OriginView;
  milestoneOrder: number | null;
  milestoneLabel: string | null;
  text: string;
  links: QuestUpdateLink[];
  change: QuestUpdateChange | null;
  createdAt: string;
};

/**
 * Quest Health summary — single marker on Off track (0) -> Healthy (100) scale
 * + updated stamp. No Done/Now/Watch Kanban (Hard Rule #9).
 */
export type QuestHealthSummary = {
  state: QuestHealthState;
  marker: number;
  summary: string;
  updatesThisWeek: number;
  lastUpdateAt: string | null;
  generatedAt: string | null;
  daysToTarget: number | null;
};

/**
 * Full Quest record. Note: NO priority field anywhere (Hard Rule #4).
 */
export type QuestRecord = {
  id: number;
  /** Permanent quest id. The first quest made from a draft shares the draft's; a later one has its own. */
  uid: string;
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  slug: string;
  name: string;
  goal: string;
  scopeIn: string[];
  scopeOut: string[];
  scopeInMarkdown: string;
  scopeOutMarkdown: string;
  successCriteria: string;
  rewards: QuestReward[];
  status: QuestStatus;
  /** Signal-workflow board slug. Null uses the space default domain. */
  domain?: string | null;
  targetDate: string | null;
  leadPersonId: number | null;
  leadName: string;
  leadAvatarUrl: string | null;
  creatorPersonId: number | null;
  /** The path that created the quest. Set by the server, never editable. */
  origin: OriginView;
  proposalDocumentId: number | null;
  /** Draft this proposed quest was created from. Null when created without a draft. */
  sourceDraftId?: number | null;
  /** ISO `updatedAt` of that draft at create. Consume only this revision. */
  sourceDraftUpdatedAt?: string | null;
  proposalSlug: string | null;
  proposalWeb3Id: number | null;
  proposalStatus: 'accepted' | 'rejected' | 'onVoting' | null;
  /** Creator withdrew the on-chain proposal. Hidden like Agreements. */
  proposalWithdrawn?: boolean;
  acceptedAt: string | null;
  chatRoomId: string | null;
  health: QuestHealthSummary;
  stewardHealthSummaries: boolean;
  memberUpdateAlerts: boolean;
  /** Overview Deliverables card. Rows that already have deliverables stay visible. */
  deliverablesEnabled: boolean;
  milestones: QuestMilestoneRecord[];
  members: QuestMemberRecord[];
  deliverables: QuestDeliverableRecord[];
  updates: QuestUpdateRecord[];
  tasks: QuestTaskRecord[];
  latestUpdateLine: string | null;
  latestUpdateAt: string;
  createdAt: string;
  updatedAt: string;
};

export type SpaceQuestsOverview = {
  spaceSlug: string;
  spaceTitle: string;
  quests: QuestRecord[];
  counts: {
    active: number;
    proposed: number;
    paused: number;
    completed: number;
    rejected: number;
    archived: number;
    total: number;
  };
};

/** Draft payload used in New Quest + embedded in Quest proposal markdown marker. */
export type QuestDraftInput = {
  name: string;
  goal: string;
  scopeIn: string[];
  scopeOut: string[];
  scopeInMarkdown?: string;
  scopeOutMarkdown?: string;
  successCriteria: string;
  rewards: QuestReward[];
  targetDate: string | null;
  /** Signal-workflow board slug. Omitted drafts keep the space default. */
  domain?: string | null;
  leadPersonId?: number | null;
  leadName: string;
  milestones: Array<{
    name: string;
    description: string;
    dueDate: string | null;
    ownerPersonId?: number | null;
    ownerName: string | null;
    status?: QuestMilestoneStatus;
    tasks?: QuestDraftTaskInput[];
  }>;
  members: Array<{
    personId?: number | null;
    memberName: string;
    memberAvatarUrl?: string | null;
    roleLabel?: string | null;
    responsibilities: string[];
  }>;
  deliverables?: Array<{
    name: string;
    url?: string | null;
    note?: string | null;
  }>;
};
