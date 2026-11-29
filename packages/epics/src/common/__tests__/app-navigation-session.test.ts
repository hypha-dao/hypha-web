import { describe, expect, it } from 'vitest';
import {
  spaceConfigurationHref,
  spaceScreenReturnPlan,
  spaceSettingsHref,
  spaceTabSegment,
} from '../app-navigation-session';

describe('space screen return', () => {
  it('keeps settings on the screen that is open', () => {
    const pathname = '/en/dho/hypha-flywheel/overview';
    expect(spaceTabSegment(pathname)).toBe('overview');
    expect(spaceSettingsHref('en', 'hypha-flywheel', pathname)).toBe(
      '/en/dho/hypha-flywheel/overview/select-settings-action',
    );
    expect(spaceConfigurationHref('en', 'hypha-flywheel', pathname)).toBe(
      '/en/dho/hypha-flywheel/overview/space-configuration',
    );
  });

  it('walks back over the settings overlays to the screen that was open', () => {
    expect(
      spaceScreenReturnPlan({
        stored: { path: '/en/dho/hypha-flywheel/overview' },
        overlayDepth: 2,
        previousSlug: 'hypha-flywheel',
        nextSlug: 'hypha-flywheel',
        fallbackPath: '/en/dho/hypha-flywheel/agreements',
      }),
    ).toEqual({ type: 'history', delta: 2 });
  });

  it('opens the renamed space when the slug changed', () => {
    expect(
      spaceScreenReturnPlan({
        stored: { path: '/en/dho/old-slug/coherence?signal=a' },
        overlayDepth: 2,
        previousSlug: 'old-slug',
        nextSlug: 'new-slug',
        fallbackPath: '/en/dho/old-slug/coherence',
      }),
    ).toEqual({
      type: 'push',
      path: '/en/dho/new-slug/coherence?signal=a',
    });
  });
});
