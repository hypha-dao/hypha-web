import { describe, expect, it, vi } from 'vitest';

/** Only the locale list is read here; the package index also loads the Next middleware. */
vi.mock('@hypha-platform/i18n', () => ({
  routing: { locales: ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'] },
}));

import { signalDetailPath } from '../../coherence/lib/signal-detail-path';
import {
  getDhoSpaceSlugFromPathname,
  routeSpaceSlugFromLocation,
} from '../get-dho-space-slug-from-pathname';
import { getLocaleFromPath } from '../get-locale-from-path';
import { getDhoPathOverview, getSignalPath } from '../get-path-function';
import { buildHyphaChatMessageUrl } from '../human-chat-panel/human-chat-message-link';
import { signalPageSlugFromPath } from '../signal-page-slug';
import { isNetworkAiPath } from '../use-is-space-context';
import {
  CHAT_PANEL_LOCATION_CASES,
  withoutOrigin,
  type ChatPanelLinkFacts,
  type ChatPanelPageFacts,
} from './chat-panel-location.fixtures';

/**
 * Characterization: how the chat side panel reads the main-app address
 * today (`HumanRightPanel`, `HumanChatRightPanel`, its header and message
 * menu), written with the same helpers and expressions. The location
 * contract must give the same answers for every case.
 */
function pageFactsFromAddress(
  pathname: string,
  paramId: string | null | undefined,
): ChatPanelPageFacts {
  return {
    locale: getLocaleFromPath(pathname),
    routeSpaceSlug: routeSpaceSlugFromLocation({
      pathname,
      paramId: typeof paramId === 'string' ? paramId : null,
    }),
    contextSpaceSlug: getDhoSpaceSlugFromPathname(pathname) || '',
    isConnectionsPage: /^\/[^/]+\/(?:messages|connections)(?:\/|$)/.test(
      pathname,
    ),
    onNetworkShell: isNetworkAiPath(pathname),
    onNetworkPage: /^\/[^/]+\/network(?:\/|$)/.test(pathname),
    signalPageSlug: signalPageSlugFromPath(pathname),
    onCoherenceBoard: /^\/[^/]+\/dho\/[^/]+\/coherence(?:\/|$)/.test(pathname),
  };
}

function linkFactsFromAddress(
  pathname: string,
  routeSpaceSlug: string,
): ChatPanelLinkFacts {
  const lang = getLocaleFromPath(pathname);
  return {
    spaceOverview: routeSpaceSlug
      ? getDhoPathOverview(lang, routeSpaceSlug)
      : null,
    signal: routeSpaceSlug
      ? getSignalPath(lang, routeSpaceSlug, 'sig-1')
      : null,
    messageLink: withoutOrigin(
      buildHyphaChatMessageUrl(pathname, '!room', '$evt', null),
    ),
    signalMessageLink: withoutOrigin(
      buildHyphaChatMessageUrl(pathname, '!room', '$evt', 'sig-1'),
    ),
  };
}

describe('chat panel reading of main-app addresses (characterization)', () => {
  it.each(CHAT_PANEL_LOCATION_CASES)('$name', (testCase) => {
    const page = pageFactsFromAddress(testCase.pathname, testCase.paramId);
    expect(page).toEqual(testCase.page);
    expect(
      linkFactsFromAddress(testCase.pathname, page.routeSpaceSlug),
    ).toEqual(testCase.links);
  });

  it('builds signal item links with the signal page path', () => {
    expect(signalDetailPath('en', 'alpha', 'sig-1')).toBe(
      getSignalPath('en', 'alpha', 'sig-1'),
    );
  });
});
