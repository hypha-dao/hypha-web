// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAuthReturnPath,
  consumeAuthReturnPath,
  isDhoSpaceContextPath,
  peekAuthReturnPath,
  saveAuthReturnPath,
} from '../auth-return-path';
import {
  keepSpaceInviteSearch,
  accountLoginEntryPath,
  resolveAccountEntryPath,
  resolvePostAuthRedirectPath,
  resolvePostAuthRedirectPathOrDefault,
  resolveSignupDestination,
} from '../resolve-post-auth-redirect-path';

describe('auth-return-path', () => {
  beforeEach(() => {
    const session = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => {
        session.set(key, value);
      },
      removeItem: (key: string) => {
        session.delete(key);
      },
      clear: () => session.clear(),
    });
    clearAuthReturnPath();
  });

  it('detects DHO space context paths', () => {
    expect(isDhoSpaceContextPath('/en/dho/hypha/agreements')).toBe(true);
    expect(isDhoSpaceContextPath('/en/network')).toBe(false);
  });

  it('stores and consumes a DHO return path', () => {
    saveAuthReturnPath('/en/dho/hypha/coherence');
    expect(peekAuthReturnPath()).toBe('/en/dho/hypha/coherence');
    expect(consumeAuthReturnPath()).toBe('/en/dho/hypha/coherence');
    expect(peekAuthReturnPath()).toBeNull();
  });

  it('keeps a space link when a later page is not a space', () => {
    saveAuthReturnPath('/en/dho/hypha/coherence');
    saveAuthReturnPath('/en/network');
    expect(peekAuthReturnPath()).toBe('/en/dho/hypha/coherence');
  });

  it('keeps invite, layout, language, and appearance on the stored return path', () => {
    saveAuthReturnPath(
      '/en/dho/hypha/overview',
      '?invite=invite-token-sentinel&layout=focus&lang=de&theme=dark&utm=drop',
    );
    expect(peekAuthReturnPath()).toBe(
      '/en/dho/hypha/overview?invite=invite-token-sentinel&layout=focus&lang=de&theme=dark',
    );
  });

  it('drops an invite appearance or language that is not a real choice', () => {
    saveAuthReturnPath(
      '/en/dho/hypha/overview',
      '?invite=invite-token-sentinel&layout=focus&lang=xx&theme=blue',
    );
    expect(peekAuthReturnPath()).toBe(
      '/en/dho/hypha/overview?invite=invite-token-sentinel&layout=focus',
    );
  });

  it('accepts invite and layout already embedded in the pathname argument', () => {
    saveAuthReturnPath(
      '/en/dho/hypha/overview?invite=invite-token-sentinel&layout=focus',
    );
    expect(peekAuthReturnPath()).toBe(
      '/en/dho/hypha/overview?invite=invite-token-sentinel&layout=focus',
    );
  });
});

describe('resolvePostAuthRedirectPath', () => {
  beforeEach(() => {
    const session = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => {
        session.set(key, value);
      },
      removeItem: (key: string) => {
        session.delete(key);
      },
      clear: () => session.clear(),
    });
    clearAuthReturnPath();
  });

  it('normalizes stored space context paths to the active tab', () => {
    saveAuthReturnPath('/en/dho/hypha/coherence/signals/abc');

    expect(
      resolvePostAuthRedirectPath({
        pathname: '/en/profile/signup',
        lang: 'en',
        baseRedirectPath: '/my-spaces',
      }),
    ).toBe('/en/dho/hypha/coherence');
  });

  it('normalizes bare stored space paths to overview', () => {
    saveAuthReturnPath('/en/dho/hypha');

    expect(
      resolvePostAuthRedirectPath({
        pathname: '/en/profile/signup',
        lang: 'en',
        baseRedirectPath: '/my-spaces',
      }),
    ).toBe('/en/dho/hypha/overview');
  });

  it('opens the space in the invite language after signup', () => {
    saveAuthReturnPath(
      '/en/dho/hypha/overview',
      '?invite=invite-token-sentinel&layout=focus&lang=de&theme=dark',
    );

    expect(
      resolvePostAuthRedirectPath({
        pathname: '/en/profile/signup',
        lang: 'en',
        baseRedirectPath: '/my-spaces',
      }),
    ).toBe(
      '/de/dho/hypha/overview?invite=invite-token-sentinel&layout=focus&lang=de&theme=dark',
    );
  });

  it('returns invite and layout with the space after signup', () => {
    saveAuthReturnPath(
      '/en/dho/hypha/overview',
      '?invite=invite-token-sentinel&layout=focus',
    );

    expect(
      resolvePostAuthRedirectPath({
        pathname: '/en/profile/signup',
        lang: 'en',
        baseRedirectPath: '/my-spaces',
      }),
    ).toBe('/en/dho/hypha/overview?invite=invite-token-sentinel&layout=focus');
  });

  it('falls back to the current DHO path when no stored return path exists', () => {
    expect(
      resolvePostAuthRedirectPathOrDefault({
        pathname: '/en/dho/hypha/agreements',
        lang: 'en',
        baseRedirectPath: '/my-spaces',
      }),
    ).toBe('/en/dho/hypha/agreements');
  });

  it('falls back to base redirect path outside space context', () => {
    expect(
      resolvePostAuthRedirectPathOrDefault({
        pathname: '/en/network',
        lang: 'en',
        baseRedirectPath: '/my-spaces',
      }),
    ).toBe('/my-spaces');
  });

  it('keeps an invite query when a later replace only has the space path', () => {
    expect(
      keepSpaceInviteSearch(
        '/en/dho/hypha/overview',
        '?invite=invite-token-sentinel&layout=focus',
      ),
    ).toBe('/en/dho/hypha/overview?invite=invite-token-sentinel&layout=focus');
    expect(
      keepSpaceInviteSearch(
        '/en/dho/hypha/overview?invite=invite-token-sentinel',
        '?invite=other',
      ),
    ).toBe('/en/dho/hypha/overview?invite=invite-token-sentinel');
    expect(
      keepSpaceInviteSearch('/en/home', '?invite=invite-token-sentinel'),
    ).toBe('/en/home');
    expect(keepSpaceInviteSearch('/en/home', '?layout=focus&theme=dark')).toBe(
      '/en/home',
    );
    expect(keepSpaceInviteSearch('/en/home', '')).toBe('/en/home');
  });
});

describe('resolveSignupDestination', () => {
  beforeEach(() => {
    const session = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => {
        session.set(key, value);
      },
      removeItem: (key: string) => {
        session.delete(key);
      },
      clear: () => session.clear(),
    });
    clearAuthReturnPath();
  });

  it('returns a new account to the space invite they opened', () => {
    saveAuthReturnPath(
      '/en/dho/hypha/overview',
      '?invite=invite-token-sentinel&layout=focus&lang=de&theme=dark',
    );

    expect(resolveSignupDestination({ lang: 'en', homePath: '/en/home' })).toBe(
      '/de/dho/hypha/overview?invite=invite-token-sentinel&layout=focus&lang=de&theme=dark',
    );
    expect(peekAuthReturnPath()).toBeNull();
  });

  it('opens Home when the stored space link is not an invite', () => {
    saveAuthReturnPath('/en/dho/hypha/members');

    expect(resolveSignupDestination({ lang: 'en', homePath: '/en/home' })).toBe(
      '/en/home',
    );
    expect(peekAuthReturnPath()).toBeNull();
  });

  it('opens Home when a space link only carries layout, language, or appearance', () => {
    saveAuthReturnPath(
      '/pt/dho/hypha/overview',
      '?layout=focus&lang=de&theme=dark',
    );

    expect(resolveSignupDestination({ lang: 'pt', homePath: '/pt/home' })).toBe(
      '/pt/home',
    );
    expect(peekAuthReturnPath()).toBeNull();
  });

  it('opens Home when the invite query is empty', () => {
    saveAuthReturnPath('/en/dho/hypha/overview', '?invite=&layout=focus');

    expect(resolveSignupDestination({ lang: 'en', homePath: '/en/home' })).toBe(
      '/en/home',
    );
  });

  it('does not leave a browsed space for Home to reopen', () => {
    saveAuthReturnPath('/en/dho/hypha/agreements');
    expect(resolveSignupDestination({ lang: 'en', homePath: '/en/home' })).toBe(
      '/en/home',
    );

    expect(
      resolvePostAuthRedirectPathOrDefault({
        pathname: '/en/home',
        lang: 'en',
        baseRedirectPath: '/en/home',
      }),
    ).toBe('/en/home');
  });

  it('opens Home when nothing was stored', () => {
    expect(resolveSignupDestination({ lang: 'en', homePath: '/en/home' })).toBe(
      '/en/home',
    );
    expect(peekAuthReturnPath()).toBeNull();
  });
});

describe('resolveAccountEntryPath', () => {
  it('opens the welcome flow when there is no profile', () => {
    expect(resolveAccountEntryPath({ lang: 'en', hasProfile: false })).toBe(
      '/en/profile/signup',
    );
    expect(resolveAccountEntryPath({ lang: 'pt', hasProfile: false })).toBe(
      '/pt/profile/signup',
    );
  });

  it('opens Home when a profile already exists', () => {
    expect(resolveAccountEntryPath({ lang: 'en', hasProfile: true })).toBe(
      '/en/home',
    );
  });
});

describe('accountLoginEntryPath', () => {
  it('opens the bare locale so the app root can pick last space or Network', () => {
    expect(accountLoginEntryPath('en')).toBe('/en');
    expect(accountLoginEntryPath('de')).toBe('/de');
    expect(accountLoginEntryPath()).toBe('/');
  });

  it('is the post-login fallback outside a space, not Home', () => {
    expect(
      resolvePostAuthRedirectPathOrDefault({
        pathname: '/en/network',
        lang: 'en',
        baseRedirectPath: accountLoginEntryPath('en'),
      }),
    ).toBe('/en');
    expect(
      resolvePostAuthRedirectPathOrDefault({
        pathname: '/pt/home',
        lang: 'pt',
        baseRedirectPath: accountLoginEntryPath('pt'),
      }),
    ).toBe('/pt');
  });
});
