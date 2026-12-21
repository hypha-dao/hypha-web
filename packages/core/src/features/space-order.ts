/**
 * The order of a list of spaces read page by page (#2785): by title, then slug. A slug is unique, so
 * no two spaces are equal and a position always means the same place. Sorted here and not in the
 * database, so every channel's source gives the same order whatever its collation.
 */
export type SpacePosition = { title: string; slug: string };

const titles = new Intl.Collator('en');

export function comparePositions(a: SpacePosition, b: SpacePosition): number {
  const byTitle = titles.compare(a.title, b.title);
  if (byTitle !== 0) return byTitle;
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/** The spaces in order, from the first one after `after`. */
export function spacesAfter<T extends SpacePosition>(
  spaces: readonly T[],
  after: SpacePosition | null,
): T[] {
  const rest = after
    ? spaces.filter((space) => comparePositions(space, after) > 0)
    : [...spaces];
  return rest.sort(comparePositions);
}
