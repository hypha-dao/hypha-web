'use server';

import { connectionFor } from '../../data-access/connection';
import { appOrigin } from '../../origin';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';
import { schemaCreateCoreContributorRole } from '../validation';
import { createCoreContributorRole } from './mutations';

const db = () =>
  connectionFor({
    actor: { kind: 'service', name: 'space-core-contributors' },
  });

export async function createCoreContributorRoleAction(
  input: unknown,
  { authToken }: { authToken?: string | null },
) {
  const connection = db();
  const person = await requireSignedInPerson(authToken, { db: connection });
  const parsed = schemaCreateCoreContributorRole.safeParse({
    ...(typeof input === 'object' && input != null ? input : {}),
    creatorPersonId:
      typeof input === 'object' &&
      input != null &&
      'creatorPersonId' in input &&
      typeof (input as { creatorPersonId?: unknown }).creatorPersonId ===
        'number'
        ? (input as { creatorPersonId: number }).creatorPersonId
        : person.id,
  });
  if (!parsed.success) {
    throw new Error('Invalid core contributor role');
  }
  const result = await createCoreContributorRole(parsed.data, {
    db: connection,
    origin: appOrigin(),
  });
  if (!result.ok) {
    if (result.error === 'not_a_member') {
      throw new Error('The core contributor must be a member of this space.');
    }
    if (result.error === 'conflict') {
      throw new Error(
        'A core contributor role already exists for this proposal.',
      );
    }
    if (result.error === 'not_found') {
      throw new Error('The proposal for this role was not found.');
    }
    throw new Error('Could not save the core contributor role.');
  }
  return result.contributor;
}
