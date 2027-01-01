/**
 * The space named under a thread's title in the chat panel header, next to
 * that space's mark. Nothing where the header shows no space mark (a direct
 * chat, the network room), and nothing where the title already is the space
 * (its own room, its ecosystem room).
 */
export function chatHeaderSpaceName({
  showsSpaceMark,
  title,
  spaceTitle,
}: {
  /** The header shows the space's mark before the title. */
  showsSpaceMark: boolean;
  title: string | null | undefined;
  spaceTitle: string | null | undefined;
}): string | undefined {
  if (!showsSpaceMark) return undefined;
  const space = spaceTitle?.trim();
  if (!space) return undefined;
  const shown = title?.trim() ?? '';
  if (shown.toLocaleLowerCase() === space.toLocaleLowerCase()) return undefined;
  return space;
}
