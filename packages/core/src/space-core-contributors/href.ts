import {
  parseCoreContributorListStatus,
  type CoreContributorListStatus,
} from './list';

export function spaceCoreContributorsHref(
  lang: string,
  spaceSlug: string,
  status: CoreContributorListStatus = 'active',
): string {
  const base = `/${lang}/dho/${spaceSlug}/core-contributors`;
  if (status === 'active') return base;
  return `${base}?status=${status}`;
}

/**
 * Where a contributor's page was opened from, which decides its back link.
 * The list's cards say so in the URL (`?from=list`, plus `status` for the tab
 * that was open). Every other way in — the overview widget, a shared link, a
 * typed address — is the overview.
 */
export type CoreContributorDetailOrigin =
  | { from: 'overview' }
  | { from: 'list'; status: CoreContributorListStatus };

/** The only `from` values a contributor's page acts on. */
export const CORE_CONTRIBUTOR_DETAIL_FROM_VALUES = ['list'] as const;

export const CORE_CONTRIBUTOR_DETAIL_DEFAULT_ORIGIN: CoreContributorDetailOrigin =
  { from: 'overview' };

/**
 * A contributor's page. Pass `listStatus` only from the full list's cards: it
 * marks the visit as coming from that list, on that tab. Active is the list's
 * default tab, so it is left out of the URL as it is on the list itself.
 */
export function spaceCoreContributorDetailHref(
  lang: string,
  spaceSlug: string,
  personSlug: string,
  listStatus?: CoreContributorListStatus,
): string {
  const base = `/${lang}/dho/${spaceSlug}/core-contributors/person/${encodeURIComponent(
    personSlug,
  )}`;
  if (listStatus == null) return base;
  if (listStatus === 'active') return `${base}?from=list`;
  return `${base}?from=list&status=${listStatus}`;
}

function firstQueryValue(
  value: string | readonly string[] | null | undefined,
): string | undefined {
  if (value == null) return undefined;
  return typeof value === 'string' ? value : value[0];
}

/**
 * Reads the origin from a contributor page's query. Anything but a known
 * `from` is the overview, and `status` counts only together with it. An
 * unknown tab falls back to Active, as it does on the list.
 */
export function parseCoreContributorDetailOrigin(query: {
  from?: string | readonly string[] | null;
  status?: string | readonly string[] | null;
}): CoreContributorDetailOrigin {
  const from = firstQueryValue(query.from);
  if (
    from == null ||
    !(CORE_CONTRIBUTOR_DETAIL_FROM_VALUES as readonly string[]).includes(from)
  ) {
    return CORE_CONTRIBUTOR_DETAIL_DEFAULT_ORIGIN;
  }
  return {
    from: 'list',
    status: parseCoreContributorListStatus(firstQueryValue(query.status)),
  };
}

/** Where the back link on a contributor's page leads. Always inside the space. */
export function spaceCoreContributorDetailBackHref(
  lang: string,
  spaceSlug: string,
  origin: CoreContributorDetailOrigin = CORE_CONTRIBUTOR_DETAIL_DEFAULT_ORIGIN,
): string {
  if (origin.from === 'list') {
    return spaceCoreContributorsHref(lang, spaceSlug, origin.status);
  }
  return `/${lang}/dho/${spaceSlug}/overview`;
}

export function spaceCoreContributorCreateHref(
  lang: string,
  spaceSlug: string,
): string {
  return `/${lang}/dho/${spaceSlug}/agreements/create/core-contributor`;
}
