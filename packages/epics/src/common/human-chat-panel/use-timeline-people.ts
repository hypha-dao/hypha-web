'use client';

import { useMemo } from 'react';
import { usePeopleBySubs } from '@hypha-platform/core/client';

import {
  matrixUserIdToCanonicalPrivySub,
  uniqueCanonicalPrivySubsFromMxids,
} from './matrix-room-member-display';
import {
  timelinePeopleMxids,
  type TimelinePeopleMessage,
} from './timeline-people';

export type TimelinePerson = {
  /** Full name, or the nickname when there is none. Never empty. */
  label: string;
  avatarUrl: string | null;
};

const FIELD = '\u0000';
const ROW = '\u0001';

function personLabel(
  person:
    | {
        name?: string | null;
        surname?: string | null;
        nickname?: string | null;
      }
    | undefined,
): string {
  if (!person) return '';
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname?.trim() || '';
}

/**
 * Hypha profiles of the people a thread shows who are not in its space roster,
 * keyed by Privy sub: someone mentioned from another space, or everyone when
 * the thread was opened without a space (a mention opened from Home whose
 * room no label names). Without this their names fall through to "Unknown",
 * because a bridged Matrix display name is not a name.
 *
 * The answer keeps its identity until a name or a picture in it changes, so it
 * is safe in the dependencies of the label resolver.
 */
export function useTimelinePeople({
  messages,
  enabled = true,
  currentUserId,
  namedMatrixUserIds,
  namedSubs,
}: {
  messages: readonly TimelinePeopleMessage[];
  /** Off where the room's own members are already looked up (direct chats). */
  enabled?: boolean;
  currentUserId?: string | null;
  /** People the roster names, by Matrix id (as stored and lower-cased). */
  namedMatrixUserIds: { has: (matrixUserId: string) => boolean };
  /** People the roster names, by Privy sub. */
  namedSubs: { has: (sub: string) => boolean };
}): ReadonlyMap<string, TimelinePerson> {
  const subs = useMemo(() => {
    if (!enabled) return [];
    const unnamed = timelinePeopleMxids(messages, {
      skip: (id) => {
        if (currentUserId && id === currentUserId) return true;
        if (
          namedMatrixUserIds.has(id) ||
          namedMatrixUserIds.has(id.toLowerCase())
        ) {
          return true;
        }
        const sub = matrixUserIdToCanonicalPrivySub(id);
        // No Hypha profile to find for a bot or a foreign Matrix account.
        return !sub || namedSubs.has(sub);
      },
    });
    return uniqueCanonicalPrivySubsFromMxids(unnamed).sort();
  }, [currentUserId, enabled, messages, namedMatrixUserIds, namedSubs]);

  const { peopleBySub } = usePeopleBySubs({ subs });
  // The hook answers with a new Map on every render; only what it holds counts.
  const key = subs
    .flatMap((sub) => {
      const person = peopleBySub.get(sub);
      const label = personLabel(person);
      if (!label) return [];
      return [[sub, label, person?.avatarUrl?.trim() ?? ''].join(FIELD)];
    })
    .join(ROW);

  return useMemo(() => {
    const people = new Map<string, TimelinePerson>();
    if (!key) return people;
    for (const row of key.split(ROW)) {
      const [sub, label, avatarUrl] = row.split(FIELD);
      if (!sub || !label) continue;
      people.set(sub, { label, avatarUrl: avatarUrl || null });
    }
    return people;
  }, [key]);
}
