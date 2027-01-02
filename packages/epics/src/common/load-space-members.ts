import { sharedGet } from '@hypha-platform/core/shared-get';
import { spaceMembersPageUrl } from '@hypha-platform/core/swr-keys';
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
