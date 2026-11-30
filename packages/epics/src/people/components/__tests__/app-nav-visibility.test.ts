import { describe, expect, it } from 'vitest';

import {
  isMessagesNavHref,
  isSpacesNavHref,
  shouldShowMessagesNav,
  shouldShowSpacesScreen,
} from '../app-nav-visibility';

describe('app nav visibility', () => {
  it('shows Spaces and Messages for every persona', () => {
    expect(shouldShowSpacesScreen('member')).toBe(true);
    expect(shouldShowMessagesNav('member')).toBe(true);
    expect(shouldShowSpacesScreen('builder')).toBe(true);
    expect(shouldShowMessagesNav('builder')).toBe(true);
    expect(shouldShowSpacesScreen('investor')).toBe(true);
    expect(shouldShowMessagesNav('investor')).toBe(true);
    expect(shouldShowSpacesScreen(null)).toBe(true);
    expect(shouldShowMessagesNav(undefined)).toBe(true);
  });

  it('matches messages and spaces hrefs separately', () => {
    expect(isMessagesNavHref('/en/messages')).toBe(true);
    expect(isSpacesNavHref('/en/messages')).toBe(false);
    expect(isSpacesNavHref('/en/my-spaces')).toBe(true);
    expect(isSpacesNavHref('/en/dho/hypha')).toBe(true);
    expect(isSpacesNavHref('/en/dho/hypha/overview')).toBe(true);
    expect(isMessagesNavHref('/en/my-spaces')).toBe(false);
    expect(isSpacesNavHref(undefined)).toBe(false);
  });
});
