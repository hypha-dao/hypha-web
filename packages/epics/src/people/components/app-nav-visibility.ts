/**
 * App chrome (Messages, Spaces, …) is the same for every persona.
 * `primaryOrientation` may still flavour content later; it no longer hides nav.
 * Space screen show/hide/order lives in space configuration.
 */
export function shouldShowMessagesNav(_orientation?: string | null) {
  return true;
}

export function shouldShowSpacesScreen(_orientation?: string | null) {
  return true;
}

export function isMessagesNavHref(href: string | undefined) {
  return Boolean(href?.includes('/messages'));
}

export function isSpacesNavHref(href: string | undefined) {
  if (!href) return false;
  // Spaces tab may target /my-spaces (list) or a membership /dho/... (skip list).
  return href.includes('/my-spaces') || /\/dho\/[^/?#]+/.test(href);
}
