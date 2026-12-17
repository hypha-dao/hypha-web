// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  isLoading: false,
  openLoginModal: vi.fn(),
  getAccessToken: vi.fn(async () => 'token'),
  logout: vi.fn(),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => auth,
}));
vi.mock('@hypha-platform/auth-server/client', () => ({
  AUTH_SERVER_API_BASE_PATH: '/auth/api',
}));
vi.mock('next-intl', () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock('../../_lib/frame', () => ({
  AuthFrame: ({ children }: { children: React.ReactNode }) => children,
  AuthCard: ({ children }: { children: React.ReactNode }) => children,
  AuthTitle: ({ children }: { children: React.ReactNode }) => children,
}));

import { LoginClient } from '../login-client';

const signIn = vi.fn(async () => new Response('{}', { status: 500 }));
beforeEach(() => {
  vi.stubGlobal('fetch', signIn);
  signIn.mockClear();
  auth.logout.mockClear();
  auth.isAuthenticated = true;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the login page', () => {
  it('signs a person with a live wallet session in at once', async () => {
    await act(async () => void render(<LoginClient next="/auth/apps" />));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('switching: signs the current account out first, then signs the next one in', async () => {
    const page = <LoginClient next="/auth/apps" switching />;
    let rerender!: (ui: React.ReactElement) => void;
    await act(async () => void ({ rerender } = render(page)));
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(signIn).not.toHaveBeenCalled();
    const again = () => <LoginClient next="/auth/apps" switching />;
    auth.isAuthenticated = false;
    await act(async () => rerender(again()));
    expect(signIn).not.toHaveBeenCalled();
    auth.isAuthenticated = true;
    await act(async () => rerender(again()));
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });
});
