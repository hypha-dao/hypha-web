/** Tokens issued by this space come first. Everything else keeps its order. */
export function spaceRelevantAssetsFirst<
  T extends { space?: { slug?: string | null } | null },
>(assets: readonly T[], spaceSlug: string | null | undefined): T[] {
  const wanted = spaceSlug?.trim().toLowerCase() ?? '';
  if (!wanted) return [...assets];
  const relevant: T[] = [];
  const rest: T[] = [];
  for (const asset of assets) {
    const slug = asset.space?.slug?.trim().toLowerCase() ?? '';
    if (slug === wanted) relevant.push(asset);
    else rest.push(asset);
  }
  return [...relevant, ...rest];
}
