// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Ctx = { mode: 'host' | 'embed'; spaceSlug: string; lang: string };
let ctx: Ctx | null = { mode: 'host', spaceSlug: 's', lang: 'en' };
const assign = vi.fn();
type SelectProps = {
  variant: string;
  currentLocale: string;
  locales: { code: string }[];
  ariaLabel: string;
  footerNote: string;
  onLocaleChange: (code: string) => void;
};
let captured = {} as SelectProps;

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('../white-label-provider', () => ({ useWhiteLabel: () => ctx }));
vi.mock('@hypha-platform/i18n/client', () => {
  const locales = ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'];
  return {
    routing: { locales },
    localeMetadata: Object.fromEntries(
      locales.map((code) => [
        code,
        { code, label: code, shortLabel: code.toUpperCase() },
      ]),
    ),
  };
});
vi.mock('@hypha-platform/ui', () => ({
  LanguageSelect: (props: SelectProps) => {
    captured = props;
    return <button type="button" aria-label={props.ariaLabel} />;
  },
}));

import { WhiteLabelLanguageControl } from '../language-control';

function at(url: string) {
  window.history.replaceState(null, '', url);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      pathname: new URL(url, 'https://x.test').pathname,
      search: new URL(url, 'https://x.test').search,
      assign,
    },
  });
}

describe('WhiteLabelLanguageControl', () => {
  beforeEach(() => {
    assign.mockClear();
    captured = {} as SelectProps;
    document.cookie = 'NEXT_LOCALE=; Path=/; Max-Age=0';
  });
  afterEach(cleanup);

  it('offers every supported locale, the page language active, with the content note', () => {
    ctx = { mode: 'host', spaceSlug: 's', lang: 'pt' };
    render(<WhiteLabelLanguageControl />);
    expect(screen.getByLabelText('selectLanguage')).toBeTruthy();
    expect(captured.variant).toBe('header');
    expect(captured.currentLocale).toBe('pt');
    expect(captured.locales.map((l) => l.code).sort()).toEqual([
      'de',
      'en',
      'es',
      'fr',
      'mk',
      'nl',
      'no',
      'pt',
    ]);
    expect(captured.footerNote).toBe('languageContentNote');
  });

  it('host: navigates to the same page in the new language (no main-app URL)', () => {
    ctx = { mode: 'host', spaceSlug: 's', lang: 'en' };
    at('/en/agreements?x=1');
    render(<WhiteLabelLanguageControl />);
    captured.onLocaleChange('de');
    expect(document.cookie).toContain('NEXT_LOCALE=de');
    expect(assign).toHaveBeenCalledWith('/de/agreements?x=1');
  });

  it('frame: keeps /embed/<slug> and the client query', () => {
    ctx = { mode: 'embed', spaceSlug: 's', lang: 'en' };
    at('/embed/s/en/members?client=c1');
    render(<WhiteLabelLanguageControl />);
    captured.onLocaleChange('fr');
    expect(document.cookie).toContain('NEXT_LOCALE=fr');
    expect(assign).toHaveBeenCalledWith('/embed/s/fr/members?client=c1');
  });

  it('choosing the active language does nothing', () => {
    ctx = { mode: 'host', spaceSlug: 's', lang: 'en' };
    at('/en/members');
    render(<WhiteLabelLanguageControl />);
    captured.onLocaleChange('en');
    expect(document.cookie).not.toContain('NEXT_LOCALE=');
    expect(assign).not.toHaveBeenCalled();
  });

  it('renders nothing outside a white-label tree', () => {
    ctx = null;
    const { container } = render(<WhiteLabelLanguageControl />);
    expect(container.innerHTML).toBe('');
  });
});
