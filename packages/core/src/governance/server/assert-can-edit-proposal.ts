import 'server-only';

import type { DatabaseInstance } from '../../common/server/types';
import { findProposalOwner } from '../../matrix/server/room-records';
import type { Person } from '../../people/types';
import { authorizeSpacePanelInteraction } from '../../space/server/authorize-space-panel-interaction';
import { findSpaceById } from '../../space/server/queries';

type ProposalEditTarget = { slug: string } | { documentId: number };

/**
 * Only the proposal's creator, or a member or delegate of its space, may change it.
 * Throws otherwise, before anything is written.
 */
export async function assertCanEditProposal(
  args: ProposalEditTarget & {
    person: Pick<Person, 'id'>;
    authToken: string;
  },
  { db }: { db: DatabaseInstance },
): Promise<void> {
  const { person, authToken } = args;
  const owner = await findProposalOwner(
    'slug' in args
      ? { documentSlug: args.slug }
      : { documentId: args.documentId },
    { db },
  );
  if (!owner) throw new Error('Proposal not found');
  if (owner.creatorId === person.id) return;

  const space =
    owner.spaceId == null
      ? null
      : await findSpaceById({ id: owner.spaceId }, { db });
  if (!space) throw new Error('Proposal not found');
  const access = await authorizeSpacePanelInteraction({
    spaceSlug: space.slug,
    authToken,
  });
  if (!access.authorized) throw new Error(access.message);
}
