'use server';

import { connectionFor } from '../../data-access/connection';
import { assertCanEditProposal } from '../../governance/server/assert-can-edit-proposal';
import { appOrigin } from '../../origin';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';
import { schemaCreateCoreContributorRole } from '../validation';
import { createCoreContributorRole } from './mutations';
import { readOnChainMemberAddresses } from './read-on-chain-members';

const db = connectionFor({
  actor: { kind: 'service', name: 'space-core-contributors' },
});

export async function createCoreContributorRoleAction(
  input: unknown,
  { authToken }: { authToken?: string | null },
) {
  const person = await requireSignedInPerson(authToken, { db });
  const parsed = schemaCreateCoreContributorRole.safeParse({
    ...(typeof input === 'object' && input != null ? input : {}),
    creatorPersonId: person.id,
  });
  if (!parsed.success) {
    throw new Error('Invalid core contributor role');
  }
  await assertCanEditProposal(
    {
      documentId: parsed.data.documentId,
      person,
      authToken: authToken as string,
    },
    { db },
  );
  const result = await createCoreContributorRole(parsed.data, {
    db,
    origin: appOrigin(),
    readOnChainMemberAddresses,
  });
  if (!result.ok) {
    if (result.error === 'not_a_member') {
      throw new Error('The core contributor must be a member of this space.');
    }
    if (result.error === 'membership_unverified') {
      throw new Error('Space membership could not be verified. Try again.');
    }
    if (result.error === 'conflict') {
      throw new Error(
        'A core contributor role already exists for this proposal.',
      );
    }
    if (result.error === 'not_found') {
      throw new Error('The proposal for this role was not found.');
    }
    if (result.error === 'wrong_label') {
      throw new Error('This proposal is not a Core Contributor role.');
    }
    if (result.error === 'already_submitted') {
      throw new Error(
        'The role cannot be changed after the proposal is on-chain.',
      );
    }
    throw new Error('Could not save the core contributor role.');
  }
  return result.contributor;
}
