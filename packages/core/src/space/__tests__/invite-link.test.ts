import { describe, expect, it } from 'vitest';

import {
  createSpaceInviteCode,
  isSpaceInviteCode,
  parseSpaceInviteLayout,
  parseSpaceInviteLocale,
  parseSpaceInviteTheme,
  replacePathLocale,
  shareInviteDestinationPath,
  shareInvitePath,
  spaceInviteSearchParams,
} from '../invite-link';

describe('space invite codes', () => {
  it('builds an 8-character code from the given bytes', () => {
    const code = createSpaceInviteCode(
      Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]),
    );
    expect(code).toBe('abcdefgh');
    expect(isSpaceInviteCode(code)).toBe(true);
  });

  it('rejects codes that are the wrong length or use ambiguous characters', () => {
    expect(isSpaceInviteCode('abcdefg')).toBe(false);
    expect(isSpaceInviteCode('abcdefg0')).toBe(false);
    expect(isSpaceInviteCode('abcdefgh')).toBe(true);
  });
});

describe('space invite link parameters', () => {
  it('keeps a member invite on Focus when no defaults are chosen', () => {
    expect(spaceInviteSearchParams('invite-token-sentinel')).toBe(
      'invite=invite-token-sentinel&layout=focus',
    );
  });

  it('puts layout, language, and appearance on the same query', () => {
    expect(
      spaceInviteSearchParams('invite-token-sentinel', {
        layout: 'expanded',
        lang: 'de',
        theme: 'dark',
      }),
    ).toBe('invite=invite-token-sentinel&layout=expanded&lang=de&theme=dark');
  });

  it('drops a language or appearance that is not one of the known values', () => {
    expect(
      spaceInviteSearchParams('invite-token-sentinel', {
        layout: 'network',
        lang: 'xx',
        theme: 'system',
      }),
    ).toBe('invite=invite-token-sentinel&layout=focus');
    expect(parseSpaceInviteLayout('focus')).toBe('focus');
    expect(parseSpaceInviteLocale('pt')).toBe('pt');
    expect(parseSpaceInviteTheme('light')).toBe('light');
    expect(parseSpaceInviteTheme('system')).toBeNull();
  });

  it('builds a short link that contains layout, language, and appearance', () => {
    expect(
      shareInvitePath('abcdefgh', {
        layout: 'focus',
        lang: 'de',
        theme: 'dark',
      }),
    ).toBe('/invite/abcdefgh?layout=focus&lang=de&theme=dark');
  });

  it('sends that short link to the space in the chosen language', () => {
    expect(
      shareInviteDestinationPath({
        lang: 'de',
        spaceSlug: 'hypha',
        code: 'abcdefgh',
        layout: 'complete',
        theme: 'light',
      }),
    ).toBe(
      '/de/dho/hypha/overview?invite=abcdefgh&layout=complete&lang=de&theme=light',
    );
    expect(replacePathLocale('/en/dho/hypha/overview', 'de')).toBe(
      '/de/dho/hypha/overview',
    );
  });
});
