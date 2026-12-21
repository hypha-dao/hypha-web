// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SpaceThemePaint } from '@hypha-platform/core/space/theme';
import { SpaceThemeFrame } from '../space-theme-frame';
import {
  SpaceThemePreviewProvider,
  useSpaceThemePreview,
} from '../space-theme-preview';

const ENERGY_PAINT: SpaceThemePaint = {
  template: 'energy',
  accent: '#6ccb3f',
  accentDeep: '#3d7821',
  paper: '#f4f1e8',
  ink: '#0b1410',
  button: 'square',
};

function MountProbe() {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    setReady(true);
  }, []);
  return (
    <span data-testid="probe" data-ready={ready ? 'yes' : 'no'}>
      probe
    </span>
  );
}

function StartPreview() {
  const previewApi = useSpaceThemePreview();
  return (
    <button
      type="button"
      onClick={() =>
        previewApi?.setPreview({ slug: 'audio-10', paint: ENERGY_PAINT })
      }
    >
      preview
    </button>
  );
}

describe('SpaceThemeFrame', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps space content mounted when a theme preview starts painting', async () => {
    const { getByRole, getByTestId } = render(
      <SpaceThemePreviewProvider>
        <SpaceThemeFrame spaceSlug="audio-10" initialPaint={null}>
          <MountProbe />
          <StartPreview />
        </SpaceThemeFrame>
      </SpaceThemePreviewProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('probe').getAttribute('data-ready')).toBe('yes');
    });
    const probe = getByTestId('probe');

    getByRole('button', { name: 'preview' }).click();

    await waitFor(() => {
      expect(
        probe.closest('[data-space-theme]')?.getAttribute('data-space-theme'),
      ).toBe('fixed');
    });
    expect(getByTestId('probe')).toBe(probe);
    expect(getByTestId('probe').getAttribute('data-ready')).toBe('yes');
  });
});
