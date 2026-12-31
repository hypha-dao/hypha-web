import type { CoreContributorStatus } from './constants';
import {
  groupActiveCoreContributorsByPerson,
  type CoreContributorPersonCard,
  type CoreContributorRecord,
} from './types';

export const CORE_CONTRIBUTOR_LIST_STATUSES = [
  'active',
  'past',
  'all',
] as const;

export type CoreContributorListStatus =
  (typeof CORE_CONTRIBUTOR_LIST_STATUSES)[number];

export function isCoreContributorListStatus(
  value: unknown,
): value is CoreContributorListStatus {
  return (
    typeof value === 'string' &&
    (CORE_CONTRIBUTOR_LIST_STATUSES as readonly string[]).includes(value)
  );
}

/** URL and MCP default when the param is missing or unknown: Active. */
export function parseCoreContributorListStatus(
  value: string | null | undefined,
): CoreContributorListStatus {
  return isCoreContributorListStatus(value) ? value : 'active';
}

/** Past = ended/expired. Proposed and rejected are not past. */
export function isPastCoreContributorRole(role: {
  status: CoreContributorStatus;
}): boolean {
  return role.status === 'expired';
}

function groupByPerson(
  contributors: readonly CoreContributorRecord[],
): CoreContributorPersonCard[] {
  const byPerson = new Map<number, CoreContributorPersonCard>();
  for (const role of contributors) {
    const existing = byPerson.get(role.person.id);
    if (existing) {
      existing.roles.push(role);
    } else {
      byPerson.set(role.person.id, { person: role.person, roles: [role] });
    }
  }
  return [...byPerson.values()];
}

function endedAtMs(role: CoreContributorRecord): number {
  if (!role.endsAt) return 0;
  const time = new Date(role.endsAt).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function newestEndedAt(card: CoreContributorPersonCard): number {
  return card.roles.reduce((latest, role) => {
    const time = endedAtMs(role);
    return time > latest ? time : latest;
  }, 0);
}

function sortPastRolesNewestEndedFirst(
  roles: readonly CoreContributorRecord[],
): CoreContributorRecord[] {
  return [...roles].sort((a, b) => endedAtMs(b) - endedAtMs(a));
}

export function groupPastCoreContributorsByPerson(
  contributors: readonly CoreContributorRecord[],
): CoreContributorPersonCard[] {
  const past = contributors.filter(isPastCoreContributorRole);
  return groupByPerson(past)
    .map((card) => ({
      ...card,
      roles: sortPastRolesNewestEndedFirst(card.roles),
    }))
    .sort((a, b) => newestEndedAt(b) - newestEndedAt(a));
}

export function groupCoreContributorsForList(
  contributors: readonly CoreContributorRecord[],
  status: CoreContributorListStatus,
): {
  active: CoreContributorPersonCard[];
  past: CoreContributorPersonCard[];
} {
  const active = groupActiveCoreContributorsByPerson(contributors);
  const past = groupPastCoreContributorsByPerson(contributors);
  if (status === 'active') return { active, past: [] };
  if (status === 'past') return { active: [], past };
  return { active, past };
}

/**
 * How many cards each list filter shows, for the count beside its label.
 * Taken from the same grouping the list renders, so a number always matches
 * what opening that filter lists: people with an active role, people with an
 * ended role, and both groups for All (someone with an active and an ended
 * role has a card in each, as on the All list). Proposed and rejected roles
 * are in none of them.
 */
export function countCoreContributorsForList(
  contributors: readonly CoreContributorRecord[],
): Record<CoreContributorListStatus, number> {
  const { active, past } = groupCoreContributorsForList(contributors, 'all');
  return {
    active: active.length,
    past: past.length,
    all: active.length + past.length,
  };
}

export type CoreContributorRecentCard = CoreContributorPersonCard & {
  /** Latest activity update in this space (ISO time), null when there is none. */
  latestUpdateAt: string | null;
};

function updateTimeMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * Overview widget: active contributors, whoever posted an activity update most
 * recently first, capped. People with no update follow everyone who has one.
 * Equal times and the no-update group order by person id, so the result never
 * depends on the order the roles arrive in.
 */
export function selectRecentlyActiveCoreContributors(
  contributors: readonly CoreContributorRecord[],
  latestUpdateAtByPersonId: Readonly<Record<number, string>> | null | undefined,
  limit = 2,
): CoreContributorRecentCard[] {
  const ranked = groupActiveCoreContributorsByPerson(contributors).map(
    (card) => {
      const latestUpdateAt = latestUpdateAtByPersonId?.[card.person.id] ?? null;
      const time = updateTimeMs(latestUpdateAt);
      return {
        time,
        card: { ...card, latestUpdateAt: time == null ? null : latestUpdateAt },
      };
    },
  );
  ranked.sort((a, b) => {
    if (a.time !== b.time) {
      if (a.time == null) return 1;
      if (b.time == null) return -1;
      return b.time - a.time;
    }
    return a.card.person.id - b.card.person.id;
  });
  return ranked.slice(0, Math.max(0, limit)).map((entry) => entry.card);
}

function historyTimeMs(role: CoreContributorRecord): number {
  const start = role.startsAt ? new Date(role.startsAt).getTime() : NaN;
  if (!Number.isNaN(start)) return start;
  const created = new Date(role.createdAt).getTime();
  return Number.isNaN(created) ? 0 : created;
}

/** Person page: every role in this space, newest start (else created) first. */
export function sortCoreContributorRolesForHistory(
  roles: readonly CoreContributorRecord[],
): CoreContributorRecord[] {
  return [...roles].sort((a, b) => historyTimeMs(b) - historyTimeMs(a));
}

/** MCP list: omit `status` / `all` keeps today's unfiltered list. */
export function roleMatchesCoreContributorListStatus(
  role: { status: CoreContributorStatus },
  status: CoreContributorListStatus | undefined,
): boolean {
  if (status == null || status === 'all') return true;
  if (status === 'active') return role.status === 'active';
  return isPastCoreContributorRole(role);
}
