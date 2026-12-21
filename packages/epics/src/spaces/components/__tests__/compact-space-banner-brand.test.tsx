// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sampleBrandBannerTextTone = vi.hoisted(() =>
  vi.fn(async () => 'dark' as 'dark' | 'light' | null),
);

vi.mock('../compact-space-banner-lead', () => ({
  CompactSpaceBannerLead: ({
    src,
    plain,
    onError,
  }: {
    src: string;
    plain?: boolean;
    onError?: () => void;
  }) => (
    <button
      type="button"
      data-testid="lead-photo"
      data-src={src}
      data-plain={plain ? 'yes' : 'no'}
      onClick={() => onError?.()}
    />
  ),
}));

vi.mock('../../utils/brand-banner-text-tone', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../utils/brand-banner-text-tone')
  >();
  return {
    ...actual,
    sampleBrandBannerTextTone,
  };
});

vi.mock('../../../common/optimized-avatar-image', () => ({
  OptimizedAvatarImage: () => <span data-testid="logo" />,
}));

import { CompactSpaceBanner } from '../compact-space-banner';

const PLACEHOLDER = '/placeholder/space-lead-image.webp';
const UPLOADED =
  'https://bovzk9ehhu.ufs.sh/f/6MiOwFUJuAcoLocalScaleCoverPhoto987654321';

function renderBanner(
  props: Partial<React.ComponentProps<typeof CompactSpaceBanner>> = {},
) {
  return render(
    <CompactSpaceBanner
      title="LocalScale"
      description={null}
      logoUrl=""
      logoAlt="LocalScale"
      defaultLogoSrc="/placeholder/space-avatar-image.svg"
      leadImageUrl={PLACEHOLDER}
      defaultLeadImageSrc={PLACEHOLDER}
      descriptionLabel="About"
      memberCount={null}
      agreementCount={null}
      createdOnText=""
      membersLabel="Members"
      agreementsLabel="Agreements"
      {...props}
    />,
  );
}

describe('CompactSpaceBanner brand cover', () => {
  beforeEach(() => {
    sampleBrandBannerTextTone.mockResolvedValue('dark');
  });

  afterEach(() => {
    cleanup();
  });

  it('keeps an uploaded cover photo on a brand banner', async () => {
    const view = renderBanner({
      brandBanner: true,
      leadImageUrl: UPLOADED,
    });
    const photo = view.getByTestId('lead-photo');
    expect(photo.getAttribute('data-src')).toBe(UPLOADED);
    expect(photo.getAttribute('data-plain')).toBe('yes');
    expect(view.container.querySelector('[data-space-theme-banner-fill]')).toBe(
      null,
    );
    expect(
      view.container.querySelector('[data-space-banner="photo"]'),
    ).toBeTruthy();
    await waitFor(() => {
      expect(
        view.container.querySelector('[data-space-banner-tone="dark"]'),
      ).toBeTruthy();
    });
  });

  it('marks a light brand cover so the title and purpose can use ink', async () => {
    sampleBrandBannerTextTone.mockResolvedValue('light');
    const view = renderBanner({
      brandBanner: true,
      leadImageUrl: UPLOADED,
    });
    await waitFor(() => {
      expect(
        view.container.querySelector('[data-space-banner-tone="light"]'),
      ).toBeTruthy();
    });
    expect(
      view.container.querySelector('[data-space-banner="photo"]'),
    ).toBeTruthy();
  });

  it('paints the theme fill when a brand space has no uploaded cover', () => {
    const view = renderBanner({ brandBanner: true });
    expect(view.queryByTestId('lead-photo')).toBeNull();
    expect(
      view.container.querySelector('[data-space-theme-banner-fill]'),
    ).toBeTruthy();
    expect(
      view.container.querySelector('[data-space-banner="theme"]'),
    ).toBeTruthy();
  });

  it('still shows the placeholder cover on Hypha', () => {
    const view = renderBanner();
    expect(view.getByTestId('lead-photo').getAttribute('data-src')).toBe(
      PLACEHOLDER,
    );
    expect(
      view.container.querySelector('[data-space-theme-banner-fill]'),
    ).toBeNull();
  });
});

describe('CompactSpaceBanner energy cover', () => {
  afterEach(() => {
    cleanup();
  });

  const energyFill = (container: HTMLElement) =>
    [...container.querySelectorAll('div')].some((node) =>
      node.getAttribute('style')?.includes('space-theme-accent'),
    );

  it('keeps an uploaded cover photo on an Energy banner', () => {
    const view = renderBanner({
      title: 'Hypha Energy',
      themeBanner: true,
      leadImageUrl: UPLOADED,
    });
    const photo = view.getByTestId('lead-photo');
    expect(photo.getAttribute('data-src')).toBe(UPLOADED);
    expect(photo.getAttribute('data-plain')).toBe('no');
    expect(energyFill(view.container)).toBe(false);
  });

  it('restores the Energy fill when an uploaded cover fails to load', () => {
    const view = renderBanner({
      title: 'Hypha Energy',
      themeBanner: true,
      leadImageUrl: UPLOADED,
    });
    fireEvent.click(view.getByTestId('lead-photo'));
    expect(view.queryByTestId('lead-photo')).toBeNull();
    expect(energyFill(view.container)).toBe(true);
  });

  it('shows a replacement Energy cover after a failed load', () => {
    const replacement =
      'https://bovzk9ehhu.ufs.sh/f/6MiOwFUJuAcoReplacementEnergyCover987654321';
    const view = renderBanner({
      title: 'Hypha Energy',
      themeBanner: true,
      leadImageUrl: UPLOADED,
    });
    fireEvent.click(view.getByTestId('lead-photo'));
    view.rerender(
      <CompactSpaceBanner
        title="Hypha Energy"
        description={null}
        logoUrl=""
        logoAlt="Hypha Energy"
        defaultLogoSrc="/placeholder/space-avatar-image.svg"
        leadImageUrl={replacement}
        defaultLeadImageSrc={PLACEHOLDER}
        descriptionLabel="About"
        memberCount={null}
        agreementCount={null}
        createdOnText=""
        membersLabel="Members"
        agreementsLabel="Agreements"
        themeBanner
      />,
    );
    expect(view.getByTestId('lead-photo').getAttribute('data-src')).toBe(
      replacement,
    );
    expect(energyFill(view.container)).toBe(false);
  });

  it('paints the Energy theme fill when the space has no uploaded cover', () => {
    const view = renderBanner({
      title: 'Hypha Energy',
      themeBanner: true,
    });
    expect(view.queryByTestId('lead-photo')).toBeNull();
    expect(energyFill(view.container)).toBe(true);
  });
});
