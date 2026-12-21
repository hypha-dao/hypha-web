/**
 * Soft-navigation fallback for the shared `[tab]` drawers. Return nothing so
 * a screen change can clear Configure Space. This stays separate from the
 * index page, which rejects an unknown tab with not-found.
 */
export default function TabAsideDefault() {
  return null;
}
