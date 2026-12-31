import type {
  ProposalDraftListItem,
  ProposalDraftRecord,
  ProposalDraftTypeKey,
} from '@hypha-platform/core/client';

type GetAccessToken = () => Promise<string | null | undefined>;

/** A keepalive request may carry about 64 KB in all; above this the save goes without it. */
const KEEPALIVE_BODY_MAX = 48_000;

async function authHeaders(
  getAccessToken?: GetAccessToken,
): Promise<Record<string, string>> {
  try {
    const token = await getAccessToken?.();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

const draftsUrl = (spaceSlug: string) =>
  `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/proposal-drafts`;

export async function listProposalDraftsRequest({
  spaceSlug,
  getAccessToken,
}: {
  spaceSlug: string;
  getAccessToken?: GetAccessToken;
}): Promise<ProposalDraftListItem[]> {
  const response = await fetch(draftsUrl(spaceSlug), {
    headers: await authHeaders(getAccessToken),
  });
  if (!response.ok) throw new Error('Failed to load proposal drafts');
  const body = (await response.json()) as { drafts?: ProposalDraftListItem[] };
  return body.drafts ?? [];
}

export type ProposalDraftLoad =
  | { status: 'found'; draft: ProposalDraftRecord }
  /** The person has no draft with this id in this space. */
  | { status: 'missing' }
  /** The request did not get an answer about the draft: it may well exist. */
  | { status: 'unavailable' };

/** The person's own draft. Never throws: a request that fails is `unavailable`. */
export async function getProposalDraftRequest({
  spaceSlug,
  draftId,
  getAccessToken,
}: {
  spaceSlug: string;
  draftId: number;
  getAccessToken?: GetAccessToken;
}): Promise<ProposalDraftLoad> {
  try {
    const response = await fetch(`${draftsUrl(spaceSlug)}/${draftId}`, {
      headers: await authHeaders(getAccessToken),
    });
    if (response.status === 404) return { status: 'missing' };
    if (!response.ok) return { status: 'unavailable' };
    const body = (await response.json()) as { draft?: ProposalDraftRecord };
    return body.draft
      ? { status: 'found', draft: body.draft }
      : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export type SaveProposalDraftReply =
  /** `updatedAt` is the time of this save: the next save of the draft sends it back. */
  | { ok: true; id: number; updatedAt: string | null }
  | { ok: false; status: number };

/**
 * Creates the draft (no `draftId`) or replaces its values (with one). A replace carries
 * `expectedUpdatedAt`, the `updatedAt` this form last saw: a draft saved since then is not
 * replaced and the answer is 409.
 */
export async function saveProposalDraftRequest({
  spaceSlug,
  proposalType,
  draftId,
  payload,
  expectedUpdatedAt,
  getAccessToken,
  keepalive = false,
}: {
  spaceSlug: string;
  proposalType: ProposalDraftTypeKey;
  draftId?: number | null;
  payload: Record<string, unknown>;
  expectedUpdatedAt?: string | null;
  getAccessToken?: GetAccessToken;
  keepalive?: boolean;
}): Promise<SaveProposalDraftReply> {
  const body = JSON.stringify({
    proposalType,
    payload,
    ...(draftId && expectedUpdatedAt ? { expectedUpdatedAt } : {}),
  });
  const response = await fetch(
    draftId ? `${draftsUrl(spaceSlug)}/${draftId}` : draftsUrl(spaceSlug),
    {
      method: draftId ? 'PUT' : 'POST',
      headers: {
        ...(await authHeaders(getAccessToken)),
        'Content-Type': 'application/json',
      },
      body,
      keepalive: keepalive && body.length <= KEEPALIVE_BODY_MAX,
    },
  );
  if (!response.ok) return { ok: false, status: response.status };
  const saved = (await response.json()) as {
    draft?: { id?: number; updatedAt?: string };
  };
  return typeof saved.draft?.id === 'number'
    ? {
        ok: true,
        id: saved.draft.id,
        updatedAt:
          typeof saved.draft.updatedAt === 'string'
            ? saved.draft.updatedAt
            : null,
      }
    : { ok: false, status: 500 };
}

/** Removes the person's own draft. True when it is gone (removed now, or already absent). */
export async function deleteProposalDraftRequest({
  spaceSlug,
  draftId,
  getAccessToken,
  keepalive = false,
}: {
  spaceSlug: string;
  draftId: number;
  getAccessToken?: GetAccessToken;
  keepalive?: boolean;
}): Promise<boolean> {
  const response = await fetch(`${draftsUrl(spaceSlug)}/${draftId}`, {
    method: 'DELETE',
    headers: await authHeaders(getAccessToken),
    keepalive,
  });
  return response.ok || response.status === 404;
}
