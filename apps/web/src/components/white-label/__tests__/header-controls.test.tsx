// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let auth = { isAuthenticated: false, isLoading: false };
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ ...auth, login: vi.fn(), logout: vi.fn() }),
}));
vi.mock('../language-control', () => ({
  WhiteLabelLanguageControl: () => (
    <button type="button" data-testid="language" />
  ),
}));

import { WhiteLabelSignOutReload } from '../auth-control';
import { WhiteLabelHeaderControls } from '../header-controls';

describe('white-label header controls', () => {
  afterEach(cleanup);

  it('the frame control is the language control alone, with no offsets of its own', () => {
    const { container } = render(<WhiteLabelHeaderControls />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(container.innerHTML).not.toMatch(/\babsolute\b/);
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
