'use server';

// TODO: #602 Define RLS Policies for Spaces Table
import {
  createSpace,
  deleteSpaceBySlug,
  updateSpaceById,
  updateSpaceBySlug,
  updateSpaceConfigurationById,
} from './mutations';
import {
  CreateSpaceInput,
  DeleteSpaceBySlugInput,
  UpdateSpaceByIdInput,
  UpdateSpaceBySlugInput,
} from '../types';
import { authorizeSpacePanelInteraction } from './authorize-space-panel-interaction';
import { findSpaceById } from './queries';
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
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const result = await updateSpaceBySlug(data, { db });

  const { slug } = data;
  revalidatePath(`/[lang]/dho/${slug}`, 'layout');

  return result;
}

export async function updateSpaceByIdAction(
  data: UpdateSpaceByIdInput,
  { authToken }: { authToken?: string },
) {
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const { originalSpace, updatedSpace } = await updateSpaceById(data, { db });

  const { slug: originalSlug } = originalSpace;
  revalidatePath(`/[lang]/dho/${originalSlug}`, 'layout');
  const { slug: updatedSlug } = updatedSpace;
  if (originalSlug !== updatedSlug) {
    revalidatePath(`/[lang]/dho/${updatedSlug}`, 'layout');
  }

  return updatedSpace;
}

export async function updateSpaceConfigurationByIdAction(
  data: UpdateSpaceByIdInput,
  { authToken }: { authToken?: string },
) {
  if (!authToken) {
    throw new Error('authToken is required to update space configuration');
  }

  const space = await findSpaceById({ id: data.id }, { db });
  if (!space) {
    throw new Error('Space not found');
  }

  const interactionAuth = await authorizeSpacePanelInteraction({
    spaceSlug: space.slug,
    authToken,
  });
  if (!interactionAuth.authorized) {
    throw new Error(interactionAuth.message);
  }

  // TODO: #602 switch to getDb({ authToken }) once spaces RLS policies exist.
  const { originalSpace, updatedSpace } = await updateSpaceConfigurationById(
    data,
    { db },
  );

  const { slug: originalSlug } = originalSpace;
  revalidatePath(`/[lang]/dho/${originalSlug}`, 'layout');
  const { slug: updatedSlug } = updatedSpace;
  if (originalSlug !== updatedSlug) {
    revalidatePath(`/[lang]/dho/${updatedSlug}`, 'layout');
  }

  return updatedSpace;
}

export async function deleteSpaceBySlugAction(
  { slug }: DeleteSpaceBySlugInput,
  { authToken }: { authToken?: string },
) {
  await requireSignedInPerson(authToken, { db });
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  return deleteSpaceBySlug({ slug }, { db });
}
