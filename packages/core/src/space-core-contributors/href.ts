import type { CoreContributorListStatus } from './list';

export function spaceCoreContributorsHref(
  lang: string,
  spaceSlug: string,
  status: CoreContributorListStatus = 'active',
): string {
  const base = `/${lang}/dho/${spaceSlug}/core-contributors`;
  if (status === 'active') return base;
  return `${base}?status=${status}`;
}

export function spaceCoreContributorDetailHref(
  lang: string,
  spaceSlug: string,
  personSlug: string,
): string {
  return `/${lang}/dho/${spaceSlug}/core-contributors/person/${encodeURIComponent(
    personSlug,
  )}`;
}

export function spaceCoreContributorCreateHref(
  lang: string,
  spaceSlug: string,
): string {
  return `/${lang}/dho/${spaceSlug}/agreements/create/core-contributor`;
}
