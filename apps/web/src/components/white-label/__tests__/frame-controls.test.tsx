// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn();
const assign = vi.fn();
const authRead = vi.fn();
const meRead = vi.fn();
let selectLocale: (code: string) => void = () => {};

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme }),
}));
vi.mock('../white-label-provider', () => ({
  useWhiteLabel: () => ({ mode: 'embed', spaceSlug: 's', lang: 'en' }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => {
    authRead();
    return {};
  },
}));
vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => {
    meRead();
    return {};
  },
}));
vi.mock('@hypha-platform/epics', () => ({
  APP_CHROME_AVATAR_TRIGGER: 'avatar-trigger',
  APP_CHROME_ICON_TRIGGER: 'icon-trigger',
  PersonAvatar: () => null,
}));
vi.mock('@hypha-platform/i18n/client', () => ({
  routing: { locales: ['en', 'fr'] },
  localeMetadata: {
    en: { code: 'en', label: 'English', shortLabel: 'EN' },
    fr: { code: 'fr', label: 'Français', shortLabel: 'FR' },
  },
}));
vi.mock('@hypha-platform/ui', () => ({
  Button: () => null,
  DropdownMenu: () => null,
  DropdownMenuContent: () => null,
  DropdownMenuItem: () => null,
  DropdownMenuSeparator: () => null,
  DropdownMenuTrigger: () => null,
  LanguageSelect: ({
    ariaLabel,
    onLocaleChange,
  }: {
    ariaLabel: string;
    onLocaleChange: (code: string) => void;
  }) => {
    selectLocale = onLocaleChange;
    return <button type="button" aria-label={ariaLabel} />;
  },
}));

import { WhiteLabelTopBarControls } from '../profile-menu';

describe('white-label top bar in the frame (signed out)', () => {
  beforeEach(() => {
    // A third-party frame with cookies blocked: writes are dropped.
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => '',
      set: () => {},
    });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        pathname: '/embed/s/en/members',
        search: '?client=c1',
        assign,
      },
    });
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document, 'cookie');
  });

  it('has language and theme only: no account control, no sign-in or /me read', () => {
    const { container } = render(
      <WhiteLabelTopBarControls showAuthControl={false} />,
    );
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['selectLanguage', 'switchToDarkMode']);
    expect(
      container.querySelector(
        '[data-wl-sign-in], [data-wl-profile-trigger], [data-wl-account-loading]',
      ),
    ).toBeNull();
    expect(authRead).not.toHaveBeenCalled();
    expect(meRead).not.toHaveBeenCalled();
  });

  it('theme and language work without cookies (the language is in the path)', () => {
    render(<WhiteLabelTopBarControls showAuthControl={false} />);
    fireEvent.click(screen.getByLabelText('switchToDarkMode'));
    expect(setTheme).toHaveBeenCalledWith('dark');
    selectLocale('fr');
    expect(assign).toHaveBeenCalledWith('/embed/s/fr/members?client=c1');
  });
});
