'use server';

import { db } from '@hypha-platform/storage-postgres';
import { createEvent } from './mutations';
import { CreateEventInput } from '../types';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';

export async function createEventAction(
  data: CreateEventInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  return createEvent({ ...data }, { db });
}
