import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let requestHeaders = new Map<string, string>();

vi.mock('next/headers', () => ({ headers: async () => requestHeaders }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (k: string) => k,
}));
vi.mock('@hypha-platform/i18n', () => ({ routing: { locales: ['en'] } }));
vi.mock('@hypha-platform/epics', () => ({
  SpaceAccentPortalBridge: ({ children }: { children: React.ReactNode }) =>
    children,
  SpaceThemePreviewProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  SpaceThemeDocumentStyle: () => null,
  SpaceThemeFrame: ({ children }: { children: React.ReactNode }) => children,
  SpaceCreatedOnText: () => null,
  isSafeImageUrl: () => true,
}));
vi.mock('@hypha-platform/core/space/theme', () => ({
  resolveSpaceThemePaint: () => null,
}));
vi.mock('@hypha-platform/core/client', () => ({
  DEFAULT_SPACE_AVATAR_IMAGE: '/avatar.png',
  DEFAULT_SPACE_LEAD_IMAGE: '/lead.png',
  fetchSpaceDetails: vi.fn(),
  fetchSpaceProposalsIds: vi.fn(),
}));
vi.mock('@hypha-platform/feature-flags', () => ({
  getEnableCoherence: async () => true,
  getEnableSpaceMemory: async () => false,
}));
vi.mock('@hypha-platform/ui-utils', () => ({
  canConvertToBigInt: () => false,
}));
vi.mock('@hypha-platform/ui', () => ({ Container: () => null }));
vi.mock('@web/app/(main)/[lang]/dho/[id]/_components/live-space-hero', () => ({
  LiveSpaceHero: () => null,
}));
vi.mock('@web/app/(main)/[lang]/_shared/space-accent.css', () => ({}));
vi.mock('@web/lib/white-label', () => ({
  WL_AUTH_HEADER: 'auth',
  WL_MODE_HEADER: 'mode',
  WL_SPACE_HEADER: 'space',
  // A frame never signs in, whatever the request carries.
  authKindFor: (mode: string, config: unknown) =>
    mode === 'host' && config ? 'privy' : 'anonymous',
  readAuthConfigHeader: (value: string | undefined) => value ?? null,
}));
vi.mock('@web/components/white-label/auth-control', () => ({
  WhiteLabelSignOutReload: () => null,
}));
vi.mock('@web/components/white-label/chat-panel', () => ({
  WhiteLabelChatPanel: () => null,
}));
vi.mock('@web/components/white-label/shell', () => ({
  WhiteLabelShell: () => null,
}));
vi.mock('../../../../_lib/space', () => ({
  getWhiteLabelSpace: async () => ({ title: 'Acme', web3SpaceId: null }),
}));
vi.mock('../../../../_lib/tabs', () => ({
  getSpaceTabs: async () => ['overview', 'members'],
}));

import { WhiteLabelShell } from '@web/components/white-label/shell';
import WhiteLabelSpaceLayout from '../layout';

type Element = React.ReactElement<Record<string, unknown>>;

/** The shell element the layout returns, with the props it was given. */
async function shellProps(mode: 'host' | 'embed', auth?: string) {
  requestHeaders = new Map([
    ['space', 's'],
    ['mode', mode],
    ...(auth ? [['auth', auth] as const] : []),
  ]);
  const tree = (await WhiteLabelSpaceLayout({
    children: null,
    params: Promise.resolve({ id: 's', lang: 'en' }),
  })) as Element;
  const shell = findShell(tree);
  expect(shell?.type).toBe(WhiteLabelShell);
  return shell?.props ?? {};
}

/** The theme style sits beside the frame, so the shell is not the only child. */
function findShell(node: React.ReactNode): Element | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findShell(child);
      if (found) return found;
    }
    return undefined;
  }
  const element = node as Element;
  if (element.type === WhiteLabelShell) return element;
  return findShell(element.props?.children as React.ReactNode);
}

describe('white-label Space layout', () => {
  beforeEach(() => {
    // The app's JSX is compiled for Next; the layout is called as a function.
    vi.stubGlobal('React', React);
    requestHeaders = new Map();
  });

  it('the frame renders the shell, without the account control', async () => {
    const props = await shellProps('embed', 'login-settings');
    expect(props.showAuthControl).toBe(false);
    expect(props.hasMenu).toBe(true);
    expect(props.title).toBe('Acme');
  });

  it('a host renders the same shell; the account control needs login settings', async () => {
    expect((await shellProps('host')).showAuthControl).toBe(false);
    expect((await shellProps('host', 'login-settings')).showAuthControl).toBe(
      true,
    );
  });
});
