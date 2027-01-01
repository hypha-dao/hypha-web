import type { CoherenceUpvoteSummary } from '../coherence/types';
import { isJoinableScheduledItem } from '../schedule/meeting-url';
import type { ScheduledItemType } from '../schedule/scheduled-item-types';
import { parseQuestCalendarDate } from '../space-quests/calendar-date';
import { isLocalCalendarDay } from '../space/overview-ops';
import type { HomeLayoutInput } from './home-layout';
import type { MemberSpaceLogo } from './member-intelligence';

/** One of the viewer's member spaces, as the Home "Your spaces" rail shows it. */
export type MemberHomeSpace = {
  id: number;
  slug: string;
  title: string;
  logo: MemberSpaceLogo;
  web3SpaceId: number | null;
  /** Latest change anyone made in the space: proposals, signals, quests, calls. */
  lastActivityAt: string | null;
  /** Latest thing the viewer did in the space: wrote, raised, voted, posted. */
  viewerInteractedAt: string | null;
};

type SpaceRef = {
  spaceSlug: string;
  spaceTitle: string;
  spaceLogo: MemberSpaceLogo;
};

/** An open on-chain proposal in a member space that the viewer has not voted on. */
export type MemberHomeProposal = SpaceRef & {
  id: number;
  slug: string;
  title: string;
  label: string | null;
  web3ProposalId: number;
  /** When the vote closes. Null when the chain could not be read. */
  endsAt: string | null;
};

/** One occurrence of a call or meeting in a member space. */
export type MemberHomeCall = SpaceRef & {
  /** Occurrence id: the item id, or `itemId:startMs` for a recurring series. */
  id: string;
  itemId: number;
  title: string;
  description: string | null;
  type: ScheduledItemType;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  /** IANA zone the item was scheduled in, when one was stored. */
  timezone: string | null;
  location: string | null;
  meetingUrl: string | null;
  matrixAutoLink: boolean;
};

/** The person who raised a signal, as the card names them. */
export type MemberHomeSignalCreator = {
  id: number;
  /** Name and surname; empty when the profile has neither. */
  name: string;
  avatarUrl: string | null;
};

export type MemberHomeSignal = SpaceRef & {
  id: number;
  slug: string;
  roomId: string | null;
  title: string;
  description: string;
  type: string;
  messages: number;
  archived: boolean;
  createdAt: string;
  /** Last change to the signal. Absent on a feed written before this field. */
  updatedAt?: string | null;
  /**
   * When someone last commented on the signal (`coherences.last_comment_at`).
   * Null until a comment is recorded; absent on a feed written before it.
   */
  lastCommentAt?: string | null;
  /**
   * Who raised the signal (`coherences.creator_id`). Null when no person did
   * (a signal an agent or a job wrote); absent on a feed written before it.
   */
  creator?: MemberHomeSignalCreator | null;
  /**
   * True when the viewer is one of the assignees of a signal somebody else
   * raised. Never for a signal the viewer raised themselves. See
   * `memberHomeSignalViewerRelation`.
   */
  assignedToViewer?: boolean;
  /** The signal's deadline (`coherences.due_at`), when it has one. */
  dueAt: string | null;
  web3SpaceId: number | null;
  upvotes: CoherenceUpvoteSummary;
};

export type MemberHomeQuestGroup = 'active' | 'proposed' | 'completed';

/**
 * A quest the viewer is part of: they lead it (`space_quests.lead_person_id`,
 * or a `space_quest_members` row labelled lead when no lead person is set) or
 * are one of its members.
 */
export type MemberHomeQuest = SpaceRef & {
  id: number;
  slug: string;
  name: string;
  /** Stored quest status (`active`, `paused`, `proposed`, `completed`). */
  status: string;
  role: 'lead' | 'member';
  targetDate: string | null;
  milestones: Array<{ status: string; dueDate: string | null }>;
  createdAt: string;
  updatedAt: string;
};

/**
 * An open milestone the viewer is responsible for
 * (`space_quest_milestones.owner_person_id`), in an active or paused quest.
 */
export type MemberHomeMilestone = SpaceRef & {
  id: number;
  name: string;
  /** `not_started` or `in_progress`; done milestones are not listed. */
  status: string;
  dueDate: string | null;
  questSlug: string;
  questName: string;
  /** Tasks under the milestone, and how many of them are done. */
  tasks: { total: number; done: number };
};

/**
 * An open task assigned to the viewer (`space_quest_task_assignees`), in an
 * active or paused quest.
 */
export type MemberHomeTask = SpaceRef & {
  id: number;
  slug: string;
  title: string;
  /** `todo`, `in_progress` or `in_review`; done tasks are not listed. */
  status: string;
  /** The task's milestone. Absent on a feed written before this field. */
  milestoneId?: number | null;
  milestoneName: string;
  milestoneDueDate: string | null;
  questSlug: string;
  questName: string;
  updatedAt: string;
};

export type MemberHomeFeedSection =
  | 'spaces'
  | 'proposals'
  | 'calls'
  | 'quests'
  | 'milestones'
  | 'tasks'
  | 'connections'
  | 'platform';

/**
 * A call or a signal from a space that is public on chain, for "Across the
 * platform". Never from a space the viewer belongs to: those are in Calls and
 * Latest signals already.
 */
export type MemberHomePlatformItem = SpaceRef &
  (
    | {
        kind: 'call';
        /** `call:` and the occurrence id, unique in the list. */
        id: string;
        title: string;
        description: string | null;
        type: ScheduledItemType;
        startsAt: string;
        endsAt: string;
        allDay: boolean;
      }
    | {
        kind: 'signal';
        /** `signal:` and the signal id, unique in the list. */
        id: string;
        slug: string;
        title: string;
        description: string;
        type: string;
        messages: number;
        createdAt: string;
      }
  );

/** A person who shares a space with the viewer — Home sensing row source. */
export type MemberHomeConnection = {
  id: number;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  sharedSpaceCount: number;
  /** Wallet a direct chat / transfer can use. */
  address?: string | null;
  /** How they show up. Absent until they have chosen. */
  primaryOrientation?: 'member' | 'builder' | 'investor' | null;
};

export type MemberHomeFeed = {
  person: {
    id: number;
    slug: string;
    name: string | null;
    nickname: string | null;
  };
  spaces: MemberHomeSpace[];
  proposals: MemberHomeProposal[];
  calls: MemberHomeCall[];
  /** Quests the viewer is part of, any status but archived. */
  quests: MemberHomeQuest[];
  milestones: MemberHomeMilestone[];
  tasks: MemberHomeTask[];
  /**
   * People who share a member space with the viewer, for "Sensing who is
   * around". Same ranking and fields as member intelligence connections.
   */
  connections: MemberHomeConnection[];
  /** First member space slug; used when opening a direct chat from sensing. */
  chatSpaceSlug: string | null;
  /**
   * Public calls and signals outside the viewer's spaces. Absent on a feed
   * written before this field.
   */
  acrossPlatform?: MemberHomePlatformItem[];
  /**
   * The viewer's saved Home layout as stored, or null when they never saved
   * one. Read it through `normalizeHomeLayout`.
   */
  homeLayout?: HomeLayoutInput | null;
  /** Sections whose read failed. Each one shows its own retry; the rest still render. */
  failed: MemberHomeFeedSection[];
};

/**
 * The spaces Home suggests under Featured spaces, in this order: Hypha
 * Platform, Hypha Energy and Hypha Flywheel. Always these, and no others.
 * They are suggested to a person who is in no space yet.
 */
export const MEMBER_HOME_SUGGESTED_SPACE_SLUGS = [
  'hypha-platform',
  'hypha-energy',
  'hypha-flywheel',
] as const;

/**
 * The spaces Home suggests to this person, in the suggested order: all of
 * them to a person who is in no space. Empty once they joined a space, any
 * space and not only a suggested one: Home then has no Featured spaces.
 */
export function memberHomeSuggestedSpaceSlugs(
  joinedSlugs: Iterable<string>,
): string[] {
  for (const joined of joinedSlugs) {
    if (joined) return [];
  }
  return [...MEMBER_HOME_SUGGESTED_SPACE_SLUGS];
}

/** A suggested space the member could join. Discoverable, with members on chain. */
export type MemberHomeRecommendedSpace = {
  id: number;
  slug: string;
  title: string;
  description: string;
  logo: MemberSpaceLogo;
  leadImage: string | null;
  memberCount: number;
};

export type MemberHomeRecommendations = {
  spaces: MemberHomeRecommendedSpace[];
};

function stamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function newestFirst(left: number | null, right: number | null): number {
  if (left === right) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return right - left;
}

/**
 * Most recently interacted first. Spaces the viewer opened on this device lead,
 * in visit order. Then the viewer's own latest action in each space, then the
 * latest activity of anyone in it.
 */
export function sortMemberHomeSpaces<
  T extends Pick<
    MemberHomeSpace,
    'slug' | 'title' | 'viewerInteractedAt' | 'lastActivityAt'
  >,
>(spaces: readonly T[], recentSlugs: readonly string[] = []): T[] {
  const visitRank = new Map<string, number>();
  recentSlugs.forEach((slug, index) => {
    if (!visitRank.has(slug)) visitRank.set(slug, index);
  });
  return [...spaces].sort((left, right) => {
    const leftRank = visitRank.get(left.slug) ?? Number.POSITIVE_INFINITY;
    const rightRank = visitRank.get(right.slug) ?? Number.POSITIVE_INFINITY;
    if (leftRank !== rightRank) return leftRank < rightRank ? -1 : 1;
    const viewer = newestFirst(
      stamp(left.viewerInteractedAt),
      stamp(right.viewerInteractedAt),
    );
    if (viewer !== 0) return viewer;
    const activity = newestFirst(
      stamp(left.lastActivityAt),
      stamp(right.lastActivityAt),
    );
    if (activity !== 0) return activity;
    return left.title.localeCompare(right.title);
  });
}

/** Least time left first. A proposal whose close time could not be read goes last. */
export function sortMemberHomeProposals<
  T extends Pick<MemberHomeProposal, 'id' | 'endsAt'>,
>(proposals: readonly T[]): T[] {
  return [...proposals].sort(
    (left, right) =>
      closestDateFirst(stamp(left.endsAt), stamp(right.endsAt)) ||
      left.id - right.id,
  );
}

/**
 * Spaces whose proposals the viewer can vote on. Membership is not enough:
 * `DAOProposalsImplementation.vote` reverts with "No voting power" unless the
 * space's voting power source gives the voter more than zero (a member who
 * holds no voting token, or who delegated their power away, has none). A
 * space whose voting power could not be read is left out too.
 */
export function memberHomeVotableSpaceIds(
  spaces: ReadonlyArray<{ id: number; web3SpaceId?: number | null }>,
  votingPower: ReadonlyMap<number, bigint | null>,
): number[] {
  return spaces.flatMap((space) => {
    const power =
      space.web3SpaceId != null ? votingPower.get(space.web3SpaceId) : null;
    return typeof power === 'bigint' && power > 0n ? [space.id] : [];
  });
}

/** What the chain says about one proposal. A missing entry is a failed read. */
export type MemberHomeProposalChainState = {
  endTime: Date | null;
  executed: boolean;
  expired: boolean;
};

/**
 * Proposals still open for a vote that this wallet has not voted on: not
 * voted, not withdrawn, not executed or expired, and not past the end time.
 * A failed chain read keeps the proposal, with no close time. Least time left first.
 */
export function selectOpenUnvotedProposals<
  T extends { id: number; web3ProposalId: number },
>(
  rows: readonly T[],
  chain: {
    voted: ReadonlySet<number>;
    withdrawn: ReadonlySet<number>;
    cores: ReadonlyMap<number, MemberHomeProposalChainState>;
  },
  now: Date,
): Array<T & { endsAt: string | null }> {
  const open = rows.flatMap((row) => {
    const id = row.web3ProposalId;
    if (chain.voted.has(id) || chain.withdrawn.has(id)) return [];
    const core = chain.cores.get(id);
    if (core?.executed || core?.expired) return [];
    if (core?.endTime && core.endTime.getTime() <= now.getTime()) return [];
    return [{ ...row, endsAt: core?.endTime?.toISOString() ?? null }];
  });
  return sortMemberHomeProposals(open);
}

export type ProposalTimeLeft = { days: number; hours: number; minutes: number };

/** Whole days, hours and minutes until the vote closes. Null once it has closed. */
export function proposalTimeLeft(
  endsAt: string | null | undefined,
  now: Date,
): ProposalTimeLeft | null {
  const end = stamp(endsAt);
  if (end == null) return null;
  const remaining = end - now.getTime();
  if (remaining <= 0) return null;
  const totalMinutes = Math.floor(remaining / 60_000);
  return {
    days: Math.floor(totalMinutes / (24 * 60)),
    hours: Math.floor((totalMinutes % (24 * 60)) / 60),
    minutes: totalMinutes % 60,
  };
}

export type MemberHomeCallPhase = 'live' | 'upcoming' | 'ended';

export function memberHomeCallPhase(
  call: Pick<MemberHomeCall, 'startsAt' | 'endsAt'>,
  now: Date,
): MemberHomeCallPhase {
  const start = stamp(call.startsAt) ?? 0;
  const end = stamp(call.endsAt) ?? 0;
  const at = now.getTime();
  if (at >= end) return 'ended';
  if (at >= start) return 'live';
  return 'upcoming';
}

/**
 * `join` only while the call is live and has a room or link to join.
 * Upcoming calls only offer the calendar file. An ended call offers nothing.
 */
export function memberHomeCallAction(
  call: Pick<
    MemberHomeCall,
    'startsAt' | 'endsAt' | 'type' | 'matrixAutoLink' | 'meetingUrl'
  >,
  now: Date,
): 'join' | 'add-to-calendar' | null {
  const phase = memberHomeCallPhase(call, now);
  if (phase === 'live') return isJoinableScheduledItem(call) ? 'join' : null;
  if (phase === 'upcoming') return 'add-to-calendar';
  return null;
}

/** Calls that have not ended: live first, then by start time. */
export function orderMemberHomeCalls<
  T extends Pick<MemberHomeCall, 'id' | 'startsAt' | 'endsAt'>,
>(calls: readonly T[], now: Date): T[] {
  return calls
    .filter((call) => memberHomeCallPhase(call, now) !== 'ended')
    .sort((left, right) => {
      const leftLive = memberHomeCallPhase(left, now) === 'live' ? 0 : 1;
      const rightLive = memberHomeCallPhase(right, now) === 'live' ? 0 : 1;
      if (leftLive !== rightLive) return leftLive - rightLive;
      const byStart =
        (stamp(left.startsAt) ?? 0) - (stamp(right.startsAt) ?? 0);
      if (byStart !== 0) return byStart;
      return left.id.localeCompare(right.id);
    });
}

/** Today (live calls included) and the rest of the coming week, each in Home order. */
export function splitMemberHomeCalls<
  T extends Pick<MemberHomeCall, 'id' | 'startsAt' | 'endsAt'>,
>(
  calls: readonly T[],
  now: Date,
  timeZone?: string,
): { today: T[]; thisWeek: T[] } {
  const ordered = orderMemberHomeCalls(calls, now);
  const today: T[] = [];
  const thisWeek: T[] = [];
  for (const call of ordered) {
    const live = memberHomeCallPhase(call, now) === 'live';
    const start = new Date(stamp(call.startsAt) ?? 0);
    if (live || isLocalCalendarDay(start, now, timeZone)) today.push(call);
    else thisWeek.push(call);
  }
  return { today, thisWeek };
}

/**
 * Calls this week on Home: the calls window (today and the six days after
 * it, in the viewer's time zone) without calls that have ended, live first,
 * then by start time. `today` holds the ids of the ones on the current day.
 */
export function memberHomeCallsThisWeek<
  T extends Pick<MemberHomeCall, 'id' | 'startsAt' | 'endsAt'>,
>(
  calls: readonly T[],
  now: Date,
  timeZone?: string,
): { calls: T[]; today: Set<string> } {
  const { today, thisWeek } = splitMemberHomeCalls(calls, now, timeZone);
  return {
    calls: [...today, ...thisWeek],
    today: new Set(today.map((call) => call.id)),
  };
}

/** From the start of the viewer's day to the start of the same weekday next week. */
export function memberHomeCallsWindow(now: Date): { from: Date; to: Date } {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(from.getDate() + 7);
  return { from, to };
}

/** The same window while the local day holds, a new one once it rolls over. */
export function rollMemberHomeCallsWindow(
  current: { from: Date; to: Date },
  now: Date,
): { from: Date; to: Date } {
  const next = memberHomeCallsWindow(now);
  return next.from.getTime() === current.from.getTime() ? current : next;
}

export type MemberHomeQuestDate =
  | { kind: 'due'; date: string }
  | { kind: 'target'; date: string }
  | { kind: 'proposed'; at: string }
  | { kind: 'completed'; at: string };

export function memberHomeQuestGroup(
  status: string,
): MemberHomeQuestGroup | null {
  if (status === 'active' || status === 'paused') return 'active';
  if (status === 'proposed') return 'proposed';
  if (status === 'completed') return 'completed';
  return null;
}

/**
 * The one calendar date a quest row shows. Active quests show the next open
 * milestone's due date, else the quest target. Proposed quests show when they
 * were proposed, completed quests when they were completed.
 */
export function memberHomeQuestDate(
  quest: Pick<
    MemberHomeQuest,
    'status' | 'targetDate' | 'milestones' | 'createdAt' | 'updatedAt'
  >,
): MemberHomeQuestDate | null {
  const group = memberHomeQuestGroup(quest.status);
  if (group === 'proposed') return { kind: 'proposed', at: quest.createdAt };
  if (group === 'completed') return { kind: 'completed', at: quest.updatedAt };
  const next = quest.milestones.find(
    (milestone) =>
      milestone.status !== 'done' && parseQuestCalendarDate(milestone.dueDate),
  );
  if (next?.dueDate) return { kind: 'due', date: next.dueDate };
  if (parseQuestCalendarDate(quest.targetDate) && quest.targetDate) {
    return { kind: 'target', date: quest.targetDate };
  }
  return null;
}

/** Milestone X of Y and the bar fill. Proposed quests have not started. */
export function memberHomeQuestProgress(
  quest: Pick<MemberHomeQuest, 'status' | 'milestones'>,
): { current: number; total: number; percent: number; notStarted: boolean } {
  const total = quest.milestones.length;
  if (quest.status === 'proposed') {
    return { current: 0, total, percent: 0, notStarted: true };
  }
  if (total === 0)
    return { current: 0, total: 0, percent: 0, notStarted: false };
  const done = quest.milestones.filter((m) => m.status === 'done').length;
  if (quest.status === 'completed' || done === total) {
    return { current: total, total, percent: 100, notStarted: false };
  }
  const inProgress = quest.milestones.findIndex(
    (m) => m.status === 'in_progress',
  );
  const current = inProgress >= 0 ? inProgress + 1 : Math.min(total, done + 1);
  return {
    current,
    total,
    percent: Math.round((current / total) * 100),
    notStarted: false,
  };
}

function calendarDayStamp(value: string | null | undefined): number | null {
  const parsed = parseQuestCalendarDate(value);
  return parsed ? Date.UTC(parsed.year, parsed.month - 1, parsed.day) : null;
}

/**
 * The default order of every dated Home list: the closest (or most overdue)
 * date first, items with no date after all dated ones. Zero keeps the order
 * the items came in.
 */
export function closestDateFirst(
  left: number | null,
  right: number | null,
): number {
  if (left === right) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return left - right;
}

/**
 * The date a quest is due by: its next open milestone's due date, else its
 * target date. Active rows show the same date.
 */
function questDueStamp(
  quest: Pick<MemberHomeQuest, 'targetDate' | 'milestones'>,
): number | null {
  const next = quest.milestones.find(
    (milestone) =>
      milestone.status !== 'done' && parseQuestCalendarDate(milestone.dueDate),
  );
  return calendarDayStamp(next?.dueDate ?? quest.targetDate);
}

/** Each status bucket closest due or target date first, undated last, then by name. */
export function groupMemberHomeQuests<T extends MemberHomeQuest>(
  quests: readonly T[],
): Record<MemberHomeQuestGroup, T[]> {
  const groups: Record<MemberHomeQuestGroup, T[]> = {
    active: [],
    proposed: [],
    completed: [],
  };
  for (const quest of quests) {
    const group = memberHomeQuestGroup(quest.status);
    if (group) groups[group].push(quest);
  }
  const byDue = (left: T, right: T) =>
    closestDateFirst(questDueStamp(left), questDueStamp(right)) ||
    left.name.localeCompare(right.name);
  groups.active.sort(byDue);
  groups.proposed.sort(byDue);
  groups.completed.sort(byDue);
  return groups;
}

/** Closest milestone due date first, undated last; ties keep the server order. */
export function sortMemberHomeMilestones<
  T extends Pick<MemberHomeMilestone, 'dueDate'>,
>(milestones: readonly T[]): T[] {
  return [...milestones].sort((left, right) =>
    closestDateFirst(
      calendarDayStamp(left.dueDate),
      calendarDayStamp(right.dueDate),
    ),
  );
}

/**
 * Closest due date (the task's milestone due date) first, undated last; ties
 * keep the server order, most recently changed first.
 */
export function sortMemberHomeTasks<
  T extends Pick<MemberHomeTask, 'milestoneDueDate'>,
>(tasks: readonly T[]): T[] {
  return [...tasks].sort((left, right) =>
    closestDateFirst(
      calendarDayStamp(left.milestoneDueDate),
      calendarDayStamp(right.milestoneDueDate),
    ),
  );
}

export const MEMBER_HOME_ADVENTURE_KINDS = [
  'quests',
  'milestones',
  'tasks',
] as const;

export type MemberHomeAdventureKind =
  (typeof MEMBER_HOME_ADVENTURE_KINDS)[number];

/**
 * How many quests, milestones and tasks the Home feed carries, of each. Home
 * shows the first few. My adventures in full reads the whole list on its own
 * when one has reached this length.
 */
export const MEMBER_HOME_ADVENTURE_FEED_LIMIT = 200;

/**
 * The lists of the feed that can be cut short: each is as long as the feed
 * carries, so there can be more than it holds.
 */
export function memberHomeAdventuresCutShort(
  feed: Pick<MemberHomeFeed, MemberHomeAdventureKind>,
): MemberHomeAdventureKind[] {
  return MEMBER_HOME_ADVENTURE_KINDS.filter(
    (kind) => feed[kind].length >= MEMBER_HOME_ADVENTURE_FEED_LIMIT,
  );
}

/**
 * Every quest the viewer is part of, every open milestone they are
 * responsible for and every open task assigned to them: the lists of the
 * feed, whole. `failed` names a list that could not be read whole.
 */
export type MemberHomeAdventureDirectory = {
  quests: MemberHomeQuest[];
  milestones: MemberHomeMilestone[];
  tasks: MemberHomeTask[];
  failed: MemberHomeAdventureKind[];
};

export type MemberHomeAdventures = {
  quests: MemberHomeQuest[];
  milestones: MemberHomeMilestone[];
  tasks: MemberHomeTask[];
  total: number;
};

/** Quests the viewer leads first, then the rest, each keeping its order. */
export function leadsFirst<T extends Pick<MemberHomeQuest, 'role'>>(
  quests: readonly T[],
): T[] {
  return [
    ...quests.filter((quest) => quest.role === 'lead'),
    ...quests.filter((quest) => quest.role !== 'lead'),
  ];
}

/**
 * My adventures on Home, in its order: active quests the viewer is part of
 * (not paused), leads first; open milestones they are responsible for; and
 * open tasks assigned to them.
 */
export function memberHomeAdventures(
  feed: Pick<MemberHomeFeed, 'quests' | 'milestones' | 'tasks'>,
): MemberHomeAdventures {
  const quests = leadsFirst(
    groupMemberHomeQuests(feed.quests).active.filter(
      (quest) => quest.status === 'active',
    ),
  );
  return {
    quests,
    milestones: sortMemberHomeMilestones(feed.milestones),
    tasks: sortMemberHomeTasks(feed.tasks),
    total: quests.length + feed.milestones.length + feed.tasks.length,
  };
}

export type MemberHomeAdventureItem =
  | { kind: 'task'; key: string; task: MemberHomeTask }
  | { kind: 'milestone'; key: string; milestone: MemberHomeMilestone }
  | { kind: 'quest'; key: string; quest: MemberHomeQuest };

const ADVENTURE_KIND_RANK: Record<MemberHomeAdventureItem['kind'], number> = {
  task: 0,
  milestone: 1,
  quest: 2,
};

function adventureItemDate(item: MemberHomeAdventureItem): number | null {
  if (item.kind === 'task') return calendarDayStamp(item.task.milestoneDueDate);
  if (item.kind === 'milestone') {
    return calendarDayStamp(item.milestone.dueDate);
  }
  const date = memberHomeQuestDate(item.quest);
  return date && (date.kind === 'due' || date.kind === 'target')
    ? calendarDayStamp(date.date)
    : null;
}

/** A quest and what belongs to it share the space and the quest's slug. */
function adventureQuestKey(item: MemberHomeAdventureItem): string {
  if (item.kind === 'quest') {
    return `${item.quest.spaceSlug}\u0000${item.quest.slug}`;
  }
  const child = item.kind === 'task' ? item.task : item.milestone;
  return `${child.spaceSlug}\u0000${child.questSlug}`;
}

/**
 * Items that share one date, parents first: a quest above its milestones and
 * tasks, a milestone above its tasks. Each parent moves, with what belongs to
 * it, to where the first of them stood; everything else keeps its place.
 */
function parentsBeforeChildren(
  group: readonly MemberHomeAdventureItem[],
): MemberHomeAdventureItem[] {
  if (group.length < 2) return [...group];
  const questAt = new Map<string, number>();
  const milestoneAt = new Map<number, number>();
  group.forEach((item, index) => {
    if (item.kind === 'quest') questAt.set(adventureQuestKey(item), index);
    if (item.kind === 'milestone') milestoneAt.set(item.milestone.id, index);
  });
  const parentOf = (item: MemberHomeAdventureItem): number | null => {
    if (item.kind === 'quest') return null;
    if (item.kind === 'task' && item.task.milestoneId != null) {
      const milestone = milestoneAt.get(item.task.milestoneId);
      if (milestone != null) return milestone;
    }
    return questAt.get(adventureQuestKey(item)) ?? null;
  };
  const children = new Map<number, number[]>();
  const roots: number[] = [];
  group.forEach((item, index) => {
    const parent = parentOf(item);
    if (parent == null) roots.push(index);
    else children.set(parent, [...(children.get(parent) ?? []), index]);
  });
  // Where a block stands: the earliest place any of its items had.
  const first = new Map<number, number>();
  const firstOf = (index: number): number => {
    const known = first.get(index);
    if (known != null) return known;
    const place = Math.min(
      index,
      ...(children.get(index) ?? []).map((child) => firstOf(child)),
    );
    first.set(index, place);
    return place;
  };
  const byFirst = (left: number, right: number) =>
    firstOf(left) - firstOf(right);
  const out: MemberHomeAdventureItem[] = [];
  const emit = (index: number) => {
    out.push(group[index] as MemberHomeAdventureItem);
    for (const child of [...(children.get(index) ?? [])].sort(byFirst)) {
      emit(child);
    }
  };
  for (const root of [...roots].sort(byFirst)) emit(root);
  return out;
}

/**
 * My adventures as one list: whatever is due soonest first, then what has no
 * date. Among items of one date a parent comes before what belongs to it: a
 * quest above its milestones and tasks, a milestone above its tasks. Items
 * that do not belong together keep the earlier rule: a task before a
 * milestone, a milestone before a quest, and within a kind the Home order of
 * that kind.
 */
export function memberHomeAdventureItems(
  adventures: Pick<MemberHomeAdventures, 'quests' | 'milestones' | 'tasks'>,
): MemberHomeAdventureItem[] {
  const items: MemberHomeAdventureItem[] = [
    ...adventures.tasks.map(
      (task): MemberHomeAdventureItem => ({
        kind: 'task',
        key: `task:${task.id}`,
        task,
      }),
    ),
    ...adventures.milestones.map(
      (milestone): MemberHomeAdventureItem => ({
        kind: 'milestone',
        key: `milestone:${milestone.id}`,
        milestone,
      }),
    ),
    ...adventures.quests.map(
      (quest): MemberHomeAdventureItem => ({
        kind: 'quest',
        key: `quest:${quest.id}`,
        quest,
      }),
    ),
  ];
  const sorted = items
    .map((item, index) => ({ item, index, date: adventureItemDate(item) }))
    .sort(
      (left, right) =>
        closestDateFirst(left.date, right.date) ||
        ADVENTURE_KIND_RANK[left.item.kind] -
          ADVENTURE_KIND_RANK[right.item.kind] ||
        left.index - right.index,
    );
  const out: MemberHomeAdventureItem[] = [];
  for (let start = 0; start < sorted.length; ) {
    let end = start + 1;
    while (end < sorted.length && sorted[end]?.date === sorted[start]?.date) {
      end += 1;
    }
    out.push(
      ...parentsBeforeChildren(
        sorted.slice(start, end).map((entry) => entry.item),
      ),
    );
    start = end;
  }
  return out;
}

/**
 * Quests the viewer is part of for SEE ALL: leads first, then members; each
 * under way, then proposed, then completed.
 */
export function orderMemberHomeQuests<T extends MemberHomeQuest>(
  quests: readonly T[],
): T[] {
  const groups = groupMemberHomeQuests(quests);
  return leadsFirst([
    ...groups.active,
    ...groups.proposed,
    ...groups.completed,
  ]);
}

/** Share of a milestone's tasks that are done, 0 when it has none. */
export function memberHomeMilestoneProgress(
  milestone: Pick<MemberHomeMilestone, 'tasks'>,
): number {
  const { total, done } = milestone.tasks;
  if (total <= 0) return 0;
  return Math.round((Math.min(done, total) / total) * 100);
}

export type MemberHomeSpaceFilterOption = {
  slug: string;
  title: string;
  logo: MemberSpaceLogo;
  /** Rows of the list in this space. */
  count: number;
};

/**
 * Every member space for the SEE ALL space filter, plus any other space a row
 * sits in, with how many rows of the list are in each. Spaces with rows come
 * first, then by title, so the useful choices lead even for a member of many
 * spaces.
 */
export function memberHomeSpaceFilterOptions(
  spaces: ReadonlyArray<Pick<MemberHomeSpace, 'slug' | 'title' | 'logo'>>,
  items: ReadonlyArray<SpaceRef>,
): MemberHomeSpaceFilterOption[] {
  const options = new Map<string, MemberHomeSpaceFilterOption>();
  for (const space of spaces) {
    if (options.has(space.slug)) continue;
    options.set(space.slug, {
      slug: space.slug,
      title: space.title,
      logo: space.logo,
      count: 0,
    });
  }
  for (const item of items) {
    const option = options.get(item.spaceSlug);
    if (option) {
      option.count += 1;
    } else {
      options.set(item.spaceSlug, {
        slug: item.spaceSlug,
        title: item.spaceTitle,
        logo: item.spaceLogo,
        count: 1,
      });
    }
  }
  return [...options.values()].sort(
    (left, right) =>
      Number(right.count > 0) - Number(left.count > 0) ||
      left.title.localeCompare(right.title),
  );
}

/** Case-insensitive: every word of the query appears in one of the fields. */
export function matchesMemberHomeQuery(
  fields: ReadonlyArray<string | null | undefined>,
  query: string,
): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fields
    .filter((field): field is string => Boolean(field))
    .join(' ')
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** "This week" in the Latest signals time filter. */
export const MEMBER_HOME_SIGNAL_DAYS = 7;

/**
 * Latest signals are not tied to this week: an open signal stays on Home
 * while it was raised, changed or commented on in the last this-many days.
 */
export const MEMBER_HOME_SIGNAL_ACTIVITY_DAYS = 90;

/** Start of the Home signals window: the activity days before `now`. */
export function memberHomeSignalsSince(now: Date): Date {
  return new Date(
    now.getTime() - MEMBER_HOME_SIGNAL_ACTIVITY_DAYS * 86_400_000,
  );
}

/** How Latest signals can be ordered. The first one is the default. */
export const MEMBER_HOME_SIGNAL_SORTS = ['activity', 'newest'] as const;

export type MemberHomeSignalSort = (typeof MEMBER_HOME_SIGNAL_SORTS)[number];

export const MEMBER_HOME_SIGNAL_SORT_DEFAULT: MemberHomeSignalSort = 'activity';

/** The sort a URL or a stored value names, or the default. */
export function memberHomeSignalSort(value: unknown): MemberHomeSignalSort {
  return (MEMBER_HOME_SIGNAL_SORTS as readonly unknown[]).includes(value)
    ? (value as MemberHomeSignalSort)
    : MEMBER_HOME_SIGNAL_SORT_DEFAULT;
}

/** Signals one request reads. "Load more" asks for the next that-many. */
export const MEMBER_HOME_SIGNAL_PAGE_SIZE = 20;

/** The most signals one request may ask for. */
export const MEMBER_HOME_SIGNAL_PAGE_MAX = 50;

export const MEMBER_HOME_SIGNAL_TIME_FILTERS = [
  'all',
  'week',
  'month',
] as const;

export type MemberHomeSignalTimeFilter =
  (typeof MEMBER_HOME_SIGNAL_TIME_FILTERS)[number];

/** The time filter a URL names, or `all`. */
export function memberHomeSignalTimeFilter(
  value: unknown,
): MemberHomeSignalTimeFilter {
  return (MEMBER_HOME_SIGNAL_TIME_FILTERS as readonly unknown[]).includes(value)
    ? (value as MemberHomeSignalTimeFilter)
    : 'all';
}

const SIGNAL_TIME_FILTER_DAYS: Record<
  Exclude<MemberHomeSignalTimeFilter, 'all'>,
  number
> = { week: MEMBER_HOME_SIGNAL_DAYS, month: 30 };

/**
 * The earliest activity a time filter keeps. `all` is the whole Home signals
 * window, so it has no start of its own.
 */
export function memberHomeSignalTimeSince(
  filter: Exclude<MemberHomeSignalTimeFilter, 'all'>,
  now: Date,
): Date {
  return new Date(now.getTime() - SIGNAL_TIME_FILTER_DAYS[filter] * 86_400_000);
}

/** The longest search Home sends, and the most words of it that count. */
export const MEMBER_HOME_QUERY_MAX_CHARS = 120;
export const MEMBER_HOME_QUERY_MAX_WORDS = 8;

/**
 * The words of a search, lower-cased, each once. Every word has to appear in
 * the signal's title or its space's name, as `matchesMemberHomeQuery` reads a
 * search on the other SEE ALL pages.
 */
export function memberHomeQueryWords(
  query: string | null | undefined,
): string[] {
  const words = (query ?? '')
    .slice(0, MEMBER_HOME_QUERY_MAX_CHARS)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return [...new Set(words)].slice(0, MEMBER_HOME_QUERY_MAX_WORDS);
}

/**
 * How the viewer stands to a signal: whether somebody else assigned it to
 * them.
 *
 * A signal's `assignee_ids` starts as its creator (`createCoherence`: "the
 * explicit assignees, else the creator"), so being listed there says nothing
 * about a signal the viewer raised. They are assigned only when they are an
 * assignee of a signal whose `creator_id` is somebody else. A signal the
 * viewer raised gets no tag of its own: its creator is already on the card.
 */
export function memberHomeSignalViewerRelation(
  signal: { creatorId?: number | null; assigneeIds?: unknown },
  viewerPersonId: number,
): { assignedToViewer: boolean } {
  const createdByViewer =
    signal.creatorId != null && signal.creatorId === viewerPersonId;
  const listed =
    Array.isArray(signal.assigneeIds) &&
    signal.assigneeIds.some((id) => Number(id) === viewerPersonId);
  return { assignedToViewer: listed && !createdByViewer };
}

/** What a signals request narrows the list by. */
export type MemberHomeSignalsFilter = {
  /** Slugs of the chosen spaces. None chosen: every member space. */
  spaces?: readonly string[];
  time?: MemberHomeSignalTimeFilter;
  /** A signal type as stored, trimmed. Empty or absent: every type. */
  type?: string | null;
  /** Free text over the signal title and the space name. */
  query?: string | null;
};

/**
 * Counts for the filters of the SEE ALL page. Each one counts the signals the
 * other filters leave, so no choice promises rows it does not have.
 */
export type MemberHomeSignalFacets = {
  /** Per member space with signals: the ones that match the search. */
  spaces: Array<{ slug: string; count: number }>;
  /** Per time filter: within the search, the chosen spaces and the type. */
  time: Record<MemberHomeSignalTimeFilter, number>;
  /** Per type: within the search, the chosen spaces and the time. */
  types: Array<{ type: string; count: number }>;
};

/** One page of Latest signals, in the order asked for. */
export type MemberHomeSignalsPage = {
  items: MemberHomeSignal[];
  /** Every signal that matches the filters, on all pages. */
  total: number;
  /** Pass back to read the page after this one. Null on the last page. */
  nextCursor: string | null;
  facets: MemberHomeSignalFacets;
};

/**
 * Signals of one space and one type that match the search: how many in the
 * Home window, and how many of those were active in the last week and month.
 */
export type MemberHomeSignalGroup = {
  spaceSlug: string;
  type: string | null;
  all: number;
  week: number;
  month: number;
};

/**
 * The total and the filter counts of a signals request, from the grouped
 * counts the server reads. The groups already match the search.
 */
export function memberHomeSignalCounts(
  groups: readonly MemberHomeSignalGroup[],
  filter: Pick<MemberHomeSignalsFilter, 'spaces' | 'time' | 'type'>,
): { total: number; facets: MemberHomeSignalFacets } {
  const chosenSpaces = new Set(filter.spaces ?? []);
  const time = filter.time ?? 'all';
  const type = (filter.type ?? '').trim();
  const inSpace = (group: MemberHomeSignalGroup) =>
    chosenSpaces.size === 0 || chosenSpaces.has(group.spaceSlug);
  const ofType = (group: MemberHomeSignalGroup) =>
    !type || (group.type ?? '').trim() === type;
  const count = (value: number) =>
    Number.isFinite(value) && value > 0 ? value : 0;

  const spaces = new Map<string, number>();
  const types = new Map<string, number>();
  const times: Record<MemberHomeSignalTimeFilter, number> = {
    all: 0,
    week: 0,
    month: 0,
  };
  let total = 0;
  for (const group of groups) {
    const all = count(group.all);
    if (all > 0) {
      spaces.set(group.spaceSlug, (spaces.get(group.spaceSlug) ?? 0) + all);
    }
    if (!inSpace(group)) continue;
    const inTime = count(group[time]);
    if (ofType(group)) {
      for (const key of MEMBER_HOME_SIGNAL_TIME_FILTERS) {
        times[key] += count(group[key]);
      }
      total += inTime;
    }
    const name = (group.type ?? '').trim();
    if (name && inTime > 0) types.set(name, (types.get(name) ?? 0) + inTime);
  }
  return {
    total,
    facets: {
      spaces: [...spaces.entries()]
        .map(([slug, value]) => ({ slug, count: value }))
        .sort((left, right) => left.slug.localeCompare(right.slug)),
      time: times,
      types: [...types.entries()]
        .map(([name, value]) => ({ type: name, count: value }))
        .sort(
          (left, right) =>
            right.count - left.count || left.type.localeCompare(right.type),
        ),
    },
  };
}

/**
 * The SEE ALL space filter from counts the server made: every member space,
 * with how many signals each holds. Spaces with signals come first, then by
 * title, as `memberHomeSpaceFilterOptions` orders them.
 */
export function memberHomeSpaceFilterOptionsFromCounts(
  spaces: ReadonlyArray<Pick<MemberHomeSpace, 'slug' | 'title' | 'logo'>>,
  counts: ReadonlyArray<{ slug: string; count: number }>,
): MemberHomeSpaceFilterOption[] {
  const bySlug = new Map(counts.map((entry) => [entry.slug, entry.count]));
  const seen = new Set<string>();
  const options: MemberHomeSpaceFilterOption[] = [];
  for (const space of spaces) {
    if (seen.has(space.slug)) continue;
    seen.add(space.slug);
    options.push({
      slug: space.slug,
      title: space.title,
      logo: space.logo,
      count: bySlug.get(space.slug) ?? 0,
    });
  }
  return options.sort(
    (left, right) =>
      Number(right.count > 0) - Number(left.count > 0) ||
      left.title.localeCompare(right.title),
  );
}

/**
 * Rows in any of the chosen spaces. No space chosen keeps every row. Home's
 * space filter can hold more than one space.
 */
export function filterMemberHomeBySpaces<T extends Pick<SpaceRef, 'spaceSlug'>>(
  items: readonly T[],
  spaceSlugs: ReadonlySet<string> | readonly string[] | null | undefined,
): T[] {
  const chosen =
    spaceSlugs == null
      ? null
      : spaceSlugs instanceof Set
      ? (spaceSlugs as ReadonlySet<string>)
      : new Set(spaceSlugs as readonly string[]);
  if (!chosen || chosen.size === 0) return [...items];
  return items.filter((item) => chosen.has(item.spaceSlug));
}

/** How a "Load more" list grows: the rows on screen and what the button adds. */
export function memberHomeLoadMore(
  total: number,
  shown: number,
  step: number,
): { visible: number; next: number } {
  const visible = Math.max(0, Math.min(total, shown));
  return { visible, next: Math.max(0, Math.min(step, total - visible)) };
}

/** On-chain level 0: anyone, signed in or not. */
const PUBLIC_LEVEL = 0;

export type MemberHomeSpaceVisibility = {
  discoverability: number;
  access: number;
};

/**
 * True only for a space that anyone may find and read: listed, with an
 * on-chain id, and both its discoverability and its access set to public on
 * chain. Fails closed: a space whose levels could not be read is not public.
 */
export function isMemberHomePublicSpace(
  space: {
    web3SpaceId: number | null | undefined;
    isArchived?: boolean | null;
    flags?: readonly string[] | null;
  },
  visibility: MemberHomeSpaceVisibility | null | undefined,
): boolean {
  if (space.isArchived) return false;
  const flags = space.flags ?? [];
  if (
    flags.includes('sandbox') ||
    flags.includes('demo') ||
    flags.includes('archived')
  ) {
    return false;
  }
  if (
    typeof space.web3SpaceId !== 'number' ||
    !Number.isSafeInteger(space.web3SpaceId) ||
    space.web3SpaceId <= 0
  ) {
    return false;
  }
  if (!visibility) return false;
  return (
    visibility.discoverability === PUBLIC_LEVEL &&
    visibility.access === PUBLIC_LEVEL
  );
}

/**
 * The database ids of the spaces that are public, out of the spaces that have
 * something to show. "Across the platform" reads its items from these only,
 * so a busy space that is not public can never take a public one's place.
 */
export function memberHomePublicSpaceIds(
  spaces: ReadonlyArray<{
    id: number;
    web3SpaceId: number | null;
    isArchived?: boolean | null;
    flags?: readonly string[] | null;
  }>,
  {
    visibility,
    memberSpaceIds,
  }: {
    /** On-chain levels by `web3SpaceId`. A missing entry is not public. */
    visibility: ReadonlyMap<number, MemberHomeSpaceVisibility>;
    memberSpaceIds: ReadonlySet<number> | readonly number[];
  },
): number[] {
  const own =
    memberSpaceIds instanceof Set
      ? (memberSpaceIds as ReadonlySet<number>)
      : new Set(memberSpaceIds as readonly number[]);
  const out = new Set<number>();
  for (const space of spaces) {
    if (own.has(space.id)) continue;
    if (
      isMemberHomePublicSpace(
        space,
        space.web3SpaceId == null
          ? null
          : visibility.get(space.web3SpaceId) ?? null,
      )
    ) {
      out.add(space.id);
    }
  }
  return [...out];
}

export type MemberHomePlatformCandidate = {
  item: MemberHomePlatformItem;
  space: {
    id: number;
    web3SpaceId: number | null;
    isArchived?: boolean | null;
    flags?: readonly string[] | null;
  };
};

/**
 * "Across the platform": the candidates from public spaces the viewer is not
 * a member of, calls that have not ended and signals taking turns so the list
 * shows both. Calls go soonest first (live ones lead), signals newest first.
 */
export function selectMemberHomePlatformItems(
  candidates: readonly MemberHomePlatformCandidate[],
  {
    visibility,
    memberSpaceIds,
    now,
    limit,
  }: {
    /** On-chain levels by `web3SpaceId`. A missing entry is not public. */
    visibility: ReadonlyMap<number, MemberHomeSpaceVisibility>;
    memberSpaceIds: ReadonlySet<number> | readonly number[];
    now: Date;
    limit: number;
  },
): MemberHomePlatformItem[] {
  const own =
    memberSpaceIds instanceof Set
      ? (memberSpaceIds as ReadonlySet<number>)
      : new Set(memberSpaceIds as readonly number[]);
  const calls: Array<Extract<MemberHomePlatformItem, { kind: 'call' }>> = [];
  const signals: Array<Extract<MemberHomePlatformItem, { kind: 'signal' }>> =
    [];
  const seen = new Set<string>();
  for (const { item, space } of candidates) {
    if (own.has(space.id)) continue;
    if (
      !isMemberHomePublicSpace(
        space,
        space.web3SpaceId == null
          ? null
          : visibility.get(space.web3SpaceId) ?? null,
      )
    ) {
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.kind === 'call') {
      if (memberHomeCallPhase(item, now) === 'ended') continue;
      calls.push(item);
    } else {
      signals.push(item);
    }
  }
  const orderedCalls = orderMemberHomeCalls(calls, now);
  signals.sort(
    (left, right) =>
      newestFirst(stamp(left.createdAt), stamp(right.createdAt)) ||
      left.id.localeCompare(right.id),
  );
  const out: MemberHomePlatformItem[] = [];
  const longest = Math.max(orderedCalls.length, signals.length);
  for (let index = 0; index < longest && out.length < limit; index += 1) {
    const call = orderedCalls[index];
    if (call) out.push(call);
    const signal = signals[index];
    if (signal && out.length < limit) out.push(signal);
  }
  return out.slice(0, Math.max(0, limit));
}

/** A recent unread @mention of the viewer, read from their Matrix session. */
export type MemberHomeMention = {
  /** The mentioning message's Matrix event id. */
  id: string;
  roomId: string;
  /** Who wrote it, as a name. Empty when it could not be resolved. */
  senderName: string;
  /** The message as plain text, names in place of Matrix ids. */
  text: string;
  /** When it was sent, in ms. */
  timestamp: number;
  /** The space the room belongs to, when it belongs to one. */
  spaceSlug: string | null;
  spaceTitle: string | null;
  spaceLogo: MemberSpaceLogo | null;
  /** The channel, signal, proposal or chat the message is in. */
  roomTitle: string;
};

export type MemberHomeWaitingFilter = 'all' | 'proposals' | 'mentions';

export type MemberHomeWaitingItem =
  | { kind: 'proposal'; key: string; proposal: MemberHomeProposal }
  | { kind: 'mention'; key: string; mention: MemberHomeMention };

/**
 * Waiting on you: proposals to vote on, soonest to close first, and mentions
 * to answer, newest first. Under All they are one list, a row from each kind
 * in turn, so neither pushes the other below the fold.
 */
export function memberHomeWaitingItems(
  proposals: readonly MemberHomeProposal[],
  mentions: readonly MemberHomeMention[],
  filter: MemberHomeWaitingFilter = 'all',
): MemberHomeWaitingItem[] {
  const proposalItems: MemberHomeWaitingItem[] = sortMemberHomeProposals(
    proposals,
  ).map((proposal) => ({
    kind: 'proposal',
    key: `proposal:${proposal.id}`,
    proposal,
  }));
  const mentionItems: MemberHomeWaitingItem[] = [...mentions]
    .sort(
      (left, right) =>
        right.timestamp - left.timestamp || left.id.localeCompare(right.id),
    )
    .map((mention) => ({
      kind: 'mention',
      key: `mention:${mention.id}`,
      mention,
    }));
  if (filter === 'proposals') return proposalItems;
  if (filter === 'mentions') return mentionItems;
  const out: MemberHomeWaitingItem[] = [];
  const longest = Math.max(proposalItems.length, mentionItems.length);
  for (let index = 0; index < longest; index += 1) {
    const proposal = proposalItems[index];
    if (proposal) out.push(proposal);
    const mention = mentionItems[index];
    if (mention) out.push(mention);
  }
  return out;
}

export function filterMemberHomeBySpace<T extends Pick<SpaceRef, 'spaceSlug'>>(
  items: readonly T[],
  spaceSlug: string | null | undefined,
): T[] {
  if (!spaceSlug) return [...items];
  return items.filter((item) => item.spaceSlug === spaceSlug);
}

/** Two letters for a space without a logo: initials of the first two words. */
export function memberHomeSpaceMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
}

function icsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function icsUtc(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/**
 * All-day items run from the creator's local midnight to 23:59:59.999 local.
 * Without a stored zone, shifting by 13:45 before taking the UTC day finds that
 * local day for UTC−10 through UTC+13:45. Midnight at UTC+14, −11 or −12
 * falls on the same UTC time as at −10, +13 or +12, so only a stored zone
 * dates those.
 */
const ALL_DAY_SHIFT_MS = (13 * 60 + 45) * MINUTE_MS;

function utcDayKey(time: number): string {
  return new Date(time).toISOString().slice(0, 10).replace(/-/g, '');
}

function zonedDayKey(time: number, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(time));
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((entry) => entry.type === type)?.value;
    const [year, month, day] = [part('year'), part('month'), part('day')];
    return year && month && day ? `${year}${month}${day}` : null;
  } catch {
    return null;
  }
}

/**
 * The calendar day that starts at the local midnight nearest `time`, in the
 * stored zone if any. A recurring all-day series whose first occurrence spans
 * a DST change keeps that occurrence's length, so later bounds can sit an hour
 * either side of midnight; the nearest midnight is still the intended one.
 */
function allDayKey(time: number, timeZone: string | null | undefined): string {
  const zone = timeZone?.trim();
  return (
    (zone ? zonedDayKey(time + DAY_MS / 2, zone) : null) ??
    utcDayKey(Math.floor((time + ALL_DAY_SHIFT_MS) / DAY_MS) * DAY_MS)
  );
}

function nextDayKey(key: string): string {
  const time = Date.UTC(
    Number(key.slice(0, 4)),
    Number(key.slice(4, 6)) - 1,
    Number(key.slice(6, 8)) + 1,
  );
  return utcDayKey(time);
}

/**
 * DTSTART and the exclusive DTEND for an all-day call. The end bound is just
 * before (or at) the midnight after the last day, so that midnight dates DTEND.
 */
function icsAllDayRange(
  startsAt: string,
  endsAt: string,
  timeZone: string | null | undefined,
) {
  const start = allDayKey(Date.parse(startsAt), timeZone);
  const end = allDayKey(Date.parse(endsAt) + 1, timeZone);
  return { start, end: end > start ? end : nextDayKey(start) };
}

/** RFC 5545 folding: lines over 75 octets continue on the next line after a space. */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const charSize = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + charSize > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += charSize;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** A one-event calendar file for an upcoming call, built in the browser. */
export function buildMemberHomeCallIcs({
  call,
  joinUrl,
  now,
}: {
  call: Pick<
    MemberHomeCall,
    | 'id'
    | 'title'
    | 'description'
    | 'startsAt'
    | 'endsAt'
    | 'allDay'
    | 'timezone'
    | 'location'
    | 'spaceTitle'
  >;
  joinUrl?: string | null;
  now: Date;
}): string {
  const description = [call.description?.trim(), joinUrl?.trim()]
    .filter(Boolean)
    .join('\n\n');
  const location = call.location?.trim() || joinUrl?.trim() || '';
  const allDay = call.allDay
    ? icsAllDayRange(call.startsAt, call.endsAt, call.timezone)
    : null;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hypha//Home//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:hypha-call-${call.id.replace(/[^0-9A-Za-z-]/g, '-')}@hypha.earth`,
    `DTSTAMP:${icsUtc(now)}`,
    allDay
      ? `DTSTART;VALUE=DATE:${allDay.start}`
      : `DTSTART:${icsUtc(call.startsAt)}`,
    allDay ? `DTEND;VALUE=DATE:${allDay.end}` : `DTEND:${icsUtc(call.endsAt)}`,
    `SUMMARY:${icsText(call.title)}`,
    description ? `DESCRIPTION:${icsText(description)}` : null,
    location ? `LOCATION:${icsText(location)}` : null,
    joinUrl?.trim() ? `URL:${joinUrl.trim()}` : null,
    `CATEGORIES:${icsText(call.spaceTitle)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter((line): line is string => line != null);
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

function trimDashes(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === '-') start += 1;
  while (end > start && value[end - 1] === '-') end -= 1;
  return value.slice(start, end);
}

/** A safe download name for the calendar file: `title.ics`. */
export function memberHomeCallIcsFileName(title: string): string {
  const slug = trimDashes(
    title
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .toLowerCase(),
  );
  const base = trimDashes(slug.slice(0, 60));
  return `${base || 'call'}.ics`;
}
