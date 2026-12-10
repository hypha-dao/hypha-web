/**
 * Height of the ecosystem diagram stage.
 * A deep tree wants a square, but that square must stop at the footer.
 * The diagram scales into the returned slot instead of painting through it.
 */
export function stageHeightWithinFooter({
  room,
  stageWidth,
  footerClearance,
  wantsSquare,
  maxPx,
}: {
  room: number;
  stageWidth: number;
  footerClearance: number | null;
  wantsSquare: boolean;
  maxPx: number;
}): number {
  let next = room;
  if (wantsSquare) next = Math.max(next, stageWidth);
  if (footerClearance != null) next = Math.min(next, footerClearance);
  if (next < 64) {
    next = footerClearance != null ? Math.max(0, footerClearance) : stageWidth;
  }
  return Math.min(Math.round(next), maxPx);
}
