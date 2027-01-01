// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  markPendingLoginEntry,
  peekPendingLoginEntry,
  saveAuthReturnPath,
} from '@hypha-platform/authentication';

const nav = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock('next/navigation', () => ({
  useParams: () => ({ lang: 'en' }),
  useRouter: () => ({ replace: nav.replace }),
}));
vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate: vi.fn(async () => undefined) }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: 'jwt-sentinel' }),
}));
vi.mock('../use-people-file-uploads', () => ({
  usePeopleFileUploads: () => ({ upload: vi.fn(), isUploading: false }),
}));
vi.mock('@hypha-platform/authentication', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hypha-platform/authentication')>()),
  useAuthentication: () => ({
    getAccessToken: async () => 'jwt-sentinel',
    setLoggingIn: vi.fn(),
    user: { id: 'privy-user-sentinel' },
  }),
}));

import { useCreateProfile } from '../use-create-profile';

const PROFILE = { id: 987_654_321, slug: 'new-member-sentinel' };

async function createProfile() {
  const { result } = renderHook(() => useCreateProfile());
  await act(async () => {
    await result.current.createProfile({
      name: 'Ada',
      surname: 'Lovelace',
    } as Parameters<typeof result.current.createProfile>[0]);
  });
}

describe('useCreateProfile', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    nav.replace.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ profile: PROFILE })),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens Home after signup and ends the sign-in entry', async () => {
    markPendingLoginEntry();
    await createProfile();
    expect(nav.replace).toHaveBeenCalledWith('/en/home');
    expect(peekPendingLoginEntry()).toBe(false);
  });

  it('returns to the space invite the person opened before signing up', async () => {
    markPendingLoginEntry();
    saveAuthReturnPath(
      '/en/dho/hypha-energy/overview',
      '?invite=invite-token-sentinel',
    );
    await createProfile();
    expect(nav.replace).toHaveBeenCalledWith(
      '/en/dho/hypha-energy/overview?invite=invite-token-sentinel',
    );
    expect(peekPendingLoginEntry()).toBe(false);
  });
});
