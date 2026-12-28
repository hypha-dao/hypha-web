import type { CoherenceUpvoteSummary } from '../coherence/types';
import { isJoinableScheduledItem } from '../schedule/meeting-url';
import type { ScheduledItemType } from '../schedule/scheduled-item-types';
import { parseQuestCalendarDate } from '../space-quests/calendar-date';
import { isLocalCalendarDay } from '../space/overview-ops';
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
  | 'signals'
  | 'quests'
  | 'milestones'
  | 'tasks'
  | 'connections';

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
  /**
   * Signals created in the last 7 days, newest first. `total` counts the whole
   * window; `items` stops at the server's list limit.
   */
  signals: { total: number; items: MemberHomeSignal[] };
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
  /** Sections whose read failed. Each one shows its own retry; the rest still render. */
  failed: MemberHomeFeedSection[];
};

/**
 * Spaces a person in no space sees first under Spaces for you, in this order.
 * Hypha Flywheel is a sub-space of Hypha Collective.
 */
export const MEMBER_HOME_PINNED_SPACE_SLUGS = [
  'hypha-collective',
  'hypha-flywheel',
  'hypha-energy',
] as const;

/** A space a new member could join. Discoverable, with members on chain. */
export type MemberHomeRecommendedSpace = {
  id: number;
  slug: string;
  title: string;
  description: string;
  logo: MemberSpaceLogo;
  leadImage: string | null;
  memberCount: number;
  openQuestCount: number;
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

/** Signals with a deadline first, closest first; then the rest, newest first. */
export function sortMemberHomeSignals<
  T extends Pick<MemberHomeSignal, 'id' | 'dueAt' | 'createdAt'>,
>(signals: readonly T[]): T[] {
  return [...signals].sort(
    (left, right) =>
      closestDateFirst(stamp(left.dueAt), stamp(right.dueAt)) ||
      newestFirst(stamp(left.createdAt), stamp(right.createdAt)) ||
      right.id - left.id,
  );
}

export const MEMBER_HOME_ADVENTURE_KINDS = [
  'quests',
  'milestones',
  'tasks',
] as const;

export type MemberHomeAdventureKind =
  (typeof MEMBER_HOME_ADVENTURE_KINDS)[number];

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

/** Home lists the signals of the last this-many days, as "Signals this week". */
export const MEMBER_HOME_SIGNAL_DAYS = 7;

/** Start of the Home signals window: the 7 days before `now`. */
export function memberHomeSignalsSince(now: Date): Date {
  return new Date(now.getTime() - MEMBER_HOME_SIGNAL_DAYS * 86_400_000);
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
