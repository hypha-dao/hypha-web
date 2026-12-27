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
