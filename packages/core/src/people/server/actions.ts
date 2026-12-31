'use server';

import {
  GetPersonByIdInput,
  GetPersonBySubInput,
  GetPeopleBySubsInput,
} from '../types';
import { db } from '@hypha-platform/storage-postgres';
import {
  findPersonById,
  findPersonBySub,
  findPeopleBySubs,
  listPayablePeople,
} from './queries';
import { requireSignedInPerson } from './require-signed-in-person';

export async function getPersonById(
  { id }: GetPersonByIdInput,
  { authToken }: { authToken?: string },
) {
  if (!id) {
    return null;
  }
  return findPersonById({ id }, { db });
}

/** People a direct transfer can pay. Same list as Transfer funds. */
export async function listTransferRecipientPeople() {
  return listPayablePeople({ db });
}

export async function getPersonBySub(
  { sub }: GetPersonBySubInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  if (!sub) {
    return null;
  }
  return findPersonBySub({ sub }, { db });
}

export async function getPeopleBySubs(
  { subs }: GetPeopleBySubsInput,
  { authToken }: { authToken?: string },
) {
  if (!subs?.length) {
    return [];
  }
  return findPeopleBySubs({ subs }, { db });
}
