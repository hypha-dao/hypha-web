import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  selectPersonDisplayNames,
  selectSignalUpvotes,
  selectTokenSymbolsByAddress,
} from '../../data-access/signals';
import type { COHERENCE_PRIORITIES } from '../../coherence/coherence-priorities';
import type { COHERENCE_TYPES } from '../../coherence/coherence-types';
import type { SignalRow } from '../../coherence/server/list-signals-queries';
import {
  normalizeAssigneeIds,
  type SignalWorkflowConfig,
} from '../../coherence/signal-workflow';
import { parseCapitalKeys, type CapitalKey } from '../../network/capitals';
import { originViewFromColumns, type OriginView } from '../../origin';

export type SignalItem = {
  slug: string;
  title: string;
  /** As written (a prefix when the mode is `excerpt`), or `null` in mode `none`. */
  description: string | null;
  type: (typeof COHERENCE_TYPES)[number];
  priority: (typeof COHERENCE_PRIORITIES)[number];
  tags: string[];
  /** The board the signal is grouped under, with its name in the space's settings. */
  board: { slug: string; name: string | null };
  createdAt: Date;
  updatedAt: Date;
  archived: boolean;
  messageCount: number;
  capitals: CapitalKey[];
  /** Amounts that name the ask or resource. They move no funds. */
  indicativePayouts: { amount: string; tokenSymbol: string | null }[];
  upvotes: {
    upCount: number;
    downCount: number;
    /** Up voters minus down voters: every person counts once. */
    netVoterCount: number;
    /** Net raw voting power (up minus down), as stored. */
    totalVotingPower: string;
    votingPowerDecimals: number;
  };
  viewer: {
    isCreator: boolean;
    vote: 'up' | 'down' | null;
    /** The raw voting power of the viewer's own vote as stored at vote time, or `null`. */
    votingPower: string | null;
  };
  /** Display name only: never an address or a person id. */
  creatorName: string | null;
  /**
   * Which path created the signal (#2724): the kind and the client's self-declared name, never
   * the client id. `unknown` for signals written before origin was recorded.
   */
  origin: OriginView;
  /**
   * Why the signal needs the viewer's response (#2864): for now only `mentioned`, a chat mention
   * in its discussion not answered yet (no reply, reaction or vote since). `null` when it needs
   * none, or when the call did not read attention (only the `relevance` order and the
   * `needsMyResponse` filter do). A list, so later reasons need no new shape.
   */
  attention: { reasons: 'mentioned'[] } | null;
  /** From when signals doubled as tasks; kept for the migration period. */
  taskFields: {
    status: string;
    statusCategory: string | null;
    board: string;
    assignees: string[];
    dueAt: Date | null;
    /** `dueAt` is before now (a strict instant). */
    overdue: boolean;
  };
};

function asTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

function asPayouts(value: unknown): { amount: string; token: string }[] {
  if (!Array.isArray(value)) return [];
  const rows: { amount: string; token: string }[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const amount = String((row as { amount?: unknown }).amount ?? '').trim();
    const token = String((row as { token?: unknown }).token ?? '').trim();
    if (amount && token) rows.push({ amount, token });
  }
  return rows;
}

function attentionOf(row: SignalRow): SignalItem['attention'] {
  return row.attentionMentioned ? { reasons: ['mentioned'] } : null;
}

/**
 * Turns signal rows (already read for one checked space) into feature items: vote totals and the
 * viewer's own vote, the assignees' display names and the token symbols, each read by the ids of
 * these rows only. No person id, address or avatar leaves this function.
 */
export async function buildSignalItems(
  ctx: ReadCtx,
  rows: SignalRow[],
  personId: number | null,
  config: SignalWorkflowConfig,
): Promise<SignalItem[]> {
  const categoryOf = new Map(
    config.statuses.map((status) => [status.slug, status.category]),
  );
  const boardName = new Map(
    config.boards.map((board) => [board.slug, board.name]),
  );
  const assigneeIds = new Map<number, number[]>();
  const payoutsByRow = new Map<number, { amount: string; token: string }[]>();
  for (const row of rows) {
    assigneeIds.set(row.id, normalizeAssigneeIds(row.assigneeIds));
    payoutsByRow.set(row.id, asPayouts(row.indicativePayouts));
  }
  const allAssignees = [...new Set([...assigneeIds.values()].flat())];
  const allTokens = [
    ...new Set([...payoutsByRow.values()].flat().map((p) => p.token)),
  ];
  const [upvotes, names, symbols] = await Promise.all([
    selectSignalUpvotes(
      ctx,
      rows.map((row) => row.id),
      personId,
    ),
    selectPersonDisplayNames(ctx, allAssignees),
    selectTokenSymbolsByAddress(ctx, allTokens),
  ]);

  return rows.map((row): SignalItem => {
    const vote = upvotes.get(row.id);
    const upCount = vote?.upCount ?? 0;
    const downCount = vote?.downCount ?? 0;
    return {
      slug: row.slug,
      title: row.title,
      description: row.description,
      type: row.type as SignalItem['type'],
      priority: row.priority as SignalItem['priority'],
      tags: asTags(row.tags),
      board: { slug: row.board, name: boardName.get(row.board) ?? null },
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
      archived: row.archived,
      messageCount: row.messages,
      capitals: parseCapitalKeys(row.capitals),
      indicativePayouts: (payoutsByRow.get(row.id) ?? []).map((payout) => ({
        amount: payout.amount,
        tokenSymbol: symbols.get(payout.token.toLowerCase()) ?? null,
      })),
      upvotes: {
        upCount,
        downCount,
        netVoterCount: upCount - downCount,
        totalVotingPower: vote?.totalVotingPower ?? '0',
        votingPowerDecimals: vote?.tokenDecimals ?? 0,
      },
      viewer: {
        isCreator: personId !== null && row.creatorId === personId,
        vote: vote?.myDirection ?? null,
        votingPower: vote?.myVotingPower ?? null,
      },
      creatorName: row.creatorName,
      origin: originViewFromColumns(row),
      attention: attentionOf(row),
      taskFields: {
        status: row.status,
        statusCategory: categoryOf.get(row.status) ?? null,
        board: row.board,
        assignees: (assigneeIds.get(row.id) ?? [])
          .map((id) => names.get(id))
          .filter((name): name is string => name !== undefined),
        dueAt: row.dueAt ? new Date(row.dueAt) : null,
        overdue: row.overdue,
      },
    };
  });
}
