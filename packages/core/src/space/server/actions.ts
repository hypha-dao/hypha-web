'use server';

// TODO: #602 Define RLS Policies for Spaces Table
import { updateSpaceBySlug } from './mutations';
import { createVerifiedSpace } from './create-verified-space';
import { CreateSpaceInput, UpdateSpaceBySlugInput } from '../types';
import { schemaCreateSpaceInput, schemaUpdateSpaceBySlug } from '../validation';
import { authorizeSpacePanelInteraction } from './authorize-space-panel-interaction';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';
// TODO: #602 Define RLS Policies for Spaces Table
import { db } from '@hypha-platform/storage-postgres';
import { revalidatePath } from 'next/cache';

export async function createSpaceAction(
  data: CreateSpaceInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  const input = schemaCreateSpaceInput.parse(data);
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const createdSpace = await createVerifiedSpace(
    input as CreateSpaceInput & {
      web3SpaceId: number;
      address: string;
    },
    { db, authToken: authToken as string },
  );
  revalidatePath(`/[lang]/dho/${input.slug}`, 'layout');
  return createdSpace;
}

export async function updateSpaceBySlugAction(
  data: UpdateSpaceBySlugInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });

  const input = schemaUpdateSpaceBySlug.parse(data);

  const interactionAuth = await authorizeSpacePanelInteraction({
    spaceSlug: input.slug,
    authToken: authToken as string,
  });
  if (!interactionAuth.authorized) {
    throw new Error(interactionAuth.message);
  }

  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const result = await updateSpaceBySlug(input, { db });

  revalidatePath(`/[lang]/dho/${input.slug}`, 'layout');

  return result;
}
