'use server';

// TODO: #602 Define RLS Policies for Spaces Table
import { createSpace, updateSpaceBySlug } from './mutations';
import { CreateSpaceInput, UpdateSpaceBySlugInput } from '../types';
import { schemaUpdateSpaceBySlug } from '../validation';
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
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const { slug } = data;
  const createdSpace = await createSpace(data, { db });
  revalidatePath(`/[lang]/dho/${slug}`, 'layout');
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
