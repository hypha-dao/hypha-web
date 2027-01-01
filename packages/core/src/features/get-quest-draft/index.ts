import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { getSpaceQuestDraftForViewer } from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import {
  presentQuestDraftDetail,
  type QuestDraftDetail,
} from '../quest-draft-present';

const getSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    draftId: z.number().int().positive(),
  })
  .strict();

export type GetQuestDraftInput = z.input<typeof getSchema>;

/**
 * Feature function "get quest draft": one draft of one space, as the person may see it (the
 * author, or an invited lead or member). People are named by the `handle` that
 * `hypha_list_members` gives, never by person id. Helper chat messages are not returned.
 * Nothing is written.
 */
export async function getQuestDraft(
  input: GetQuestDraftInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: QuestDraftDetail } | Failure> {
  try {
    const parsed = getSchema.safeParse(input);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      return failure(
        'invalid_input',
        field === 'draftId'
          ? 'The draft id is required.'
          : 'The space slug is required.',
      );
    }
    if (ctx.actor.kind !== 'user') {
      return failure('unauthenticated', 'This needs a signed-in user.');
    }
    const personId = ctx.actor.person.id;

    const host = await findSpaceHostFieldsBySlug(ctx, {
      slug: parsed.data.spaceSlug,
    });
    if (!host) return failure('not_found', 'Space not found');

    const decision = await decideSpaceAccess(host, ctx);
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const record = await getSpaceQuestDraftForViewer(ctx, {
      spaceSlug: host.slug,
      draftId: parsed.data.draftId,
      viewerPersonId: personId,
    });
    if (!record) return failure('not_found', 'Draft not found');

    return {
      ok: true,
      data: await presentQuestDraftDetail(ctx, {
        spaceSlug: host.slug,
        authorPersonId: record.authorPersonId,
        authorName: record.authorName,
        viewerPersonId: personId,
        id: record.id,
        uid: record.uid,
        updatedAt: record.updatedAt,
        draft: record.payload.draft,
      }),
    };
  } catch (error) {
    console.error('[features] get quest draft failed', error);
    return failure(
      'access_check_failed',
      'The quest draft could not be read right now.',
    );
  }
}

export type { QuestDraftDetail };
