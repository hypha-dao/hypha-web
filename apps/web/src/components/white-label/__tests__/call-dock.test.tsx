// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { dock, navigate } = vi.hoisted(() => ({
  dock: vi.fn((_props: Record<string, unknown>) => null),
  navigate: () => {},
}));
vi.mock('@web/components/call-dock-engine', () => ({
  CallDockEngine: () => null,
}));
vi.mock('@web/components/connected-global-call-dock', () => ({
  ConnectedGlobalCallDock: dock,
}));
vi.mock('../white-label-provider', () => ({
  useWhiteLabel: () => ({ mode: 'host', lang: 'pt' }),
  useWhiteLabelNavigate: () => navigate,
}));

import { WhiteLabelCallDock } from '../call-dock';

afterEach(cleanup);

describe('the call window on a host', () => {
  it("links in the page's language, through the guard, without recording", () => {
    render(<WhiteLabelCallDock />);
    expect(dock.mock.calls[0]?.[0]).toEqual({
      navigate,
      locale: 'pt',
      captureAvailable: false,
    });
  });
});
