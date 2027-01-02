// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  OAUTH_RETURN_HOLD_MS,
  isOAuthReturnSearch,
  oauthReturnHoldMs,
  resetOAuthReturnForTests,
} from '../oauth-return';

const T0 = Date.parse('2026-01-01T00:00:00Z');

describe('isOAuthReturnSearch', () => {
  it('recognises the code Privy is given back', () => {
    expect(
      isOAuthReturnSearch(
        '?privy_oauth_state=abc&privy_oauth_code=def&privy_oauth_provider=google',
      ),
    ).toBe(true);
    expect(isOAuthReturnSearch('?privy_oauth_code=def')).toBe(true);
  });

  it('is false for any other address', () => {
    expect(isOAuthReturnSearch('')).toBe(false);
    expect(isOAuthReturnSearch('?layout=a&not_privy_oauth_code=1')).toBe(false);
    expect(isOAuthReturnSearch('?privy_oauth_state=abc')).toBe(false);
  });
});

describe('oauthReturnHoldMs', () => {
  beforeEach(() => resetOAuthReturnForTests());
  afterEach(() => {
    window.history.replaceState({}, '', '/en/network');
    resetOAuthReturnForTests();
  });

  it('holds nothing on an ordinary visit', () => {
    window.history.replaceState({}, '', '/en/network');
    expect(oauthReturnHoldMs(T0)).toBe(0);
  });

  it('holds for a limited time from the first look', () => {
    window.history.replaceState(
      {},
      '',
      '/en/network?privy_oauth_state=abc&privy_oauth_code=def',
    );
    expect(oauthReturnHoldMs(T0)).toBe(OAUTH_RETURN_HOLD_MS);
    expect(oauthReturnHoldMs(T0 + 5_000)).toBe(OAUTH_RETURN_HOLD_MS - 5_000);
    expect(oauthReturnHoldMs(T0 + OAUTH_RETURN_HOLD_MS)).toBe(0);
  });

  it('remembers the document after Privy has removed the code', () => {
    window.history.replaceState({}, '', '/en/network?privy_oauth_code=def');
    oauthReturnHoldMs(T0);
    window.history.replaceState({}, '', '/en/network');
    expect(oauthReturnHoldMs(T0 + 1_000)).toBe(OAUTH_RETURN_HOLD_MS - 1_000);
  });
});
