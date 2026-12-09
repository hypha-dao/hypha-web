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

/**
 * Pipeline threads opened from Messages can belong to another space than the
 * current route. Prefer the thread's own space so the card team is the right
 * one; fall back to the route slug when the thread did not carry a space.
 */
export function pipelineDealLookupSpaceSlug(args: {
  isPipelineThread: boolean;
  pipelineDealId: number;
  coherenceSpaceSlug?: string | null;
  spaceSlug?: string | null;
}): string | undefined {
  if (
    !args.isPipelineThread ||
    !Number.isInteger(args.pipelineDealId) ||
    args.pipelineDealId <= 0
  ) {
    return undefined;
  }
  return args.coherenceSpaceSlug?.trim() || args.spaceSlug?.trim() || undefined;
}

/** Owner, account manager, and teammates who can interact in the item's room. */
export function dealChatTeamPersonIds(deal: {
  ownerId: number;
  accountManagerId: number | null;
  teamMemberIds: readonly number[];
}): number[] {
  return [
    ...new Set(
      [deal.ownerId, deal.accountManagerId ?? 0, ...deal.teamMemberIds].filter(
        (id) => Number.isInteger(id) && id > 0,
      ),
    ),
  ];
}
