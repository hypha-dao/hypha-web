import type { Person } from '@hypha-platform/core/client';

import type { ChatMentionCandidate } from './human-chat-panel-chat-bar';

export function personRosterDisplayLabel(
  person: Person,
  unknownLabel: string,
): string {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (person.nickname?.trim()) return person.nickname.trim();
  return unknownLabel;
}

/** Space members with a linked Matrix id — same source as the Members tab roster. */
export function buildSpaceRosterMentionCandidates({
  spaceMembers,
  personIdToMatrixUserId,
  unknownLabel,
  extraCandidates = [],
}: {
  spaceMembers: Person[];
  personIdToMatrixUserId: Record<number, string>;
  unknownLabel: string;
  extraCandidates?: ChatMentionCandidate[];
}): ChatMentionCandidate[] {
  const byUserId = new Map<string, ChatMentionCandidate>();

  for (const candidate of extraCandidates) {
    const userId = candidate.userId.trim();
    if (!userId) continue;
    byUserId.set(userId, candidate);
  }

  for (const member of spaceMembers) {
    const userId = personIdToMatrixUserId[member.id]?.trim();
    if (!userId) continue;
    byUserId.set(userId, {
      userId,
      displayLabel: personRosterDisplayLabel(member, unknownLabel),
      avatarUrl: member.avatarUrl ?? undefined,
    });
  }

  return [...byUserId.values()].sort((a, b) =>
    a.displayLabel.localeCompare(b.displayLabel, undefined, {
      sensitivity: 'base',
    }),
  );
}

/**
 * @ list for a restricted thread (signal team, pipeline card team): the named
 * people, including those the space roster has not mapped yet, plus anyone
 * already in the room. Space members who are not on the team stay out.
 */
export function mentionCandidatesForPersonTeam({
  spaceMembers,
  teamPersonIds,
  personIdToMatrixUserId,
  extraCandidates = [],
  currentUserId,
  unknownLabel,
}: {
  spaceMembers: Person[];
  teamPersonIds: readonly number[];
  personIdToMatrixUserId: Record<number, string>;
  extraCandidates?: ChatMentionCandidate[];
  currentUserId: string | null;
  unknownLabel: string;
}): ChatMentionCandidate[] {
  const self = currentUserId?.trim() || null;
  const byUserId = new Map<string, ChatMentionCandidate>();

  for (const extra of extraCandidates) {
    const userId = extra.userId.trim();
    if (!userId || (self && userId === self)) continue;
    byUserId.set(userId, extra);
  }

  const membersById = new Map(
    spaceMembers.map((person) => [person.id, person]),
  );
  const team = new Set(
    teamPersonIds.filter((id) => Number.isInteger(id) && id > 0),
  );
  for (const personId of team) {
    const userId = personIdToMatrixUserId[personId]?.trim();
    if (!userId || (self && userId === self)) continue;
    const person = membersById.get(personId);
    const existing = byUserId.get(userId);
    byUserId.set(userId, {
      userId,
      displayLabel: person
        ? personRosterDisplayLabel(person, unknownLabel)
        : existing?.displayLabel?.trim() || unknownLabel,
      avatarUrl: person?.avatarUrl ?? existing?.avatarUrl,
      nickname: person?.nickname ?? existing?.nickname,
      slug: person?.slug ?? existing?.slug,
    });
  }

  return [...byUserId.values()].sort((a, b) =>
    a.displayLabel.localeCompare(b.displayLabel, undefined, {
      sensitivity: 'base',
    }),
  );
}
