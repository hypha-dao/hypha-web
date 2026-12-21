// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/epics', () => ({
  resolveSpaceDisplayLogoUrl: (space: { logoUrl: string | null } | null) =>
    space?.logoUrl ?? null,
}));
vi.mock('@hypha-platform/ui', () => ({}));

import { HomeSpaceLogo } from '../home-ui';

const BROKEN = 'https://logos.example/broken-sentinel.png';
const FRESH = 'https://logos.example/fresh-sentinel.png';

function logo(logoUrl: string) {
  return { logoUrl, ecosystemLogoUrlLight: null, ecosystemLogoUrlDark: null };
}

describe('HomeSpaceLogo', () => {
  afterEach(cleanup);

  it('tries a new logo URL after an earlier one failed', () => {
    const { container, rerender } = render(
      <HomeSpaceLogo logo={logo(BROKEN)} title="Hypha Energy" size={24} />,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('HE');

    rerender(
      <HomeSpaceLogo logo={logo(FRESH)} title="Hypha Energy" size={24} />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe(FRESH);
  });

  it('keeps the monogram for the URL that failed', () => {
    const { container, rerender } = render(
      <HomeSpaceLogo logo={logo(BROKEN)} title="Hypha Energy" size={24} />,
    );
    fireEvent.error(container.querySelector('img')!);
    rerender(
      <HomeSpaceLogo logo={logo(BROKEN)} title="Hypha Energy" size={24} />,
    );
    expect(container.querySelector('img')).toBeNull();
  });
});
