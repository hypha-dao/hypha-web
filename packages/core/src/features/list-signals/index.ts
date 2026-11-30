import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  countSignals,
  readSignalWorkflowConfig,
  selectSignalsPage,
  selectTopSignalTags,
  summariseSignals,
} from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import { COHERENCE_PRIORITIES } from '../../coherence/coherence-priorities';
import { COHERENCE_TYPES } from '../../coherence/coherence-types';
import type {
  SignalFilter,
  SignalOrder,
  SignalWorkflowView,
} from '../../coherence/server/list-signals-queries';
import {
  resolveDefaultBoard,
  type SignalWorkflowConfig,
} from '../../coherence/signal-workflow';
import { buildSignalItems, type SignalItem } from './signal-items';

export type { SignalItem } from './signal-items';

export type ListSignalsInput = {
  spaceSlug: string;
  /** Match on title and description. */
  query?: string;
  type?: (typeof COHERENCE_TYPES)[number];
  priority?: (typeof COHERENCE_PRIORITIES)[number];
  /** A signal matches when it carries any of these tags. */
  tags?: string[];
  /** The board slug (first-class again since #2764). */
  board?: string;
  createdByMe?: boolean;
  /** Only signals the caller has not voted on, in either direction. */
  notVotedByMe?: boolean;
  /** Only signals whose up voters minus down voters is at least this. */
  minVoters?: number;
  includeArchived?: boolean;
  /** Only signals whose stored `updated_at` is at or after this instant. */
  updatedSince?: Date;
  /** Default `mostrecent` (by creation). */
  order?: SignalOrder;
  /** For the `relevance` order: how far back the caller's own activity is read for their tags. */
  relevanceLookbackDays?: number;
  paging: { offset: number; limit: number };
  /** How much description text to read. */
  description?: 'none' | 'excerpt' | 'full';
  /** Default true. Counts over the whole filtered set. */
  withSummary?: boolean;
  /** The task-like group (legacy): filters on fields from when signals doubled as tasks. */
  legacy?: {
    status?: string;
    /** Kept for existing clients; `board` above is the same filter. */
    board?: string;
    assignedToMe?: boolean;
    overdue?: boolean;
  };
};

export type SignalsSummary = {
  total: number;
  byType: Record<string, number>;
  byPriority: Record<string, number>;
  topTags: { tag: string; count: number }[];
  /** Counts by board, with each board's name in the space's settings. */
  byBoard: { board: string; name: string | null; count: number }[];
  /** Counts of the task-like fields, kept apart on purpose. */
  legacy: {
    byStatus: {
      status: string;
      name: string | null;
      category: string | null;
      count: number;
    }[];
    byBoard: { board: string; name: string | null; count: number }[];
    overdue: number;
    unassigned: number;
  };
};

export type ListSignalsData = {
  items: SignalItem[];
  /** All the signals the caller may see in this space that match the filters, before paging. */
  total: number;
  summary: SignalsSummary | null;
  asOf: string;
};

const EXCERPT_READ_CHARS = 1_200;
const TOP_TAGS = 10;

export function signalWorkflowView(
  config: SignalWorkflowConfig,
): SignalWorkflowView {
  return {
    boardSlugs: config.boards
      .filter((board) => !board.archived)
      .map((board) => board.slug),
    defaultBoard: resolveDefaultBoard(config),
  };
}

/**
 * Feature function "list signals": the signals of one space. A signal enters a space and
 * signifies something; it commits nobody (K92). The access policy runs first on the light
 * host lookup; every query then carries that one space id, so a row of another space (a
 * network-shared signal included) cannot come back. Filtering, ordering, paging and the
 * summary happen in the database, and the summary runs over the whole filtered set, after
 * the policy and before paging. Any failed read fails the call: there is no partial result.
 */
export async function listSignals(
  input: ListSignalsInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListSignalsData } | Failure> {
  try {
    const host = await findSpaceHostFieldsBySlug(ctx, {
      slug: input.spaceSlug,
    });
    if (!host) return failure('not_found', 'Space not found');

    const decision = await decideSpaceAccess(host, ctx);
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const caller = ctx.actor;
    const personId = caller.kind === 'user' ? caller.person.id : null;
    const order = input.order ?? 'mostrecent';
    if (
      (input.createdByMe ||
        input.notVotedByMe ||
        input.legacy?.assignedToMe ||
        order === 'relevance') &&
      personId === null
    ) {
      return failure('unauthenticated', 'This needs a signed-in user.');
    }

    const config = await readSignalWorkflowConfig(ctx, { spaceId: host.id });
    const workflow = signalWorkflowView(config);
    const categoryOf = new Map(
      config.statuses.map((status) => [status.slug, status.category]),
    );
    const statusName = new Map(
      config.statuses.map((status) => [status.slug, status.name]),
    );
    const boardName = new Map(
      config.boards.map((board) => [board.slug, board.name]),
    );

    const board = input.board ?? input.legacy?.board;
    const filter: SignalFilter = {
      spaceId: host.id,
      query: input.query,
      type: input.type,
      priority: input.priority,
      tags: input.tags,
      createdByPersonId: input.createdByMe ? personId ?? undefined : undefined,
      notVotedByPersonId: input.notVotedByMe
        ? personId ?? undefined
        : undefined,
      minVoters: input.minVoters,
      includeArchived: input.includeArchived ?? false,
      updatedSince: input.updatedSince,
      legacy:
        input.legacy || board
          ? {
              status: input.legacy?.status,
              board,
              assignedToPersonId: input.legacy?.assignedToMe
                ? personId ?? undefined
                : undefined,
              overdue: input.legacy?.overdue,
            }
          : undefined,
    };

    const mode = input.description ?? 'excerpt';
    const limit = Math.min(Math.max(Math.trunc(input.paging.limit), 1), 100);
    const offset = Math.max(Math.trunc(input.paging.offset), 0);
    const wantsSummary = input.withSummary !== false;

    const [rows, counts, topTags] = await Promise.all([
      selectSignalsPage(ctx, {
        filter,
        workflow,
        order,
        relevance:
          order === 'relevance' && personId !== null
            ? { personId, lookbackDays: input.relevanceLookbackDays }
            : undefined,
        offset,
        limit,
        descriptionChars:
          mode === 'none' ? null : mode === 'full' ? 'all' : EXCERPT_READ_CHARS,
      }),
      wantsSummary
        ? summariseSignals(ctx, filter, workflow)
        : countSignals(ctx, filter, workflow),
      wantsSummary
        ? selectTopSignalTags(ctx, filter, workflow, TOP_TAGS)
        : Promise.resolve([]),
    ]);

    const total = typeof counts === 'number' ? counts : counts.total;
    const items = await buildSignalItems(ctx, rows, personId, config);

    let summary: SignalsSummary | null = null;
    if (typeof counts !== 'number') {
      const byBoard = [...counts.byBoard.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([slug, count]) => ({
          board: slug,
          name: boardName.get(slug) ?? null,
          count,
        }));
      summary = {
        total: counts.total,
        byType: Object.fromEntries(
          COHERENCE_TYPES.map((type) => [type, counts.byType.get(type) ?? 0]),
        ),
        byPriority: Object.fromEntries(
          COHERENCE_PRIORITIES.map((priority) => [
            priority,
            counts.byPriority.get(priority) ?? 0,
          ]),
        ),
        topTags,
        byBoard,
        legacy: {
          byStatus: [...counts.byStatus.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([status, count]) => ({
              status,
              name: statusName.get(status) ?? null,
              category: categoryOf.get(status) ?? null,
              count,
            })),
          byBoard,
          overdue: counts.overdue,
          unassigned: counts.unassigned,
        },
      };
    }

    return {
      ok: true,
      data: {
        items,
        total,
        summary,
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list signals failed', error);
    return failure(
      'access_check_failed',
      'Signals could not be listed right now.',
    );
  }
}
