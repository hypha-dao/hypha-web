import 'server-only';

import {
  getMemberIntelligence,
  resolveMemberCaller,
} from '@hypha-platform/core/server';

export async function loadMemberHomeFacts(authToken: string): Promise<{
  chatSpaceSlug: string | null;
  home: NonNullable<Awaited<ReturnType<typeof getMemberIntelligence>>>;
} | null> {
  const caller = await resolveMemberCaller(authToken);
  if (!caller?.person.id) return null;
  const home = await getMemberIntelligence(
    // The person was read from `caller.db` a moment ago: it is not read again.
    { personId: caller.person.id, person: caller.person },
    { db: caller.db },
  );
  if (!home) return null;
  return {
    chatSpaceSlug: home.chatSpaceSlug,
    home,
  };
}
