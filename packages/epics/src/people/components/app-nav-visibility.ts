/**
 * Messages stays in the app chrome for every persona (including funders /
 * investors). The spaces screen stays for everyone except investors and members.
 */
export function shouldShowMessagesNav(_orientation: string | null | undefined) {
  return true;
}

export function shouldShowSpacesScreen(orientation: string | null | undefined) {
  return orientation !== 'investor' && orientation !== 'member';
}

export function isMessagesNavHref(href: string | undefined) {
  return Boolean(href?.includes('/messages'));
}

export function isSpacesNavHref(href: string | undefined) {
  if (!href) return false;
  // Spaces tab may target /my-spaces (list) or a membership /dho/... (skip list).
  return href.includes('/my-spaces') || /\/dho\/[^/?#]+/.test(href);
}
