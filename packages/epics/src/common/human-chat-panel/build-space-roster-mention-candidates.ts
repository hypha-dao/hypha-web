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
      profileLoaded: true,
    });
  }

  return [...byUserId.values()].sort((a, b) =>
    a.displayLabel.localeCompare(b.displayLabel, undefined, {
      sensitivity: 'base',
    }),
  );
}

/**
 * @ list for a restricted thread (pipeline card team): the people currently
 * on the card, including those the space roster has not mapped yet. Room
 * join/invite is only used to fill a Matrix id or label for those people —
 * never to add anyone who is not on the team.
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
  const membersById = new Map(
    spaceMembers.map((person) => [person.id, person]),
  );
  const extraByUserId = new Map<string, ChatMentionCandidate>();
  const extraBySlug = new Map<string, ChatMentionCandidate>();
  const extraByNickname = new Map<string, ChatMentionCandidate>();
  for (const extra of extraCandidates) {
    const userId = extra.userId.trim();
    if (!userId) continue;
    extraByUserId.set(userId, extra);
    const slug = extra.slug?.trim().toLowerCase();
    if (slug) extraBySlug.set(slug, extra);
    const nickname = extra.nickname?.trim().toLowerCase();
    if (nickname) extraByNickname.set(nickname, extra);
  }

  const team = new Set(
    teamPersonIds.filter((id) => Number.isInteger(id) && id > 0),
  );
  const byUserId = new Map<string, ChatMentionCandidate>();
  for (const personId of team) {
    const person = membersById.get(personId);
    const mapped = personIdToMatrixUserId[personId]?.trim();
    const slugKey = person?.slug?.trim().toLowerCase();
    const nicknameKey = person?.nickname?.trim().toLowerCase();
    const fromRoom = slugKey
      ? extraBySlug.get(slugKey)
      : nicknameKey
      ? extraByNickname.get(nicknameKey)
      : undefined;
    const userId = mapped || fromRoom?.userId.trim();
    if (!userId || (self && userId === self)) continue;
    const extra = extraByUserId.get(userId);
    byUserId.set(userId, {
      userId,
      displayLabel: person
        ? personRosterDisplayLabel(person, unknownLabel)
        : extra?.displayLabel?.trim() || unknownLabel,
      avatarUrl: person?.avatarUrl ?? extra?.avatarUrl,
      nickname: person?.nickname ?? extra?.nickname,
      slug: person?.slug ?? extra?.slug,
      profileLoaded: Boolean(person) || extra?.profileLoaded,
    });
  }

  return [...byUserId.values()].sort((a, b) =>
    a.displayLabel.localeCompare(b.displayLabel, undefined, {
      sensitivity: 'base',
    }),
  );
}
