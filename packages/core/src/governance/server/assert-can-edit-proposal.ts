import 'server-only';

import type { DatabaseInstance } from '../../common/server/types';
import { findProposalOwner } from '../../matrix/server/room-records';
import type { Person } from '../../people/types';
import { authorizeSpacePanelInteraction } from '../../space/server/authorize-space-panel-interaction';
import { findSpaceById } from '../../space/server/queries';

/**
 * Only the proposal's creator, or a member or delegate of its space, may change it.
 * Throws otherwise, before anything is written.
 */
export async function assertCanEditProposal(
  {
    slug,
    person,
    authToken,
  }: { slug: string; person: Pick<Person, 'id'>; authToken: string },
  { db }: { db: DatabaseInstance },
): Promise<void> {
  const owner = await findProposalOwner({ documentSlug: slug }, { db });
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
