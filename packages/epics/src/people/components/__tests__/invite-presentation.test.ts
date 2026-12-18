import { describe, expect, it } from 'vitest';

import { invitePresentation } from '../invite-presentation';

describe('invitePresentation', () => {
  it('keeps URL theme until the invite query has been applied', () => {
    expect(
      invitePresentation({
        layout: 'focus',
        theme: 'light',
        inviteLang: 'en',
        lang: 'en',
        resolvedTheme: 'dark',
        liveLayout: 'complete',
        preferLive: false,
      }),
    ).toEqual({ layout: 'focus', theme: 'light', locale: 'en' });
  });

  it('follows the live theme after the invite query is stripped', () => {
    expect(
      invitePresentation({
        layout: 'focus',
        theme: 'light',
        inviteLang: 'en',
        lang: 'en',
        resolvedTheme: 'dark',
        liveLayout: 'complete',
        preferLive: true,
      }),
    ).toEqual({ layout: 'complete', theme: 'dark', locale: 'en' });
  });
});
