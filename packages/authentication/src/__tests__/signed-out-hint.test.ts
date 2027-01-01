import { describe, expect, it } from 'vitest';

import { hasSessionTrace } from '../signed-out-hint';

const NOTHING = { storageKeys: [], cookie: '', search: '', hash: '' };

describe('session trace in the browser', () => {
  it('a first visit has none', () => {
    expect(hasSessionTrace(NOTHING)).toBe(false);
  });

  it('other keys and cookies of the app are not a session', () => {
    expect(
      hasSessionTrace({
        storageKeys: ['theme', 'hypha-app-layout-mode', 'privy:caid'],
        cookie: 'NEXT_LOCALE=en; theme=dark',
        search: '?invite=abc&layout=focus',
        hash: '#members',
      }),
    ).toBe(false);
  });

  it.each([
    'privy:token',
    'privy:refresh_token',
    'privy:id_token',
    'privy:pat',
    'privy:connections',
    'privy:state_code',
    'privy:a-key-added-later',
  ])('storage key %s is a trace', (key) => {
    expect(hasSessionTrace({ ...NOTHING, storageKeys: ['theme', key] })).toBe(
      true,
    );
  });

  it.each([
    'privy-token=abc',
    'NEXT_LOCALE=en; privy-session=t',
    'NEXT_LOCALE=en;privy-refresh-token=abc',
    'Privy-Id-Token=abc',
  ])('cookie "%s" is a trace', (cookie) => {
    expect(hasSessionTrace({ ...NOTHING, cookie })).toBe(true);
  });

  it('a sign-in coming back from a provider is a trace', () => {
    expect(
      hasSessionTrace({
        ...NOTHING,
        search: '?privy_oauth_code=abc&privy_oauth_state=def',
      }),
    ).toBe(true);
    expect(hasSessionTrace({ ...NOTHING, hash: '#privy_token=abc' })).toBe(
      true,
    );
  });
});
