// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { dock, navigate, recording } = vi.hoisted(() => ({
  dock: vi.fn((_props: Record<string, unknown>) => null),
  navigate: () => {},
  recording: { on: false },
}));
vi.mock('@hypha-platform/epics', () => ({
  useCallRecordingEnabled: () => recording.on,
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

afterEach(() => {
  cleanup();
  dock.mockClear();
});

describe('the call window on a host', () => {
  it('no Space button; recording follows the partner site’s switch', () => {
    for (const on of [false, true]) {
      recording.on = on;
      dock.mockClear();
      render(<WhiteLabelCallDock />);
      expect(dock.mock.calls[0]?.[0]).toEqual({
        navigate,
        locale: 'pt',
        captureAvailable: on,
        showSpaceButton: false,
      });
      cleanup();
    }
  });
});
