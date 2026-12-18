'use client';

import React from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import useSWR, { mutate, unstable_serialize, useSWRConfig } from 'swr';
import type { PaginatedResponse } from '@hypha-platform/core/client';
import { CoherenceType } from '../../coherence-types';
import { CoherenceTag } from '../../coherence-tags';
import { CoherencePriority } from '../../coherence-priorities';
import type { Coherence, CoherenceUpvoteSummary } from '../../types';
import { collectCoherencePages } from '../collect-coherence-pages';

function dueAtTimeMs(value: Date | null | undefined): number | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  return Number.isNaN(ms) ? null : ms;
}

export interface CoherenceQuery {
  spaceSlug?: string;
  search?: string;
  type?: CoherenceType;
  tags?: CoherenceTag[];
  priority?: CoherencePriority;
  includeArchived?: boolean;
  orderBy?: 'mostrecent' | 'mostmessages' | 'mostviews' | 'mostupvoted';
  /**
   * Fetch this many rows and stop. The opening strip uses it so the screen
   * does not walk every page of the catalog before it can paint.
   */
  pageSize?: number;
}

const COHERENCES_REFRESH_MS = 60_000;
const COHERENCES_PAGE_SIZE = 100;

export const COHERENCES_SWR_KEY = 'coherences' as const;

export type PendingCoherenceTaskPatch = {
  progressStatus?: string | null;
  board?: string | null;
  priority?: CoherencePriority;
  dueAt?: Date | null;
  /** After PATCH succeeds, stale list fetches older than this keep the overlay. */
  confirmedUpdatedAtMs?: number;
};

const pendingTaskPatches = new Map<string, PendingCoherenceTaskPatch>();

function pendingPatchKey(spaceSlug: string, slug: string): string {
  return `${spaceSlug.trim()}:${slug.trim()}`;
}

export function setPendingCoherenceTaskPatch(
  spaceSlug: string,
  slug: string,
  patch: PendingCoherenceTaskPatch,
): void {
  const key = pendingPatchKey(spaceSlug, slug);
  pendingTaskPatches.set(key, {
    ...pendingTaskPatches.get(key),
    ...patch,
  });
}

export function clearPendingCoherenceTaskPatch(
  spaceSlug: string,
  slug: string,
): void {
  pendingTaskPatches.delete(pendingPatchKey(spaceSlug, slug));
}

function itemUpdatedAtMs(item: Coherence): number {
  const raw = item.updatedAt;
  if (raw instanceof Date) return raw.getTime();
  return new Date(raw).getTime();
}

function fieldsMatchPending(
  item: Coherence,
  pending: PendingCoherenceTaskPatch,
): boolean {
  const statusOk =
    pending.progressStatus === undefined ||
    item.progressStatus === pending.progressStatus;
  const boardOk = pending.board === undefined || item.board === pending.board;
  const priorityOk =
    pending.priority === undefined || item.priority === pending.priority;
  const dueOk =
    pending.dueAt === undefined ||
    dueAtTimeMs(item.dueAt) === dueAtTimeMs(pending.dueAt);
  return statusOk && boardOk && priorityOk && dueOk;
}

function needsPendingOverlay(
  item: Coherence,
  pending: PendingCoherenceTaskPatch,
): boolean {
  if (!fieldsMatchPending(item, pending)) return true;
  if (pending.confirmedUpdatedAtMs == null) return false;
  return itemUpdatedAtMs(item) < pending.confirmedUpdatedAtMs;
}

function serverConfirmedOnFetch(
  item: Coherence,
  pending: PendingCoherenceTaskPatch,
): boolean {
  if (pending.confirmedUpdatedAtMs == null) return false;
  if (!fieldsMatchPending(item, pending)) return false;
  return itemUpdatedAtMs(item) >= pending.confirmedUpdatedAtMs;
}

type MergePendingOptions = {
  /** Only network refetches may drop overlays once the server has caught up. */
  fromFetch?: boolean;
};

/** Overlay in-flight task moves so stale SWR revalidations cannot snap cards back. */
export function mergePendingCoherenceTaskPatches(
  spaceSlug: string,
  items: Coherence[],
  options?: MergePendingOptions,
): Coherence[] {
  const trimmedSpace = spaceSlug.trim();
  if (!trimmedSpace || pendingTaskPatches.size === 0) return items;

  let changed = false;
  const next = items.map((item) => {
    const slug = item.slug?.trim();
    if (!slug) return item;
    const patchKey = pendingPatchKey(trimmedSpace, slug);
    const patch = pendingTaskPatches.get(patchKey);
    if (!patch) return item;

    if (!needsPendingOverlay(item, patch)) {
      if (options?.fromFetch && serverConfirmedOnFetch(item, patch)) {
        pendingTaskPatches.delete(patchKey);
      }
      return item;
    }

    changed = true;
    // Never spread overlay metadata onto the list item — only real task fields.
    const { confirmedUpdatedAtMs: _confirm, ...fields } = patch;
    return { ...item, ...fields };
  });

  return changed ? next : items;
}

type PendingSignalUpvotes = {
  upvotes: CoherenceUpvoteSummary;
};

const pendingSignalUpvotes = new Map<string, PendingSignalUpvotes>();

function pendingVoteKey(spaceSlug: string, signalSlug: string): string {
  return `${spaceSlug.trim()}:${signalSlug.trim()}`;
}

function myVoteMatches(
  server: CoherenceUpvoteSummary | undefined,
  pending: CoherenceUpvoteSummary,
): boolean {
  const serverVote = server?.myUpvote ?? null;
  const pendingVote = pending.myUpvote ?? null;
  if (serverVote == null && pendingVote == null) return true;
  if (serverVote == null || pendingVote == null) return false;
  const serverDirection = serverVote.direction === 'down' ? 'down' : 'up';
  const pendingDirection = pendingVote.direction === 'down' ? 'down' : 'up';
  if (serverDirection !== pendingDirection) return false;
  try {
    return BigInt(serverVote.votingPower) === BigInt(pendingVote.votingPower);
  } catch {
    return serverVote.votingPower === pendingVote.votingPower;
  }
}

function powerOf(value: string): bigint | null {
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

/**
 * The list has caught up when it shows this member's vote and the total has
 * moved with that vote. A row that already knows the vote but still has the
 * previous total must not replace the vote that was just cast.
 */
export function signalVoteSummaryCaughtUp(
  server: CoherenceUpvoteSummary | null | undefined,
  pending: CoherenceUpvoteSummary,
): boolean {
  if (!server || !myVoteMatches(server, pending)) return false;
  const serverPower = powerOf(server.totalVotingPower);
  const pendingPower = powerOf(pending.totalVotingPower);
  if (serverPower == null || pendingPower == null) {
    return server.netVoteCount === pending.netVoteCount;
  }
  const movedDown =
    pending.myUpvote == null || pending.myUpvote.direction === 'down';
  if (movedDown) {
    return (
      serverPower <= pendingPower && server.netVoteCount <= pending.netVoteCount
    );
  }
  return (
    serverPower >= pendingPower && server.netVoteCount >= pending.netVoteCount
  );
}

/**
 * Keep a just-cast vote on every cached signal list until a fetch shows that
 * same vote and a total that moved with it. A list request that started
 * before the write must not snap the ranking back.
 */
export function mergePendingSignalUpvotes(
  spaceSlug: string,
  items: Coherence[],
  options?: MergePendingOptions,
): Coherence[] {
  const trimmedSpace = spaceSlug.trim();
  if (!trimmedSpace || pendingSignalUpvotes.size === 0) return items;

  let changed = false;
  const next = items.map((item) => {
    const slug = item.slug?.trim();
    if (!slug) return item;
    const key = pendingVoteKey(trimmedSpace, slug);
    const pending = pendingSignalUpvotes.get(key);
    if (!pending) return item;

    if (
      options?.fromFetch &&
      signalVoteSummaryCaughtUp(item.upvotes, pending.upvotes)
    ) {
      pendingSignalUpvotes.delete(key);
      return item;
    }

    if (item.upvotes === pending.upvotes) return item;
    changed = true;
    return { ...item, upvotes: pending.upvotes };
  });

  return changed ? next : items;
}

/** Remember a vote and write it into every cached list for the space. */
export function applyPendingSignalUpvotes(
  spaceSlug: string,
  signalSlug: string,
  upvotes: CoherenceUpvoteSummary,
): void {
  const trimmedSpace = spaceSlug.trim();
  const trimmedSignal = signalSlug.trim();
  if (!trimmedSpace || !trimmedSignal) return;
  pendingSignalUpvotes.set(pendingVoteKey(trimmedSpace, trimmedSignal), {
    upvotes,
  });
  touchSignalVoteCache(trimmedSpace);
  void revalidateCoherences(trimmedSpace);
}

function touchSignalVoteCache(spaceSlug: string): void {
  void mutate(
    (key) =>
      Array.isArray(key) &&
      key[0] === COHERENCES_SWR_KEY &&
      key[1] === spaceSlug,
    (current: Coherence[] | undefined) =>
      current?.length ? mergePendingSignalUpvotes(spaceSlug, current) : current,
    { revalidate: false },
  );
}

function touchCoherenceCache(spaceSlug: string): void {
  const trimmedSpaceSlug = spaceSlug.trim();
  if (!trimmedSpaceSlug) return;

  void mutate(
    (key) =>
      Array.isArray(key) &&
      key[0] === COHERENCES_SWR_KEY &&
      key[1] === trimmedSpaceSlug,
    (current) =>
      current?.length
        ? mergePendingCoherenceTaskPatches(trimmedSpaceSlug, current)
        : current,
    { revalidate: false },
  );
}

/** Register a pending task move and refresh the local SWR list immediately. */
export function applyPendingCoherenceTaskPatch(
  spaceSlug: string,
  slug: string,
  patch: PendingCoherenceTaskPatch,
): void {
  setPendingCoherenceTaskPatch(spaceSlug, slug, patch);
  touchCoherenceCache(spaceSlug);
}

/**
 * Refetch signal lists for a space. Passing a new value of `undefined` would
 * wipe the cached list and make the page show its skeleton on every vote.
 */
export function revalidateCoherences(spaceSlug?: string) {
  const normalizedSlug = spaceSlug?.trim() || null;
  return mutate(
    (key: unknown) =>
      Array.isArray(key) &&
      key[0] === COHERENCES_SWR_KEY &&
      (normalizedSlug == null || key[1] === normalizedSlug),
  );
}

/** Merge a patched signal into the local SWR list without a full refetch. */
export async function upsertCoherenceInSpaceCache(
  spaceSlug: string,
  updated: Coherence,
): Promise<boolean> {
  const trimmedSpaceSlug = spaceSlug.trim();
  const updatedSlug = updated.slug?.trim();
  if (!trimmedSpaceSlug || !updatedSlug) return false;

  let didUpdate = false;

  await mutate(
    (key) =>
      Array.isArray(key) &&
      key[0] === COHERENCES_SWR_KEY &&
      key[1] === trimmedSpaceSlug,
    (current) => {
      if (!current?.length) return current;
      let found = false;
      const next = current.map((item: Coherence) => {
        const itemSlug = item.slug?.trim();
        if (itemSlug !== updatedSlug) return item;
        found = true;
        return { ...item, ...updated };
      });
      if (found) didUpdate = true;
      return found
        ? mergePendingCoherenceTaskPatches(trimmedSpaceSlug, next)
        : current;
    },
    { revalidate: false },
  );

  return didUpdate;
}

function buildCoherencesUrl(
  spaceSlug: string,
  query: Omit<CoherenceQuery, 'spaceSlug'>,
  page: number,
  pageSize: number,
): string {
  const params = new URLSearchParams();
  if (query.search?.trim()) params.set('search', query.search.trim());
  if (query.type) params.set('type', query.type);
  if (query.tags?.length) {
    for (const tag of query.tags) {
      params.append('tags', tag);
    }
  }
  if (query.priority) params.set('priority', query.priority);
  if (query.includeArchived) params.set('includeArchived', 'true');
  if (query.orderBy) params.set('orderBy', query.orderBy);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  const qs = params.toString();
  return `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/coherences${
    qs ? `?${qs}` : ''
  }`;
}

async function fetchAllCoherences(
  spaceSlug: string,
  query: Omit<CoherenceQuery, 'spaceSlug'>,
  getAccessToken: () => Promise<string | null>,
): Promise<Coherence[]> {
  const headers: HeadersInit = {};
  const token = await getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const pageSize = query.pageSize ?? COHERENCES_PAGE_SIZE;
  const all = await collectCoherencePages(async (page) => {
    const url = buildCoherencesUrl(spaceSlug, query, page, pageSize);
    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`Failed to fetch coherences: ${response.status}`);
    }
    const payload = (await response.json()) as PaginatedResponse<Coherence>;
    return {
      data: payload.data,
      hasNextPage: payload.pagination.hasNextPage,
    };
  }, query.pageSize != null);

  return mergePendingSignalUpvotes(
    spaceSlug,
    mergePendingCoherenceTaskPatches(spaceSlug, all, { fromFetch: true }),
    { fromFetch: true },
  );
}

export const useFindCoherences = ({
  spaceSlug,
  search,
  type,
  tags,
  priority,
  includeArchived,
  orderBy,
  pageSize,
}: CoherenceQuery) => {
  const { getAccessToken } = useAuthentication();
  const { cache } = useSWRConfig();
  const slug = spaceSlug?.trim() || null;

  const swrKey = slug
    ? ([
        COHERENCES_SWR_KEY,
        slug,
        search ?? '',
        type ?? '',
        (tags ?? []).join(','),
        priority ?? '',
        includeArchived ? '1' : '0',
        orderBy ?? 'mostrecent',
        pageSize ?? 'all',
      ] as const)
    : null;

  const {
    data: coherences,
    isLoading,
    error,
    mutate: refresh,
  } = useSWR(
    swrKey,
    async ([, resolvedSlug]) =>
      fetchAllCoherences(
        resolvedSlug,
        {
          search,
          type,
          tags,
          priority,
          includeArchived,
          orderBy,
          pageSize,
        },
        getAccessToken,
      ),
    {
      refreshInterval: COHERENCES_REFRESH_MS,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
      revalidateOnFocus: true,
      keepPreviousData: true,
      shouldRetryOnError: (err) => {
        if (err instanceof Error && err.message.includes('404')) return false;
        return true;
      },
      errorRetryCount: 2,
    },
  );

  const mergedCoherences = React.useMemo(
    () =>
      slug && coherences
        ? mergePendingSignalUpvotes(
            slug,
            mergePendingCoherenceTaskPatches(slug, coherences),
          )
        : coherences,
    [slug, coherences],
  );

  // keepPreviousData serves the last query's list while a new key loads or fails.
  const isPreviousData =
    coherences !== undefined &&
    (swrKey == null ||
      cache.get(unstable_serialize(swrKey))?.data === undefined);

  return {
    coherences: mergedCoherences,
    isLoading,
    isPreviousData,
    error,
    refresh,
  };
};
