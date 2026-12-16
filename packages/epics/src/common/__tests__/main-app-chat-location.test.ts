import { afterEach, describe, expect, it, vi } from 'vitest';

/** Only the locale list is read here; the package index also loads the Next middleware. */
vi.mock('@hypha-platform/i18n', () => ({
  routing: { locales: ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'] },
}));

import {
  ALL_CHAT_PANEL_CAPABILITIES,
  chatLocationSignalSlug,
  chatLocationSpaceSlug,
  isChatCoherenceBoard,
  isChatMessagesPage,
  isChatNetworkPage,
  isChatNetworkShell,
  resolveChatPanelCapabilities,
  type ChatPanelLocation,
} from '../chat-panel-inputs';
import {
  mainAppChatLocation,
  mainAppChatRoutes,
} from '../main-app-chat-location';
import {
  CHAT_PANEL_LOCATION_CASES,
  withoutOrigin,
  type ChatPanelLinkFacts,
  type ChatPanelPageFacts,
} from './chat-panel-location.fixtures';

/** What the panel derives from the location it is given. */
function pageFactsFromLocation(
  location: ChatPanelLocation,
): ChatPanelPageFacts {
  const spaceSlug = chatLocationSpaceSlug(location);
  return {
    locale: location.locale,
    routeSpaceSlug: spaceSlug,
    contextSpaceSlug: spaceSlug,
    isConnectionsPage: isChatMessagesPage(location),
    onNetworkShell: isChatNetworkShell(location),
    onNetworkPage: isChatNetworkPage(location),
    signalPageSlug: chatLocationSignalSlug(location),
    onCoherenceBoard: isChatCoherenceBoard(location),
  };
}

describe('main-app chat panel location', () => {
  it.each(CHAT_PANEL_LOCATION_CASES)(
    '$name gives the characterized answers',
    (testCase) => {
      const location = mainAppChatLocation({
        pathname: testCase.pathname,
        paramId: testCase.paramId,
      });
      const page = pageFactsFromLocation(location);
      expect(page).toEqual(testCase.page);

      const routes = mainAppChatRoutes({
        pathname: testCase.pathname,
        locale: location.locale,
        navigate: () => {},
      });
      const slug = page.routeSpaceSlug;
      const links: ChatPanelLinkFacts = {
        spaceOverview: slug ? routes.spaceOverview(slug) : null,
        signal: slug ? routes.signal(slug, 'sig-1') : null,
        messageLink: withoutOrigin(
          routes.messageLink({ roomId: '!room', messageId: '$evt' }),
        ),
        signalMessageLink: withoutOrigin(
          routes.messageLink({
            roomId: '!room',
            messageId: '$evt',
            signalSlug: 'sig-1',
          }),
        ),
      };
      expect(links).toEqual(testCase.links);
    },
  );

  it('names the surface for each kind of page', () => {
    expect(
      mainAppChatLocation({ pathname: '/en/dho/alpha/messages' }).surface,
    ).toEqual({
      kind: 'space',
      spaceSlug: 'alpha',
      coherenceBoard: false,
      signalSlug: null,
    });
    expect(mainAppChatLocation({ pathname: '/en/messages' }).surface).toEqual({
      kind: 'member',
    });
    expect(mainAppChatLocation({ pathname: '/en/network' }).surface).toEqual({
      kind: 'network',
      networkPage: true,
    });
    expect(mainAppChatLocation({ pathname: '/en/home' }).surface).toEqual({
      kind: 'network',
      networkPage: false,
    });
    expect(
      mainAppChatLocation({ pathname: '/en/profile/someone' }).surface,
    ).toEqual({ kind: 'none' });
  });

  it('follows links with the given navigate function', () => {
    const navigate = vi.fn();
    const routes = mainAppChatRoutes({
      pathname: '/en/dho/alpha',
      locale: 'en',
      navigate,
    });
    routes.navigate('/en/dho/beta/overview');
    expect(navigate).toHaveBeenCalledWith('/en/dho/beta/overview');
  });
});

describe('main-app call links', () => {
  const routes = () =>
    mainAppChatRoutes({
      pathname: '/en/dho/alpha',
      locale: 'en',
      navigate: () => {},
    });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('joins a Space call on the page origin', () => {
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example', assign: vi.fn() },
    });
    expect(
      routes().callJoinLink({ lang: 'en', spaceSlug: 'alpha', roomId: '!r' }),
    ).toBe('https://app.example/en/dho/alpha?joinCall=1');
  });

  it("joins a signal call on the signal's page", () => {
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example', assign: vi.fn() },
    });
    expect(
      routes().callJoinLink({
        lang: 'de',
        spaceSlug: 'alpha',
        roomId: '!r',
        signalSlug: 'sig-1',
      }),
    ).toBe(
      'https://app.example/de/dho/alpha/coherence/signal/sig-1?joinCall=1',
    );
  });

  it('gives the path alone where there is no window', () => {
    expect(
      routes().callJoinLink({ lang: 'en', spaceSlug: 'alpha', roomId: '!r' }),
    ).toBe('/en/dho/alpha?joinCall=1');
  });

  it('opens a call join with a full page load', () => {
    const assign = vi.fn();
    vi.stubGlobal('window', {
      location: { origin: 'https://app.example', assign },
    });
    routes().openCallJoin('/en/dho/alpha?joinCall=1');
    expect(assign).toHaveBeenCalledWith('/en/dho/alpha?joinCall=1');
  });
});

describe('chat panel capabilities', () => {
  it('shows every feature by default (the main app)', () => {
    expect(resolveChatPanelCapabilities()).toEqual(ALL_CHAT_PANEL_CAPABILITIES);
    expect(Object.values(ALL_CHAT_PANEL_CAPABILITIES).every(Boolean)).toBe(
      true,
    );
  });

  it('leaves out only the features turned off', () => {
    expect(resolveChatPanelCapabilities({ calls: false })).toEqual({
      ...ALL_CHAT_PANEL_CAPABILITIES,
      calls: false,
    });
  });
});
