/**
 * Leaving a pipeline item should close the right-panel chat only when that
 * panel is still the discussion opened for this item.
 */
export function shouldClosePipelineDetailChat(args: {
  mode: string | null | undefined;
  channel: string | null | undefined;
  chatSlug: string | null | undefined;
  dealId: number;
}): boolean {
  if (!Number.isInteger(args.dealId) || args.dealId <= 0) return false;
  if (args.mode !== 'coherence') return false;
  if (args.channel !== 'pipeline') return false;
  return (args.chatSlug?.trim() ?? '') === String(args.dealId);
}
