import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (globalThis as { React?: unknown }).React = require('react');
  return { canLogin: true, isAuthenticated: false, isLoading: false };
});

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    login: () => undefined,
    canLogin: auth.canLogin,
    isAuthenticated: auth.isAuthenticated,
    isLoading: auth.isLoading,
  }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));
vi.mock('../my-connections', () => ({
  MyConnections: () => <p>inbox</p>,
  MessagesInboxShellSkeleton: () => <p>loading-messages</p>,
}));

import { SpaceMessagesBody } from '../space-messages-body';
import { ActionCapabilitiesProvider } from '../../../common/action-capabilities';

describe('SpaceMessagesBody', () => {
  beforeEach(() => {
    auth.canLogin = true;
    auth.isAuthenticated = false;
    auth.isLoading = false;
  });

  it('signed out: the screen stays open and asks only for the person’s conversations', () => {
    const html = renderToStaticMarkup(
      <SpaceMessagesBody spaceSlug="ponta-do-sol-energy-community" />,
    );
    expect(html).toContain('signInForSpaceMessages');
    expect(html).toContain('signIn');
    expect(html).toContain('getStarted');
    expect(html).not.toContain('accessDeniedNotLoggedIn');
    expect(html).not.toContain('inbox');
  });

  it('without login on this host: a plain note, no buttons', () => {
    auth.canLogin = false;
    const html = renderToStaticMarkup(
      <SpaceMessagesBody spaceSlug="ponta-do-sol-energy-community" />,
    );
    expect(html).toContain('accessDeniedReadOnly');
    expect(html).not.toContain('<button');
  });

  it('hides Get started where that action is off', () => {
    const html = renderToStaticMarkup(
      <ActionCapabilitiesProvider
        value={{
          unsupportedActions: 'hide',
          fullAppOrigin: 'https://app.example',
          pipelineData: true,
          voteLive: false,
        }}
      >
        <SpaceMessagesBody spaceSlug="ponta-do-sol-energy-community" />
      </ActionCapabilitiesProvider>,
    );
    expect(html).toContain('signIn');
    expect(html).not.toContain('getStarted');
  });

  it('signed in: the conversation list', () => {
    auth.isAuthenticated = true;
    const html = renderToStaticMarkup(
      <SpaceMessagesBody spaceSlug="ponta-do-sol-energy-community" />,
    );
    expect(html).toContain('inbox');
    expect(html).not.toContain('signInForSpaceMessages');
  });
});
