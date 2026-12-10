// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let auth = { isAuthenticated: false, isLoading: false };
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ ...auth, login: vi.fn(), logout: vi.fn() }),
}));
import { WhiteLabelSignOutReload } from '../auth-control';

describe('white-label sign-out reload', () => {
  afterEach(cleanup);

  it('fires once on signed in -> out', () => {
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
