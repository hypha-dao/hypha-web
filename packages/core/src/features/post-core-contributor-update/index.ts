import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  listSpaceCoreContributors,
  storeCoreContributorUpdate,
} from '../../data-access/core-contributors';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  coreContributorUpdateRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { CORE_CONTRIBUTORS_WRITE_SCOPE } from './scope';

export { CORE_CONTRIBUTORS_WRITE_SCOPE };

/**
 * An activity post: the same limits as a quest update (text, links). Links must be
 * plain web links (`http` or `https`), since the person reads them in Hypha and in
 * their AI app.
 */
const postCoreContributorUpdateSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(2000),
  links: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120),
        url: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .refine((value) => {
            try {
              const url = new URL(value);
              return url.protocol === 'https:' || url.protocol === 'http:';
            } catch {
              return false;
            }
          }),
      }),
    )
    .max(8)
    .optional(),
});

export type PostCoreContributorUpdateInput = z.input<
  typeof postCoreContributorUpdateSchema
>;

export type PostedCoreContributorUpdate = {
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  /** For the audit line only; not shown to a client. */
  personId: number;
  spaceSlug: string;
  handle: string;
  duplicate: boolean;
};

export type PostCoreContributorUpdateDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  text: 'The update text must be 1 to 2000 characters.',
  links:
    'At most 8 links, each with a label of 1 to 120 characters and an http or https address.',
};

function displayName(person: {
  name?: string;
  surname?: string;
  nickname?: string;
}): string | null {
  const full = [person.name, person.surname]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return full || person.nickname?.trim() || null;
}

/**
 * Feature function "post a core contributor update" for a person acting through
 * an AI client. In order: validate, find the space, apply the write rule (scope,
 * grant, visibility, on-chain member or delegate), confirm the caller holds an
 * active core contributor role in that space, take one write from the person's
 * budget, then store. The post is attributed to the caller only; nobody can post
 * on someone else's behalf. The post cannot be edited or removed. Nobody is
 * notified. The same text within 10 minutes returns the existing post.
 */
export async function postCoreContributorUpdate(
  input: PostCoreContributorUpdateInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: PostCoreContributorUpdateDeps,
): Promise<{ ok: true; data: PostedCoreContributorUpdate } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;
  if (ctx.actor.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = ctx.actor.person;

  const parsed = postCoreContributorUpdateSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.');
  }
  const { spaceSlug, text, links } = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: CORE_CONTRIBUTORS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const overview = await listSpaceCoreContributors(ctx, {
    spaceSlug: space.slug,
  });
  if (!overview) return failure('not_found', 'Space not found');
  const ownRoles = overview.contributors.filter(
    (row) => row.person.id === personId,
  );
  if (ownRoles.length === 0) {
    return failure(
      'forbidden',
      'Only a core contributor can post to their own activity.',
      { field: 'role' },
    );
  }
  const holdsRole = ownRoles.some((row) => row.status === 'active');
  if (!holdsRole) {
    return failure(
      'forbidden',
      'Only a core contributor who currently holds the role can post.',
      { field: 'role' },
    );
  }
  const handle = ownRoles[0]!.person.slug;

  const slot = await rateLimiter.take(
    coreContributorUpdateRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure(
      'rate_limited',
      'Too many core contributor updates posted.',
      {
        retryAfterSeconds: slot.retryAfterSeconds,
      },
    );
  }

  const posted = await storeCoreContributorUpdate(ctx, {
    spaceId: space.id,
    personId,
    text,
    links: (links ?? []).map((link) => ({
      label: link.label,
      url: link.url,
    })),
    actor: {
      id: personId,
      name: displayName(person) || handle,
      avatarUrl: person.avatarUrl ?? null,
    },
  });
  return {
    ok: true,
    data: {
      spaceId: space.id,
      personId,
      spaceSlug: space.slug,
      handle,
      duplicate: posted.duplicate,
    },
  };
}
