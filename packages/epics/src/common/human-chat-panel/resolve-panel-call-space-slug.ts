/**
 * #2955 P2-2: the space a call started from the panel belongs to (and the slug the panel binds to
 * the call dock).
 *
 * The panel's display slug is route first. For a channel opened from Messages (coherence mode with
 * its own space), that pairs the channel's room with the page being browsed, so a call would be
 * fixed to the wrong space at join. Calls use the channel's own space instead. The display slug is
 * not changed.
 */
export function resolvePanelCallSpaceSlug({
  mode,
  isDirectConversation,
  isNetworkSpaceChat,
  coherenceSpaceSlug,
  routeSpaceSlug,
  coherencePublic,
}: {
  mode: 'space' | 'coherence' | string;
  isDirectConversation: boolean;
  isNetworkSpaceChat: boolean;
  coherenceSpaceSlug: string | null | undefined;
  routeSpaceSlug: string | null | undefined;
  coherencePublic: boolean;
}): string | null {
  const channelSpace = coherenceSpaceSlug?.trim() || null;
  const routeSpace = routeSpaceSlug?.trim() || null;

  // A person-to-person room has no space, whatever page is open.
  if (isDirectConversation) {
    return null;
  }
  // A channel opened from Messages belongs to its own space, not the browsed page's.
  if (mode === 'coherence' && channelSpace) {
    return channelSpace;
  }
  // The shared network room has no space: never a leftover channel slug, or the call would be
  // fixed to that space for its whole length.
  if (isNetworkSpaceChat) {
    return null;
  }
  // The panel's display slug (unchanged): public chat prefers the opened space, everything else
  // is route first.
  const displaySlug = coherencePublic
    ? channelSpace || routeSpace
    : routeSpace || channelSpace;
  return displaySlug || null;
}
