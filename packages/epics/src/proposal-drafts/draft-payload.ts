import {
  PROPOSAL_DRAFT_QUERY_PARAM,
  PROPOSAL_DRAFT_SERVER_FIELDS,
} from '@hypha-platform/core/client';

/** A file the person picked but has not uploaded: it cannot be kept in a draft. */
function isFileLike(value: unknown): boolean {
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true;
  return typeof File !== 'undefined' && value instanceof File;
}

const DROP = Symbol('drop');

function toStorable(value: unknown): unknown {
  if (value === undefined) return DROP;
  if (value === null) return null;
  if (typeof value === 'function' || typeof value === 'symbol') return DROP;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return Number.isFinite(value) ? value : DROP;
  if (typeof value !== 'object') return value;
  if (isFileLike(value)) return DROP;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? DROP : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(toStorable).filter((item) => item !== DROP);
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const stored = toStorable(item);
    if (stored !== DROP) out[key] = stored;
  }
  return out;
}

/**
 * The values of a create form as a draft keeps them: plain JSON, dates as ISO strings, without
 * files that are not uploaded yet and without the ids the server sets (space, creator).
 */
export function draftPayloadFromFormValues(
  values: unknown,
): Record<string, unknown> {
  const stored = toStorable(values);
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const payload = stored as Record<string, unknown>;
  for (const name of PROPOSAL_DRAFT_SERVER_FIELDS) delete payload[name];
  return payload;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/** One string per content: two payloads with the same values compare equal, whatever the key order. */
export function serializeDraftPayload(
  payload: Record<string, unknown>,
): string {
  return JSON.stringify(sortKeys(payload));
}

/** The draft id in a `?draft=` query, or null. */
export function proposalDraftIdFromSearch(
  search: string | URLSearchParams | null | undefined,
): number | null {
  if (!search) return null;
  const params =
    typeof search === 'string' ? new URLSearchParams(search) : search;
  const raw = params.get(PROPOSAL_DRAFT_QUERY_PARAM);
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/** The same address with `?draft=<id>` set, or removed when `draftId` is null. */
export function hrefWithProposalDraft(
  href: string,
  draftId: number | null,
): string {
  const url = new URL(href, 'http://local');
  if (draftId === null) url.searchParams.delete(PROPOSAL_DRAFT_QUERY_PARAM);
  else url.searchParams.set(PROPOSAL_DRAFT_QUERY_PARAM, String(draftId));
  return `${url.pathname}${url.search}${url.hash}`;
}
