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
