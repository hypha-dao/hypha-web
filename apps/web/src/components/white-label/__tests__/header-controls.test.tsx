// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let auth = { isAuthenticated: false, isLoading: false };
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ ...auth, login: vi.fn(), logout: vi.fn() }),
}));
vi.mock('../language-control', () => ({
  WhiteLabelLanguageControl: () => (
    <button type="button" data-testid="language" />
  ),
}));

import {
  WhiteLabelAuthControl,
  WhiteLabelSignOutReload,
} from '../auth-control';
import { WhiteLabelHeaderControls } from '../header-controls';

const slot = (c: HTMLElement) =>
  (
    c.querySelector(
      '[aria-hidden="true"], button:not([data-testid])',
    ) as HTMLElement
  )?.className;

describe('white-label header controls', () => {
  afterEach(cleanup);

  it('hold the language control, and the account control only on a login host', () => {
    const a = render(<WhiteLabelHeaderControls showAuthControl={false} />);
    expect(a.getAllByRole('button')).toHaveLength(1);
    cleanup();
    const b = render(<WhiteLabelHeaderControls showAuthControl />);
    expect(b.getAllByRole('button')).toHaveLength(2);
  });

  it('position nothing themselves: no absolute offsets in the container or controls', () => {
    const { container } = render(<WhiteLabelHeaderControls showAuthControl />);
    expect(container.innerHTML).not.toMatch(/\babsolute\b/);
  });

  it('the account control keeps one slot size while Privy loads and across both labels', () => {
    auth = { isAuthenticated: false, isLoading: true };
    const loading = render(<WhiteLabelAuthControl />);
    const loadingClass = slot(loading.container);
    cleanup();
    auth = { isAuthenticated: false, isLoading: false };
    const out = render(<WhiteLabelAuthControl />);
    const outClass = slot(out.container);
    cleanup();
    auth = { isAuthenticated: true, isLoading: false };
    const inn = render(<WhiteLabelAuthControl />);
    const inClass = slot(inn.container);
    for (const cls of [loadingClass, outClass, inClass]) {
      expect(cls).toContain('size-10');
      expect(cls).toContain('md:w-36');
    }
    expect(inn.getByRole('button').getAttribute('aria-label')).toBe('logout');
  });

  it('the sign-out reload lives outside the controls and fires once on signed in -> out', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    });
    auth = { isAuthenticated: true, isLoading: false };
    const r = render(<WhiteLabelSignOutReload />);
    expect(reload).not.toHaveBeenCalled();
    auth = { isAuthenticated: false, isLoading: false };
    r.rerender(<WhiteLabelSignOutReload />);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(r.container.innerHTML).toBe('');
  });
});
