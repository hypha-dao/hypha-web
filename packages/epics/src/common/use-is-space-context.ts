'use client';

import { useParams, usePathname } from 'next/navigation';

import { getDhoSpaceSlugFromPathname } from './get-dho-space-slug-from-pathname';

/**
 * Returns true when the current route is inside a space context
 * (i.e. /[lang]/dho/[id]/...).
 *
 * Prefer pathname when `useParams().id` is missing — the AI panel mounts in
 * the root layout where nested dynamic params are not always populated.
 */
export function useIsSpaceContext(): boolean {
  const params = useParams<{ id?: string }>();
  const pathname = usePathname();
  return Boolean(params?.id ?? getDhoSpaceSlugFromPathname(pathname));
}

/**
 * `/{lang}/home` and its SEE ALL pages (`/home/proposals`, `/home/calls`, …),
 * including the earlier `/{lang}/my-dashboard` address. Same shell as Home so
 * short lists still pin the site footer via the layout `mb-auto` gap.
 */
export function isMemberHomePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/(?:my-dashboard|home)(?:\/|$)/.test(pathname);
}

/**
 * Exact member Home feed only (`/{lang}/home`), not SEE ALL list pages.
 * Mycelium wash and other feed-only chrome use this so list pages keep a
 * normal background and the sticky footer is not covered by the wash paint.
 */
export function isMemberHomeFeedPath(
  pathname: string | null | undefined,
): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/(?:my-dashboard|home)\/?$/.test(pathname);
}

/** `/{lang}/my-spaces`. A space slug of "my-spaces" does not match. */
export function isMySpacesPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/my-spaces(?:\/|$)/.test(pathname);
}

/** `/{lang}/my-wallet`. */
export function isMyWalletPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/my-wallet(?:\/|$)/.test(pathname);
}

/** Home, messages, my spaces, and my wallet, plus a space and the network. */
export function showsHumanChatIcon(
  pathname: string | null | undefined,
  inSpace: boolean,
  onNetwork: boolean,
): boolean {
  return (
    inSpace ||
    onNetwork ||
    isMemberHomePath(pathname) ||
    isConnectionsPath(pathname) ||
    isMySpacesPath(pathname) ||
    isMyWalletPath(pathname)
  );
}

/** `/{lang}/messages`, and the old `/{lang}/connections` address. */
export function isConnectionsPath(
  pathname: string | null | undefined,
): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/(?:messages|connections)(?:\/|$)/.test(pathname);
}

/** `/{lang}/network` and its sections. A space slug of "network" does not match. */
export function isNetworkPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return /^\/[^/]+\/network(?:\/|$)/.test(pathname);
}

/**
 * Member/network screens that share one Network AI discussion
 * (home, messages, wallet, my spaces, network). Space/ecosystem is separate.
 */
export function isNetworkAiPath(pathname: string | null | undefined): boolean {
  return (
    isMemberHomePath(pathname) ||
    isConnectionsPath(pathname) ||
    isMyWalletPath(pathname) ||
    isMySpacesPath(pathname) ||
    isNetworkPath(pathname)
  );
}

export function useIsNetworkContext(): boolean {
  const pathname = usePathname();
  return isNetworkPath(pathname);
}
