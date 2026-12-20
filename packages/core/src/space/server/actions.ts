'use server';

// TODO: #602 Define RLS Policies for Spaces Table
import { updateSpaceBySlug } from './mutations';
import { createVerifiedSpace } from './create-verified-space';
import {
  isSpaceIdentityConflictError,
  isSpaceIdentityRefusedError,
  isSpaceIdentityUnavailableError,
} from './space-identity-errors';
import type { CreateSpaceActionResult } from '../space-identity-codes';
import { CreateSpaceInput, UpdateSpaceBySlugInput } from '../types';
import { schemaCreateSpaceInput, schemaUpdateSpaceBySlug } from '../validation';
import { authorizeSpacePanelInteraction } from './authorize-space-panel-interaction';
import {
  checkRoomLink,
  roomLinkRefusal,
} from '../../matrix/server/room-access';
import { requireSignedInPerson } from '../../people/server/require-signed-in-person';
// TODO: #602 Define RLS Policies for Spaces Table
import { db } from '@hypha-platform/storage-postgres';
import { revalidatePath } from 'next/cache';

/**
 * Creates a Space after its on-chain id and address are verified. An identity check that does
 * not pass is returned as `{ ok: false, code }` so the client can tell a retryable outcome from
 * a refusal; a missing session or an invalid input still throws.
 */
export async function createSpaceAction(
  data: CreateSpaceInput,
  { authToken }: { authToken?: string },
): Promise<
  CreateSpaceActionResult<Awaited<ReturnType<typeof createVerifiedSpace>>>
> {
  await requireSignedInPerson(authToken, { db });
  const input = schemaCreateSpaceInput.parse(data);
  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  try {
    const createdSpace = await createVerifiedSpace(input, {
      db,
      authToken: authToken as string,
    });
    revalidatePath(`/[lang]/dho/${input.slug}`, 'layout');
    return { ok: true, space: createdSpace };
  } catch (error) {
    if (
      isSpaceIdentityRefusedError(error) ||
      isSpaceIdentityConflictError(error) ||
      isSpaceIdentityUnavailableError(error)
    ) {
      return { ok: false, code: error.code, message: error.message };
    }
    throw error;
  }
}

export async function updateSpaceBySlugAction(
  data: UpdateSpaceBySlugInput,
  { authToken }: { authToken?: string },
) {
  const person = await requireSignedInPerson(authToken, { db });

  const input = schemaUpdateSpaceBySlug.parse(data);

  const interactionAuth = await authorizeSpacePanelInteraction({
    spaceSlug: input.slug,
    authToken: authToken as string,
  });
  if (!interactionAuth.authorized) {
    throw new Error(interactionAuth.message);
  }

  const roomRefusal = input.chatRoomId
    ? roomLinkRefusal(
        await checkRoomLink(
          {
            roomId: input.chatRoomId,
            owner: { kind: 'space', slug: input.slug },
            personId: person.id,
          },
          { db },
        ),
      )
    : null;
  if (roomRefusal) throw new Error(roomRefusal);

  // TODO: #602 Define RLS Policies for Spaces Table
  // const db = getDb({ authToken });
  const result = await updateSpaceBySlug(input, { db });

  revalidatePath(`/[lang]/dho/${input.slug}`, 'layout');

  return result;
}
