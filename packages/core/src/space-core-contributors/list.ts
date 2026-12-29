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

export function countPastCoreContributorRoles(
  contributors: readonly CoreContributorRecord[],
): number {
  return contributors.filter(isPastCoreContributorRole).length;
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
