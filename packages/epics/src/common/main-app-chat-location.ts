import type { Locale } from '@hypha-platform/i18n';

import type { ChatPanelLocation, ChatRoutes } from './chat-panel-inputs';
import { routeSpaceSlugFromLocation } from './get-dho-space-slug-from-pathname';
import { getLocaleFromPath } from './get-locale-from-path';
import { getDhoPathOverview, getSignalPath } from './get-path-function';
import { buildHyphaChatMessageUrl } from './human-chat-panel/human-chat-message-link';
import { buildCallJoinHref } from './human-chat-panel/use-call-join-chime';
import { signalPageSlugFromPath } from './signal-page-slug';
import {
  isConnectionsPath,
  isNetworkAiPath,
  isNetworkPath,
} from './use-is-space-context';

/**
 * The chat panel's location on a main-app page, read from its address.
 * Pathname wins; `params.id` is only a fallback on a real Space address
 * (after leaving a Space the root layout can still expose a stale id).
 */
export function mainAppChatLocation({
  pathname,
  paramId,
}: {
  pathname: string;
  paramId?: string | null;
}): ChatPanelLocation {
  const locale = getLocaleFromPath(pathname);
  const spaceSlug = routeSpaceSlugFromLocation({ pathname, paramId });
  if (spaceSlug) {
    return {
      locale,
      surface: {
        kind: 'space',
        spaceSlug,
        // Match only the tab segment, so a Space slug such as
        // `coherence-team` is not the board.
        coherenceBoard: /^\/[^/]+\/dho\/[^/]+\/coherence(?:\/|$)/.test(
          pathname,
        ),
        signalSlug: signalPageSlugFromPath(pathname),
      },
    };
  }
  if (isConnectionsPath(pathname)) {
    return { locale, surface: { kind: 'member' } };
  }
  if (isNetworkAiPath(pathname)) {
    return {
      locale,
      surface: { kind: 'network', networkPage: isNetworkPath(pathname) },
    };
  }
  return { locale, surface: { kind: 'none' } };
}

/** A call's join path on the origin of the page. */
function callJoinLinkOnPageOrigin(
  target: Parameters<typeof buildCallJoinHref>[0],
): string {
  const path = buildCallJoinHref(target);
  return typeof window !== 'undefined'
    ? `${window.location.origin}${path}`
    : path;
}

/** Main-app links: the Space and signal pages of this app, on this origin. */
export function mainAppChatRoutes({
  pathname,
  locale,
  navigate,
}: {
  pathname: string;
  locale: string;
  navigate: (href: string) => void;
}): ChatRoutes {
  const lang = locale as Locale;
  return {
    spaceOverview: (spaceSlug) => getDhoPathOverview(lang, spaceSlug),
    signal: (spaceSlug, signalSlug) =>
      getSignalPath(lang, spaceSlug, signalSlug),
    messageLink: ({ roomId, messageId, signalSlug }) =>
      buildHyphaChatMessageUrl(pathname, roomId, messageId, signalSlug),
    navigate,
    callJoinLink: callJoinLinkOnPageOrigin,
    openCallJoin: (href) => window.location.assign(href),
  };
}
