import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import {
  saveSpaceContextSectionDraft,
  setSpaceContextSectionRemovalSuggested,
} from '../../data-access/space-context';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  compassEditRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { compassWriteFailure } from '../compass-write';
import { COMPASS_WRITE_SCOPE } from '../create-compass-section/scope';
import {
  presentCompassSection,
  type CompassSectionItem,
} from '../list-compass-sections';
import { spaceContextSectionKeySchema } from '../../space-context/validation';
import type { SpaceContextSectionRecord } from '../../space-context/types';

const MARKDOWN_MAX = 80_000;

const updateSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    sectionKey: spaceContextSectionKeySchema,
    markdown: z.string().max(MARKDOWN_MAX).optional(),
    pendingChange: z.enum(['remove']).nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.markdown !== undefined || value.pendingChange !== undefined,
    { message: 'empty' },
  );

export type UpdateCompassSectionInput = z.input<typeof updateSchema>;

export type UpdatedCompassSection = CompassSectionItem & {
  spaceId: number;
  spaceSlug: string;
  fields: ('markdown' | 'pendingChange')[];
};

export type UpdateCompassSectionDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "edit a Compass section" for a person acting through an AI client: write the
 * working draft and/or suggest removing the section from the official Compass (or withdraw that
 * suggestion). The same membership rule as the Compass UI. A section on voting cannot be edited.
 * Only the given fields change.
 */
export async function updateCompassSection(
  input: UpdateCompassSectionInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: UpdateCompassSectionDeps,
): Promise<{ ok: true; data: UpdatedCompassSection } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field =
      issue?.code === 'custom' ? 'empty' : String(issue?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'empty'
        ? 'Give at least one field to change.'
        : field === 'markdown'
        ? 'The draft is too long.'
        : field === 'sectionKey'
        ? 'Unknown section.'
        : 'Invalid input.',
      { field },
    );
  }
  const { spaceSlug, sectionKey, markdown, pendingChange } = parsed.data;
  const fields: ('markdown' | 'pendingChange')[] = [];
  if (markdown !== undefined) fields.push('markdown');
  if (pendingChange !== undefined) fields.push('pendingChange');

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: COMPASS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const slot = await rateLimiter.take(
    compassEditRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many Compass writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  let section: SpaceContextSectionRecord | null = null;

  if (markdown !== undefined) {
    const saved = await saveSpaceContextSectionDraft(ctx, {
      spaceSlug,
      sectionKey,
      markdown,
      personId: who.personId,
    });
    if (!saved.ok) return compassWriteFailure(saved.error);
    section = saved.section;
  }

  if (pendingChange !== undefined) {
    const suggested = await setSpaceContextSectionRemovalSuggested(ctx, {
      spaceSlug,
      sectionKey,
      suggested: pendingChange === 'remove',
      personId: who.personId,
    });
    if (!suggested.ok) return compassWriteFailure(suggested.error);
    section = suggested.section;
  }

  if (!section) return failure('not_found', 'Not found');

  return {
    ok: true,
    data: {
      ...presentCompassSection(section),
      spaceId: space.id,
      spaceSlug: space.slug,
      fields,
    },
  };
}
