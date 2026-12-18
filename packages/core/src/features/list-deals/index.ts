import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import {
  findDealsBySpaceId,
  readPipelineConfig,
} from '../../data-access/pipeline';
import { failure, type Failure } from '../../access/failure';
import { DEAL_PRIORITIES, DEAL_STATUSES } from '../../pipeline/constants';
import type { DealFilters } from '../../pipeline/types';
import { resolveHandlesToPeople } from '../mention-people';
import { firstFieldError, pipelineSlugSchema } from '../pipeline-fields';
import {
  peopleForDeals,
  presentDeal,
  type PresentedDeal,
} from '../pipeline-present';
import {
  requirePipelineSpace,
  type PipelineAccessDeps,
} from '../pipeline-access';

const PAGE_MAX = 50;

const listSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    q: z.string().trim().max(200).optional(),
    track: z
      .union([pipelineSlugSchema, z.array(pipelineSlugSchema)])
      .optional(),
    stage: z
      .union([pipelineSlugSchema, z.array(pipelineSlugSchema)])
      .optional(),
    status: z
      .union([z.enum(DEAL_STATUSES), z.array(z.enum(DEAL_STATUSES))])
      .optional(),
    priority: z
      .union([z.enum(DEAL_PRIORITIES), z.array(z.enum(DEAL_PRIORITIES))])
      .optional(),
    region: z
      .union([
        z.string().trim().min(1).max(80),
        z.array(z.string().trim().min(1).max(80)),
      ])
      .optional(),
    country: z
      .union([
        z.string().trim().length(2),
        z.array(z.string().trim().length(2)),
      ])
      .optional(),
    tag: z.string().trim().min(1).max(50).optional(),
    hasDeadline: z.boolean().optional(),
    mine: z.boolean().optional(),
    owner: z.string().trim().min(1).max(120).optional(),
    accountManager: z.string().trim().min(1).max(120).optional(),
    paging: z
      .object({
        offset: z.number().int().min(0).max(1_000_000),
        limit: z.number().int().min(1).max(PAGE_MAX),
      })
      .optional(),
  })
  .strict();

export type ListDealsInput = z.input<typeof listSchema>;

export type ListDealsData = {
  spaceSlug: string;
  items: PresentedDeal[];
  total: number;
  asOf: string;
};

export type ListDealsDeps = PipelineAccessDeps;

/**
 * Feature function "list Pipeline opportunities" of a space. Pipeline must be on; the caller
 * must be a member or a delegate. No person ids, room ids or contact emails.
 */
export async function listDeals(
  input: ListDealsInput,
  ctx: ReadCtx,
  deps: ListDealsDeps = {},
): Promise<{ ok: true; data: ListDealsData } | Failure> {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) {
    return failure('invalid_input', 'Invalid input.', {
      field: firstFieldError(parsed.error),
    });
  }
  const data = parsed.data;
  const loaded = await requirePipelineSpace(ctx, data.spaceSlug, deps);
  if (!loaded.ok) return loaded;
  const { space } = loaded;

  if (data.mine && data.owner) {
    return failure('invalid_input', 'Use `mine` or `owner`, not both.', {
      field: 'owner',
    });
  }

  let ownerId: number | undefined;
  if (data.mine) {
    if (ctx.actor.kind !== 'user') {
      return failure('unauthenticated', 'A verified user is required.');
    }
    ownerId = ctx.actor.person.id;
  } else if (data.owner) {
    const resolved = await resolveHandlesToPeople(ctx, {
      web3SpaceId:
        typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null,
      slugs: [data.owner],
      field: 'owner',
    });
    if (!resolved.ok) return resolved;
    ownerId = resolved.people[0]?.id;
  }

  let accountManagerId: number | undefined;
  if (data.accountManager) {
    const resolved = await resolveHandlesToPeople(ctx, {
      web3SpaceId:
        typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null,
      slugs: [data.accountManager],
      field: 'accountManager',
    });
    if (!resolved.ok) return resolved;
    accountManagerId = resolved.people[0]?.id;
  }

  const country = data.country
    ? Array.isArray(data.country)
      ? data.country.map((code) => code.toUpperCase())
      : data.country.toUpperCase()
    : undefined;

  const filters: DealFilters = {
    q: data.q,
    swimlane: data.track,
    pipelineStatus: data.stage,
    status: data.status,
    priority: data.priority,
    region: data.region,
    country,
    tag: data.tag,
    hasDeadline: data.hasDeadline,
    ownerId,
    accountManagerId,
  };

  const deals = await findDealsBySpaceId(ctx, {
    spaceId: space.id,
    filters,
  });
  const config = await readPipelineConfig(ctx, { spaceId: space.id });
  const people = await peopleForDeals(ctx, deals);
  const offset = data.paging?.offset ?? 0;
  const limit = data.paging?.limit ?? 20;
  const page = deals.slice(offset, offset + limit);

  return {
    ok: true,
    data: {
      spaceSlug: space.slug,
      items: page.map((deal) => presentDeal(deal, space.slug, config, people)),
      total: deals.length,
      asOf: new Date().toISOString(),
    },
  };
}
