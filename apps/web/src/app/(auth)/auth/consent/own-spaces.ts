import 'server-only';
import {
  bindCallerToChannel,
  listSpaces,
  openChannelSource,
  resolveCaller,
} from '@hypha-platform/core/server';

export type PickerSpace = {
  /** Database space id: what the grant stores. */
  id: number;
  title: string;
  /** Unique per space: tells apart spaces that share a title. */
  slug: string;
  logoUrl: string | null;
};

/**
 * The spaces the person can pick for an app on one channel (#2781 PR 4): those of that channel
 * where they are a member or a delegate, among the ones the app could read at all (the same
 * access rule as the hosted MCP server, so nothing is offered that the app could never see). Read
 * from the channel's own source: the consent page and the connected-apps page pass the channel of
 * the app's resource, and only that channel's Spaces are listed (its own channel only until
 * sharing between channels exists, #2785).
 *
 * Archived Spaces are listed too: archiving does not end membership, and an app can still act in
 * one the person chose ("all my spaces" covers them as well).
 *
 * `null` = the list could not be read (the channel's source cannot be reached, or the read
 * failed); the page then offers "all my spaces" only. Never throws.
 */
export async function reachableSpacesForChannel(
  personSub: string,
  channelId: string,
): Promise<PickerSpace[] | null> {
  try {
    if (!(await openChannelSource(channelId))) return null;
    const resolved = await resolveCaller({
      kind: 'user',
      sub: personSub,
      clientId: null,
      scopes: [],
      spaceGrants: null,
    });
    if (!resolved.ok) return null;
    // Only a look: the consent page is not a request on the channel, so it never adds the
    // person's row there. A person with none sees "all my spaces" only.
    const bound = await bindCallerToChannel(resolved.caller, channelId, {
      onMissing: 'refuse',
    });
    if (!bound.ok) return null;
    const result = await listSpaces(
      {
        mine: true,
        // Sub-spaces are spaces of their own (a grant never reaches down a tree), so they have
        // to be listed too; the list's default is top-level spaces only.
        parentOnly: false,
        authoritative: true,
        titleOrder: 'asc',
      },
      { actor: bound.caller, channelId },
    );
    if (!result.ok) return null;
    return result.data.items.map((space) => ({
      id: space.id,
      title: space.title,
      slug: space.slug,
      logoUrl: space.logoUrl ?? null,
    }));
  } catch {
    return null;
  }
}
