import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { suggestSpaceContextSection } from '../../data-access/space-context';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  compassCreateRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { compassWriteFailure } from '../compass-write';
import {
  presentCompassSection,
  type CompassSectionItem,
} from '../list-compass-sections';
import { SPACE_CONTEXT_SECTION_TITLE_MAX } from '../../space-context/constants';
import { spaceContextSectionKeySchema } from '../../space-context/validation';
import { COMPASS_WRITE_SCOPE } from './scope';

export { COMPASS_WRITE_SCOPE };

const MARKDOWN_MAX = 80_000;

const createSchema = z.union([
  z
    .object({
      spaceSlug: z.string().trim().min(1).max(120),
      title: z.string().trim().min(1).max(SPACE_CONTEXT_SECTION_TITLE_MAX),
      markdown: z.string().max(MARKDOWN_MAX).optional(),
    })
    .strict(),
  z
    .object({
      spaceSlug: z.string().trim().min(1).max(120),
      restoreSectionKey: spaceContextSectionKeySchema,
    })
    .strict(),
]);

export type CreateCompassSectionInput = z.input<typeof createSchema>;

export type CreatedCompassSection = CompassSectionItem & {
  spaceId: number;
  spaceSlug: string;
};

export type CreateCompassSectionDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "add a Compass section" for a person acting through an AI client: suggest a
 * new section, or restore one a passed proposal removed. The same membership rule as the Compass
 * UI (`authorizeContextWrite`): a member of the space, with `compass:write`. A suggestion is a
 * draft; it joins the official Compass when its proposal passes in Hypha.
 */
export async function createCompassSection(
  input: CreateCompassSectionInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: CreateCompassSectionDeps,
): Promise<{ ok: true; data: CreatedCompassSection } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'title'
        ? 'The title must be 1 to 80 characters.'
        : field === 'markdown'
        ? 'The draft is too long.'
        : field === 'restoreSectionKey'
        ? 'Unknown section.'
        : 'Invalid input.',
      { field },
    );
  }
  const { spaceSlug } = parsed.data;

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
    compassCreateRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many Compass writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const result =
    'restoreSectionKey' in parsed.data
      ? await suggestSpaceContextSection(ctx, {
          spaceSlug,
          restoreSectionKey: parsed.data.restoreSectionKey,
          personId: who.personId,
        })
      : await suggestSpaceContextSection(ctx, {
          spaceSlug,
          title: parsed.data.title,
          markdown: parsed.data.markdown,
          personId: who.personId,
        });
  if (!result.ok) return compassWriteFailure(result.error);

  return {
    ok: true,
    data: {
      ...presentCompassSection(result.section),
      spaceId: space.id,
      spaceSlug: space.slug,
    },
  };
}
