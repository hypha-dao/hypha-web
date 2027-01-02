import { sharedGet } from '@hypha-platform/core/shared-get';
import {
  ROSTER_PAGE_REUSE_MS,
  spaceMembersPageUrl,
} from '@hypha-platform/core/swr-keys';
import type { Person } from '@hypha-platform/core/person-types';

/**
 * Every member of a space, for the discussion thread's mention list: the
 * roster's pages of 100, at most 20, in order. A page that answers with an
 * error ends the list with what was read so far.
 *
 * Each page goes through `sharedGet`: the same page asked for at the same
 * moment with the same token (the members hook reads the same URLs) is one
 * request. The roster answers by caller, so a different token, or none, is
 * always a request of its own.
 *
 * A page a roster on the screen read with the same token within the last
 * `ROSTER_PAGE_REUSE_MS` is taken as it is: the thread mounts once chat is
 * ready, some seconds after those rosters, and used to ask for the same page
 * again. The list is only used to pick names from. A roster that has just
 * changed is never taken (`forgetSharedGets` drops it), and what this reads
 * itself is not kept: two loads of the thread are two reads, as before.
 */
export async function loadSpaceMembers(
  spaceSlug: string,
  authToken: string | null,
): Promise<Person[]> {
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const people: Person[] = [];
  const pageSize = 100;
  for (let page = 1; page <= 20; page += 1) {
    const outcome = await sharedGet(
      spaceMembersPageUrl(spaceSlug, page, pageSize),
      headers,
      { acceptAgeMs: ROSTER_PAGE_REUSE_MS },
    );
    if (outcome.kind === 'threw') throw outcome.error;
    if (outcome.kind === 'http-error') break;
    const body = outcome.data as {
      persons?: {
        data?: Person[];
        pagination?: { pageCount?: number };
      };
    };
    const batch = body.persons?.data ?? [];
    people.push(...batch);
    const pageCount = body.persons?.pagination?.pageCount;
    if (batch.length < pageSize) break;
    if (pageCount != null && page >= pageCount) break;
  }
  return people;
}
