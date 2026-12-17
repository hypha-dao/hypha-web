import { describe, expect, it } from 'vitest';
import {
  isSpaceSettingsOverlay,
  spaceConfigurationHref,
  spaceConfigurationSlugMatches,
  spaceConfigurationSlugMismatchActive,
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

  it('returns to the screen that was open before settings', () => {
    expect(
      spaceScreenReturnPlan({
        stored: { path: '/en/dho/hypha-flywheel/overview' },
        previousSlug: 'hypha-flywheel',
        nextSlug: 'hypha-flywheel',
        fallbackPath: '/en/dho/hypha-flywheel/agreements',
      }),
    ).toEqual({
      type: 'replace',
      path: '/en/dho/hypha-flywheel/overview',
    });
  });

  it('opens the renamed space when the slug changed', () => {
    expect(
      spaceScreenReturnPlan({
        stored: { path: '/en/dho/old-slug/coherence?signal=a' },
        previousSlug: 'old-slug',
        nextSlug: 'new-slug',
        fallbackPath: '/en/dho/old-slug/coherence',
      }),
    ).toEqual({
      type: 'replace',
      path: '/en/dho/new-slug/coherence?signal=a',
    });
  });

  it('does not return to a different space than the one just saved', () => {
    expect(
      spaceScreenReturnPlan({
        stored: { path: '/en/dho/hypha-platform/overview' },
        previousSlug: 'vault-test',
        nextSlug: 'vault-test',
        fallbackPath: '/en/dho/vault-test/overview',
      }),
    ).toEqual({
      type: 'replace',
      path: '/en/dho/vault-test/overview',
    });
  });

  it('rewrites the current-space fallback when a stored path belongs to another space and the slug changed', () => {
    expect(
      spaceScreenReturnPlan({
        stored: { path: '/en/dho/hypha-platform/overview' },
        previousSlug: 'vault-test',
        nextSlug: 'vault-test-renamed',
        fallbackPath: '/en/dho/vault-test/overview',
      }),
    ).toEqual({
      type: 'replace',
      path: '/en/dho/vault-test-renamed/overview',
    });
  });
});

describe('isSpaceSettingsOverlay', () => {
  it('treats configuration and settings-action paths as overlays', () => {
    expect(
      isSpaceSettingsOverlay('/en/dho/vault-test/overview/space-configuration'),
    ).toBe(true);
    expect(
      isSpaceSettingsOverlay(
        '/en/dho/vault-test/agreements/select-settings-action',
      ),
    ).toBe(true);
    expect(isSpaceSettingsOverlay('/en/dho/vault-test/overview')).toBe(false);
  });
});

describe('spaceConfigurationSlugMatches', () => {
  it('blocks a save when the loaded space is not the URL space', () => {
    expect(spaceConfigurationSlugMatches('hypha-platform', 'vault-test')).toBe(
      false,
    );
    expect(spaceConfigurationSlugMatches('vault-test', 'vault-test')).toBe(
      true,
    );
  });
});

describe('spaceConfigurationSlugMismatchActive', () => {
  it('clears the overlay when the loaded space catches up with the URL', () => {
    expect(
      spaceConfigurationSlugMismatchActive(
        true,
        'hypha-platform',
        'vault-test',
      ),
    ).toBe(true);
    expect(
      spaceConfigurationSlugMismatchActive(true, 'vault-test', 'vault-test'),
    ).toBe(false);
    expect(
      spaceConfigurationSlugMismatchActive(true, undefined, 'vault-test'),
    ).toBe(true);
    expect(
      spaceConfigurationSlugMismatchActive(false, 'vault-test', 'vault-test'),
    ).toBe(false);
  });
});
