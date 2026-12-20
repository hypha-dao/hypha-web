import 'server-only';

import { buildPaginatedResponse } from '../../common/pagination';
import type { PaginationMetadata } from '../../common/types';
import {
  listProposals,
  type ListProposalsInput,
  type ProposalListItem,
} from '../../features/list-proposals';
import { DOCUMENT_INCLUDE_BLOCKS, parseInclude } from '../include';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';
import {
  badInclude,
  badInput,
  badLimits,
  pageOf,
  type V2BadRequest,
} from './request';
import { readOwnOrShared } from './shared';

const STATES = ['proposal', 'agreement', 'both'] as const;
type DocumentState = (typeof STATES)[number];

export type DocumentsListQuery = {
  spaceSlug: string;
  page?: number;
  pageSize?: number;
  /** `proposal`, `agreement` or `both` (default). */
  state?: string | null;
  searchTerm?: string;
  /** Direction of `createdAt`; default `desc`. */
  direction?: string | null;
  include?: string | null;
};

export type DocumentsListV2 = {
  /** The feature's proposals and agreements; `?include=tally` adds the tally block. */
  data: ProposalListItem[];
  pagination: PaginationMetadata;
  asOf: string;
  asOfBlock: number | null;
};

/**
 * API presentation of the "list proposals" feature function: the proposals and agreements of one
 * space the caller may see, always paged (default 20, at most 100).
 */
export async function buildDocumentsListV2(
  query: DocumentsListQuery,
  caller: V2Caller,
  channelId: string,
): Promise<{ ok: true; body: DocumentsListV2 } | V2BadRequest | V2Failure> {
  const include = parseInclude(query.include, DOCUMENT_INCLUDE_BLOCKS);
  if (!include.ok) return badInclude(include.unknown, include.allowed);
  const state = query.state ?? undefined;
  if (state !== undefined && !STATES.includes(state as DocumentState))
    return badInput(`state must be one of: ${STATES.join(', ')}.`);
  const direction = query.direction ?? undefined;
  if (direction !== undefined && direction !== 'asc' && direction !== 'desc')
    return badInput('direction must be asc or desc.');
  const limits = badLimits(query);
  if (limits) return limits;

  const { page, pageSize } = pageOf(query);
  const input: ListProposalsInput = {
    spaceSlug: query.spaceSlug,
    state: state as DocumentState | undefined,
    searchTerm: query.searchTerm,
    direction,
    paging: { offset: (page - 1) * pageSize, limit: pageSize },
    with: { tally: include.blocks.has('tally') },
  };
  const r = await readOwnOrShared(
    query.spaceSlug,
    { actor: caller, channelId },
    {
      own: (ctx) => listProposals(input, ctx),
      shared: (ctx) => listProposals(input, ctx),
    },
  );
  if (!r.ok) return toV2Failure(r);
  const { items, total, asOf, asOfBlock } = r.data;
  return {
    ok: true,
    body: {
      ...buildPaginatedResponse(items, total, page, pageSize),
      asOf,
      asOfBlock,
    },
  };
}
