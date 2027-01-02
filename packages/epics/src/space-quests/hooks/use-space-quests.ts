'use client';

import {
  useAccessTokenReady,
  useAuthentication,
} from '@hypha-platform/authentication';
import {
  parseQuestDraftChatSlug,
  readableQuestErrorMessage,
  type Person,
  type QuestRecord,
  type QuestTaskRecord,
  type SpaceQuestsOverview,
  type SpaceTaskBoard,
  type schemaCreateQuestTask,
  type schemaCreateSpaceQuest,
  type schemaPatchQuestTask,
  type schemaPatchSpaceQuest,
  type schemaPostQuestUpdate,
  type schemaQuestCreateDraftPayload,
  POLL,
} from '@hypha-platform/core/client';
import useSWR, { mutate } from 'swr';
import { sharedGet } from '@hypha-platform/core/shared-get';
import type { z } from 'zod';
import { personRosterDisplayLabel } from '../../common/human-chat-panel/build-space-roster-mention-candidates';

export const SPACE_QUESTS_SWR_KEY = 'space-quests' as const;
export const SPACE_QUEST_DRAFTS_SWR_KEY = 'space-quest-drafts' as const;

export type QuestDraftListItem = {
  id: number;
  name: string;
  updatedAt: string;
  authorPersonId: number;
  authorName: string;
  chatRoomId: string | null;
};

export type QuestDraftRecord = QuestDraftListItem & {
  payload: z.infer<typeof schemaQuestCreateDraftPayload>;
};

function questDraftListKey(spaceSlug: string) {
  return (key: unknown) =>
    Array.isArray(key) &&
    key[0] === SPACE_QUEST_DRAFTS_SWR_KEY &&
    key[1] === spaceSlug;
}

/** Refetch without replacing the cached list. Passing `undefined` as the next
 * value clears the cache, and SWR then drops the overlapping refetch. */
function revalidateQuestDrafts(spaceSlug: string) {
  return mutate(questDraftListKey(spaceSlug));
}

export function revalidateSpaceQuests(spaceSlug: string) {
  return mutate(
    (key: unknown) =>
      Array.isArray(key) &&
      key[0] === SPACE_QUESTS_SWR_KEY &&
      key[1] === spaceSlug,
  );
}

export function documentBySlugSwrKey(documentSlug: string) {
  return [`/api/v1/documents/${encodeURIComponent(documentSlug)}/`];
}

/**
 * Refetch the proposal overlay's document after the quest/proposal room
 * handoff. Optionally write the room onto a cached row so a stale `null`
 * cannot lazy-create a second discussion.
 */
export function revalidateDocumentBySlug(
  documentSlug: string,
  chatRoomId?: string | null,
) {
  const key = documentBySlugSwrKey(documentSlug);
  const room = chatRoomId?.trim() || null;
  if (!room) return mutate(key);
  return mutate(
    key,
    (current: { chatRoomId?: string | null } | undefined) => {
      if (!current || typeof current !== 'object') return current;
      if (current.chatRoomId?.trim()) return current;
      return { ...current, chatRoomId: room };
    },
    { revalidate: true },
  );
}

async function authHeaders(
  getAccessToken?: () => Promise<string | null | undefined>,
): Promise<Record<string, string>> {
  try {
    const token = await getAccessToken?.();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function useSpaceQuests(spaceSlug: string | undefined) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const { accessTokenReady } = useAccessTokenReady();
  const fetchReady = !authLoading && accessTokenReady;
  const viewerKey = fetchReady ? user?.id ?? 'anonymous' : null;

  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate: refresh,
  } = useSWR(
    spaceSlug && viewerKey
      ? [SPACE_QUESTS_SWR_KEY, spaceSlug, 'overview', viewerKey]
      : null,
    async ([, slug]) => {
      const headers = await authHeaders(getAccessToken);
      const response = await fetch(`/api/v1/spaces/${slug}/quests`, {
        headers,
      });
      if (!response.ok) {
        throw new Error('Failed to load space quests');
      }
      return (await response.json()) as SpaceQuestsOverview;
    },
    {
      revalidateOnFocus: true,
      refreshInterval: (latest) =>
        latest?.quests.some((q) => q.status === 'proposed') ? POLL.LIVE : 0,
    },
  );

  return {
    overview: data,
    error,
    isLoading: !fetchReady || isLoading,
    authLoading: authLoading || !accessTokenReady,
    isValidating,
    refresh,
  };
}

/** Every quest's tasks. Refetched with the other quest data of the space. */
export function useSpaceTaskBoard(spaceSlug: string) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const { accessTokenReady } = useAccessTokenReady();
  const fetchReady = !authLoading && accessTokenReady;
  const viewerKey = fetchReady ? user?.id ?? 'anonymous' : null;

  const {
    data,
    error,
    isLoading,
    mutate: refresh,
  } = useSWR(
    viewerKey
      ? [SPACE_QUESTS_SWR_KEY, spaceSlug, 'task-board', viewerKey]
      : null,
    async ([, slug]) => {
      const response = await fetch(`/api/v1/spaces/${slug}/task-board`, {
        headers: await authHeaders(getAccessToken),
      });
      if (!response.ok) {
        throw new Error('Failed to load the task board');
      }
      return (await response.json()) as SpaceTaskBoard;
    },
    { revalidateOnFocus: true },
  );

  return {
    board: data,
    error,
    isLoading: !fetchReady || isLoading,
    refresh,
  };
}

/** Quest-by-slug fetch key. Draft chat slugs are not quest records. */
export function spaceQuestDetailSlug(
  questSlug: string | null | undefined,
): string | null {
  if (!questSlug) return null;
  return parseQuestDraftChatSlug(questSlug) == null ? questSlug : null;
}

export function spaceQuestDetailSwrKey({
  spaceSlug,
  questSlug,
  fetchReady,
  viewerId,
}: {
  spaceSlug: string | undefined;
  questSlug: string | null | undefined;
  fetchReady: boolean;
  viewerId: string;
}): [string, string, 'detail', string, string] | null {
  const questDetailSlug = spaceQuestDetailSlug(questSlug);
  if (!spaceSlug || !questDetailSlug || !fetchReady) return null;
  return [SPACE_QUESTS_SWR_KEY, spaceSlug, 'detail', questDetailSlug, viewerId];
}

/** Auth not ready and empty cache must stay a skeleton, not the error banner. */
export function spaceQuestDetailViewState(input: {
  fetchReady: boolean;
  isLoading: boolean;
  error: unknown;
  quest: unknown;
  /** `null` when the route slug cannot be fetched (e.g. `draft:…`). */
  questDetailSlug: string | null;
}): 'loading' | 'error' | 'ready' {
  if (!input.fetchReady || input.isLoading) return 'loading';
  if (input.quest) return 'ready';
  if (input.error) return 'error';
  if (input.questDetailSlug == null) return 'error';
  return 'loading';
}

function shouldRetryQuestDetailError(error: unknown): boolean {
  if (error instanceof SpaceQuestRequestError) {
    return error.status !== 404 && error.status !== 403;
  }
  return true;
}

export function useSpaceQuestDetail(
  spaceSlug: string | undefined,
  questSlug: string | null | undefined,
) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const { accessTokenReady } = useAccessTokenReady();
  const fetchReady = !authLoading && accessTokenReady;
  const viewerKey = fetchReady ? user?.id ?? 'anonymous' : null;

  const {
    data,
    error,
    isLoading,
    mutate: refresh,
  } = useSWR(
    spaceQuestDetailSwrKey({
      spaceSlug,
      questSlug,
      fetchReady,
      viewerId: viewerKey ?? 'pending',
    }),
    async ([, slug, , qSlug]) => {
      const headers = await authHeaders(getAccessToken);
      const response = await fetch(
        `/api/v1/spaces/${slug}/quests/${encodeURIComponent(qSlug)}`,
        { headers },
      );
      if (!response.ok) {
        throw new SpaceQuestRequestError(
          'Failed to load quest',
          response.status,
          null,
        );
      }
      return (await response.json()) as QuestRecord;
    },
    {
      refreshInterval: POLL.BACKGROUND,
      revalidateOnFocus: false,
      shouldRetryOnError: shouldRetryQuestDetailError,
    },
  );

  const loading = !fetchReady || isLoading;
  return {
    quest: data,
    error,
    isLoading: loading,
    fetchReady,
    viewState: spaceQuestDetailViewState({
      fetchReady,
      isLoading: loading,
      error,
      quest: data,
      questDetailSlug: spaceQuestDetailSlug(questSlug),
    }),
    refresh,
  };
}

export type QuestSpaceMember = {
  person: Person;
  personId: number;
  name: string;
  avatarUrl: string | null;
  nickname: string | null;
};

function isCleanMemberDisplayName(name: string): boolean {
  if (!name || name.length > 60) return false;
  if (/https?:\/\/|www\.|\.blogspot\.|\.com\b/i.test(name)) return false;
  return true;
}

function toQuestSpaceMemberEntry(person: Person): QuestSpaceMember | null {
  if (!person || typeof person.id !== 'number' || person.id <= 0) {
    return null;
  }
  const name = personRosterDisplayLabel(person, '').trim();
  if (!isCleanMemberDisplayName(name)) return null;
  return {
    person,
    personId: person.id,
    name,
    avatarUrl: person.avatarUrl ?? null,
    nickname: person.nickname ?? null,
  };
}

export function questSpaceMembersPageUrl(
  spaceSlug: string,
  page: number,
  pageSize: number,
  includeDelegates = false,
): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  if (includeDelegates) {
    params.set('includeDelegates', 'true');
  }
  return `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/members?${params}`;
}

export function questAssigneeRosterFromPeople(
  people: readonly Person[],
): QuestSpaceMember[] {
  const seenIds = new Set<number>();
  const roster: QuestSpaceMember[] = [];
  for (const person of people) {
    const entry = toQuestSpaceMemberEntry(person);
    if (!entry) continue;
    if (seenIds.has(entry.personId)) continue;
    seenIds.add(entry.personId);
    roster.push(entry);
  }
  return roster.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
}

/**
 * Space-scoped roster for quest pickers from
 * `/api/v1/spaces/[spaceSlug]/members`. Direct members by default. Pass
 * `includeDelegates: true` only for quest-task assignee pickers — quest
 * lead/member IDs still have to be direct members.
 */
export function useQuestSpaceMembers(
  spaceSlug: string | undefined,
  options?: { includeDelegates?: boolean },
) {
  const includeDelegates = options?.includeDelegates === true;
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const viewerKey = authLoading ? null : user?.id ?? 'anonymous';

  const { data } = useSWR(
    spaceSlug && viewerKey
      ? [
          SPACE_QUESTS_SWR_KEY,
          spaceSlug,
          includeDelegates ? 'assignees' : 'members',
          viewerKey,
        ]
      : null,
    async ([, slug]) => {
      const headers = await authHeaders(getAccessToken);
      const people: Person[] = [];
      const pageSize = 100;
      const maxPages = 20;

      for (let page = 1; page <= maxPages; page += 1) {
        // One request when the same roster page is asked for at the same
        // moment with the same token (see `sharedGet`).
        const outcome = await sharedGet(
          questSpaceMembersPageUrl(slug, page, pageSize, includeDelegates),
          headers,
        );
        if (outcome.kind === 'threw') throw outcome.error;
        if (outcome.kind === 'http-error') {
          throw new Error(`Failed to load space members (${outcome.status})`);
        }
        const body = outcome.data as {
          persons?: {
            data?: Person[];
            pagination?: {
              hasNextPage?: boolean;
              totalPages?: number;
              pageCount?: number;
            };
          };
        };
        const batch = body.persons?.data ?? [];
        people.push(...batch);
        const pagination = body.persons?.pagination;
        if (batch.length < pageSize) break;
        if (pagination?.hasNextPage === false) break;
        const totalPages = pagination?.totalPages ?? pagination?.pageCount;
        if (totalPages != null && page >= totalPages) break;
      }

      return questAssigneeRosterFromPeople(people);
    },
    { revalidateOnFocus: false },
  );

  return data ?? [];
}

export function findQuestSpaceMember(
  members: readonly QuestSpaceMember[],
  query: { personId?: number | null; name?: string | null },
): QuestSpaceMember | null {
  if (query.personId != null && query.personId > 0) {
    const byId = members.find((m) => m.personId === query.personId);
    if (byId) return byId;
  }
  const clean = query.name
    ?.replace(/\s*\(you\)\s*/i, '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  return (
    members.find(
      (m) =>
        m.name.toLowerCase() === clean ||
        (m.nickname && m.nickname.trim().toLowerCase() === clean),
    ) ?? null
  );
}

export function findQuestSpaceMemberId(
  members: readonly QuestSpaceMember[],
  name: string,
): number | null {
  return findQuestSpaceMember(members, { name })?.personId ?? null;
}

export function toQuestSpaceMemberPersons(
  members: readonly QuestSpaceMember[],
  extraNames: readonly (string | null | undefined)[] = [],
): Person[] {
  const list = members.map((m) => m.person);
  const knownNames = new Set(members.map((m) => m.name.trim().toLowerCase()));
  let syntheticId = -1;
  for (const raw of extraNames) {
    const clean = raw?.replace(/\s*\(you\)\s*/i, '').trim() ?? '';
    if (!clean || knownNames.has(clean.toLowerCase())) continue;
    knownNames.add(clean.toLowerCase());
    list.push({
      id: syntheticId,
      name: clean,
      surname: '',
    } as Person);
    syntheticId -= 1;
  }
  return list;
}

export class SpaceQuestRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly path: Array<string | number> | null = null,
    readonly draft: QuestDraftRecord | null = null,
  ) {
    super(message);
    this.name = 'SpaceQuestRequestError';
  }
}

function questErrorPath(value: unknown): Array<string | number> | null {
  if (!Array.isArray(value)) return null;
  const path = value.flatMap((part) =>
    typeof part === 'string' || typeof part === 'number' ? [part] : [],
  );
  return path.length > 0 ? path : null;
}

async function requestError(response: Response, fallback: string) {
  let code: string | null = null;
  let message = fallback;
  let path: Array<string | number> | null = null;
  let draft: QuestDraftRecord | null = null;
  try {
    const body = (await response.json()) as {
      error?: string;
      code?: string;
      path?: unknown;
      draft?: QuestDraftRecord;
    };
    code = body.code ?? null;
    path = questErrorPath(body.path);
    message = readableQuestErrorMessage(body.error || fallback);
    if (body.draft && typeof body.draft === 'object') {
      draft = body.draft;
    }
  } catch {
    // Non-JSON error body
  }
  return new SpaceQuestRequestError(
    message,
    response.status,
    code,
    path,
    draft,
  );
}

export async function createSpaceQuestRequest({
  spaceSlug,
  body,
  getAccessToken,
}: {
  spaceSlug: string;
  body: z.infer<typeof schemaCreateSpaceQuest>;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(`/api/v1/spaces/${spaceSlug}/quests`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await requestError(response, 'Failed to create quest');
  }
  const created = (await response.json()) as QuestRecord;
  await revalidateSpaceQuests(spaceSlug);
  return created;
}

export async function patchSpaceQuestRequest({
  spaceSlug,
  questSlug,
  patch,
  getAccessToken,
}: {
  spaceSlug: string;
  questSlug: string;
  patch: z.infer<typeof schemaPatchSpaceQuest>;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/${encodeURIComponent(questSlug)}`,
    {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  if (!response.ok) {
    throw await requestError(response, 'Failed to update quest');
  }
  const updated = (await response.json()) as QuestRecord;
  await revalidateSpaceQuests(spaceSlug);
  if (patch.draftId) {
    await revalidateQuestDrafts(spaceSlug);
  }
  return updated;
}

export async function postSpaceQuestUpdateRequest({
  spaceSlug,
  questSlug,
  body,
  getAccessToken,
}: {
  spaceSlug: string;
  questSlug: string;
  body: z.infer<typeof schemaPostQuestUpdate>;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/${encodeURIComponent(
      questSlug,
    )}/updates`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) {
    throw await requestError(response, 'Failed to post quest update');
  }
  const updated = (await response.json()) as QuestRecord;
  await revalidateSpaceQuests(spaceSlug);
  return updated;
}

export async function deleteSpaceQuestRequest({
  spaceSlug,
  questSlug,
  getAccessToken,
}: {
  spaceSlug: string;
  questSlug: string;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<void> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/${encodeURIComponent(questSlug)}`,
    {
      method: 'DELETE',
      headers,
    },
  );
  if (!response.ok) {
    throw await requestError(response, 'Failed to delete quest');
  }
  await revalidateSpaceQuests(spaceSlug);
}

/**
 * Quest drafts the signed-in viewer created or was invited to collaborate on.
 * `enabled: false` (a delivery without the create flow) fetches nothing and
 * reports the list as not visible.
 */
export function useMyQuestDrafts(
  spaceSlug: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const viewerKey = !enabled || authLoading ? null : user?.id ?? null;

  const {
    data,
    error,
    isLoading,
    mutate: refresh,
  } = useSWR(
    spaceSlug && viewerKey
      ? [SPACE_QUEST_DRAFTS_SWR_KEY, spaceSlug, viewerKey]
      : null,
    async ([, slug]) => {
      const headers = await authHeaders(getAccessToken);
      const response = await fetch(`/api/v1/spaces/${slug}/quests/drafts`, {
        headers,
      });
      if (!response.ok) {
        throw new Error('Failed to load quest drafts');
      }
      return (await response.json()) as { drafts: QuestDraftListItem[] };
    },
    { revalidateOnFocus: true },
  );

  return {
    drafts: data?.drafts ?? [],
    visible: Boolean(viewerKey),
    error,
    isLoading: enabled && (authLoading || (Boolean(viewerKey) && isLoading)),
    refresh,
  };
}

export async function getQuestDraftRequest({
  spaceSlug,
  draftId,
  getAccessToken,
}: {
  spaceSlug: string;
  draftId: number;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestDraftRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/drafts/${draftId}`,
    { headers },
  );
  if (!response.ok) {
    throw await requestError(response, 'Failed to load quest draft');
  }
  return (await response.json()) as QuestDraftRecord;
}

export async function saveQuestDraftRequest({
  spaceSlug,
  id,
  payload,
  expectedUpdatedAt,
  getAccessToken,
  keepalive = false,
}: {
  spaceSlug: string;
  id?: number | null;
  payload: z.infer<typeof schemaQuestCreateDraftPayload>;
  expectedUpdatedAt?: string | null;
  getAccessToken?: () => Promise<string | null | undefined>;
  keepalive?: boolean;
}): Promise<QuestDraftRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(`/api/v1/spaces/${spaceSlug}/quests/drafts`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(
      id
        ? {
            id,
            payload,
            expectedUpdatedAt,
          }
        : { payload },
    ),
    keepalive,
  });
  if (!response.ok) {
    throw await requestError(response, 'Failed to save quest draft');
  }
  const saved = (await response.json()) as QuestDraftRecord;
  await revalidateQuestDrafts(spaceSlug);
  return saved;
}

export async function deleteQuestDraftRequest({
  spaceSlug,
  draftId,
  getAccessToken,
}: {
  spaceSlug: string;
  draftId: number;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<void> {
  const key = questDraftListKey(spaceSlug);
  let snapshot: { drafts: QuestDraftListItem[] } | undefined;
  await mutate(
    key,
    (current: { drafts: QuestDraftListItem[] } | undefined) => {
      snapshot = current;
      return {
        drafts: (current?.drafts ?? []).filter((draft) => draft.id !== draftId),
      };
    },
    { revalidate: false },
  );
  try {
    const headers = await authHeaders(getAccessToken);
    const response = await fetch(
      `/api/v1/spaces/${spaceSlug}/quests/drafts/${draftId}`,
      { method: 'DELETE', headers },
    );
    if (!response.ok) {
      throw await requestError(response, 'Failed to delete quest draft');
    }
    await revalidateQuestDrafts(spaceSlug);
  } catch (error) {
    await mutate(key, snapshot, { revalidate: false });
    throw error;
  }
}

export async function fetchQuestTaskRequest({
  spaceSlug,
  questSlug,
  taskSlug,
  getAccessToken,
}: {
  spaceSlug: string;
  questSlug: string;
  taskSlug: string;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestTaskRecord | null> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/${encodeURIComponent(
      questSlug,
    )}/tasks/${encodeURIComponent(taskSlug)}`,
    { headers },
  );
  if (!response.ok) return null;
  return (await response.json()) as QuestTaskRecord;
}

export async function createQuestTaskRequest({
  spaceSlug,
  questSlug,
  body,
  getAccessToken,
}: {
  spaceSlug: string;
  questSlug: string;
  body: z.input<typeof schemaCreateQuestTask>;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestTaskRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/${encodeURIComponent(questSlug)}/tasks`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) {
    throw await requestError(response, 'Failed to create task');
  }
  const created = (await response.json()) as QuestTaskRecord;
  await revalidateSpaceQuests(spaceSlug);
  return created;
}

export async function patchQuestTaskRequest({
  spaceSlug,
  questSlug,
  taskSlug,
  patch,
  getAccessToken,
}: {
  spaceSlug: string;
  questSlug: string;
  taskSlug: string;
  patch: z.infer<typeof schemaPatchQuestTask>;
  getAccessToken?: () => Promise<string | null | undefined>;
}): Promise<QuestTaskRecord> {
  const headers = await authHeaders(getAccessToken);
  const response = await fetch(
    `/api/v1/spaces/${spaceSlug}/quests/${encodeURIComponent(
      questSlug,
    )}/tasks/${encodeURIComponent(taskSlug)}`,
    {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  );
  if (!response.ok) {
    throw await requestError(response, 'Failed to update task');
  }
  const updated = (await response.json()) as QuestTaskRecord;
  await revalidateSpaceQuests(spaceSlug);
  return updated;
}
