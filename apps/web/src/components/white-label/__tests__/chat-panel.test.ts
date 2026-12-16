import { describe, expect, it, vi } from 'vitest';

/** Only the locale list is read here; the package index also loads the Next middleware. */
vi.mock('@hypha-platform/i18n', () => ({
  routing: { locales: ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'] },
}));
// Only `signalPath` is read; the client index loads much more.
vi.mock('@hypha-platform/core/client', async () => ({
  signalPath: (
    await import('../../../../../../packages/core/src/coherence/signal-path')
  ).signalPath,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@web/hooks/use-members', () => ({ useMembers: vi.fn() }));
vi.mock('../white-label-provider', () => ({ useWhiteLabel: () => null }));
// The panel's contract and the main-app links, without the package index.
vi.mock('@hypha-platform/epics', async () => {
  const location = await import(
    '../../../../../../packages/epics/src/common/main-app-chat-location'
  );
  const inputs = await import(
    '../../../../../../packages/epics/src/common/chat-panel-inputs'
  );
  const chime = await import(
    '../../../../../../packages/epics/src/common/human-chat-panel/use-call-join-chime'
  );
  return {
    ...inputs,
    buildCallJoinHref: chime.buildCallJoinHref,
    mainAppChatRoutes: location.mainAppChatRoutes,
    ChatSidePanel: () => null,
    HumanRightPanel: () => null,
    useHumanChatPanel: () => ({}),
  };
});

import {
  ALL_CHAT_PANEL_CAPABILITIES,
  resolveChatPanelCapabilities,
} from '@hypha-platform/epics';
import {
  WHITE_LABEL_CHAT_CAPABILITIES,
  whiteLabelChatLocation,
  whiteLabelChatRoutes,
} from '../chat-panel';

describe('the chat on a host', () => {
  it('is always on this Space, never the Messages page or the network', () => {
    expect(whiteLabelChatLocation('de', 'alpha')).toEqual({
      locale: 'de',
      surface: {
        kind: 'space',
        spaceSlug: 'alpha',
        coherenceBoard: false,
        signalSlug: null,
      },
    });
  });

  it('leaves out the scope choice, the ecosystem room, network-wide people search, agent replies, calls, call capture and notification settings', () => {
    expect(resolveChatPanelCapabilities(WHITE_LABEL_CHAT_CAPABILITIES)).toEqual(
      {
        everywhereScope: false,
        ecosystemRoom: false,
        newConversation: true,
        networkPeopleSearch: false,
        mentions: true,
        agentReplies: false,
        calls: false,
        callCapture: false,
        notificationSettings: false,
      },
    );
    // Every feature the panel knows is decided here.
    expect(Object.keys(WHITE_LABEL_CHAT_CAPABILITIES).sort()).toEqual(
      Object.keys(ALL_CHAT_PANEL_CAPABILITIES).sort(),
    );
  });

  it('item links keep the main-app shape, for the link guard to map', () => {
    const routes = whiteLabelChatRoutes({
      lang: 'en',
      spaceSlug: 'alpha',
      fullAppOrigin: 'https://app.example',
      navigate: () => {},
    });
    expect(routes.signal('alpha', 'sig-1')).toBe(
      '/en/dho/alpha/coherence/signal/sig-1',
    );
    expect(routes.spaceOverview('alpha')).toBe('/en/dho/alpha/overview');
  });

  it('a copied message link opens the full app, in the Space or the signal', () => {
    const routes = whiteLabelChatRoutes({
      lang: 'en',
      spaceSlug: 'alpha',
      fullAppOrigin: 'https://app.example',
      navigate: () => {},
    });
    expect(routes.messageLink({ roomId: '!room', messageId: '$evt' })).toBe(
      'https://app.example/en/dho/alpha?msg=%24evt',
    );
    expect(
      routes.messageLink({
        roomId: '!room',
        messageId: '$evt',
        signalSlug: 'sig-1',
      }),
    ).toBe(
      'https://app.example/en/dho/alpha/coherence/signal/sig-1?msg=%24evt',
    );
  });

  it('follows links with the given navigate function', () => {
    const navigate = vi.fn();
    whiteLabelChatRoutes({
      lang: 'en',
      spaceSlug: 'alpha',
      fullAppOrigin: 'https://app.example',
      navigate,
    }).navigate('/en/dho/alpha/members');
    expect(navigate).toHaveBeenCalledWith('/en/dho/alpha/members');
  });

  it("a call's join link in a notification opens the full app, in the Space or the signal", () => {
    const routes = whiteLabelChatRoutes({
      lang: 'en',
      spaceSlug: 'alpha',
      fullAppOrigin: 'https://app.example',
      navigate: () => {},
    });
    expect(
      routes.callJoinLink({ lang: 'en', spaceSlug: 'alpha', roomId: '!room' }),
    ).toBe('https://app.example/en/dho/alpha?joinCall=1');
    expect(
      routes.callJoinLink({
        lang: 'en',
        spaceSlug: 'alpha',
        roomId: '!room',
        signalSlug: 'sig-1',
      }),
    ).toBe(
      'https://app.example/en/dho/alpha/coherence/signal/sig-1?joinCall=1',
    );
  });

  it("follows a call's join path with the link guard's navigate, not a page load", () => {
    const navigate = vi.fn();
    whiteLabelChatRoutes({
      lang: 'en',
      spaceSlug: 'alpha',
      fullAppOrigin: 'https://app.example',
      navigate,
    }).openCallJoin('/en/dho/alpha?joinCall=1');
    expect(navigate).toHaveBeenCalledWith('/en/dho/alpha?joinCall=1');
  });
});
