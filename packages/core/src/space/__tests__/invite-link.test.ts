import { describe, expect, it } from 'vitest';

import {
  isSpaceInviteShare,
  parseSpaceInviteLayout,
  parseSpaceInviteLocale,
  parseSpaceInviteTheme,
  replacePathLocale,
  shareInvitePath,
  spaceInviteSearchParams,
} from '../invite-link';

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

  it('builds a space link that contains layout, language, and appearance', () => {
    expect(isSpaceInviteShare('share')).toBe(true);
    expect(isSpaceInviteShare('invite-token-sentinel')).toBe(false);
    expect(
      shareInvitePath({
        spaceSlug: 'hypha',
        layout: 'complete',
        lang: 'de',
        theme: 'light',
      }),
    ).toBe(
      '/de/dho/hypha/overview?invite=share&layout=complete&lang=de&theme=light',
    );
    expect(replacePathLocale('/en/dho/hypha/overview', 'de')).toBe(
      '/de/dho/hypha/overview',
    );
  });
});
