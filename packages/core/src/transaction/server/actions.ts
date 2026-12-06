'use server';

import { db } from '@hypha-platform/storage-postgres';
import { createTransfer } from './mutations';
import { CreateTransferInput } from '../types';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';

export async function createTransferAction(
  data: CreateTransferInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  return createTransfer({ ...data }, { db });
}
