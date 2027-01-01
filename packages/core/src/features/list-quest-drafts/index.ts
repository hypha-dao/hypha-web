import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { listSpaceQuestDraftsForViewer } from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import type { QuestDraftListItem } from '../quest-draft-present';

const listSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
  })
  .strict();

export type ListQuestDraftsInput = z.input<typeof listSchema>;

export type ListQuestDraftsData = {
  items: QuestDraftListItem[];
  asOf: string;
};

/**
 * Feature function "list quest drafts": the drafts of one space that this person may see
 * (the ones they wrote, and the ones they were invited onto as lead or member). Drafts live
 * in their own table and are never listed as quests. Nothing is written.
 */
export async function listQuestDrafts(
  input: ListQuestDraftsInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListQuestDraftsData } | Failure> {
  try {
    const parsed = listSchema.safeParse(input);
    if (!parsed.success) {
      return failure('invalid_input', 'The space slug is required.');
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

    const rows = await listSpaceQuestDraftsForViewer(ctx, {
      spaceSlug: host.slug,
      viewerPersonId: personId,
    });
    if (!rows) return failure('not_found', 'Space not found');

    return {
      ok: true,
      data: {
        items: rows.map((row) => ({
          id: row.id,
          uid: row.uid,
          spaceSlug: host.slug,
          title: row.name,
          updatedAt: row.updatedAt,
          authorName: row.authorName,
          viewer: { isAuthor: row.authorPersonId === personId },
        })),
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list quest drafts failed', error);
    return failure(
      'access_check_failed',
      'Quest drafts could not be listed right now.',
    );
  }
}
