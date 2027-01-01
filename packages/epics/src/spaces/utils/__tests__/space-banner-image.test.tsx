// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CompactSpaceBannerLead } from '../../components/compact-space-banner-lead';
import { spaceBannerImageSrc } from '../space-banner-image';

const UPLOADED = 'https://bovzk9ehhu.ufs.sh/f/hero-photo-sentinel.png';

describe('spaceBannerImageSrc', () => {
  it('asks the image optimizer for one fixed width', () => {
    expect(spaceBannerImageSrc(UPLOADED)).toBe(
      `/_next/image?url=${encodeURIComponent(UPLOADED)}&w=1920&q=70`,
    );
  });

  it('leaves a GIF on its own URL', () => {
    const gif = 'https://bovzk9ehhu.ufs.sh/f/hero-sentinel.gif';

    expect(spaceBannerImageSrc(gif)).toBe(gif);
  });

  // The space layout preloads this URL. If the banner loaded another one, the
  // preloaded image would be downloaded and never shown.
  it('is the URL the banner loads the photo from', () => {
    const { container } = render(<CompactSpaceBannerLead src={UPLOADED} />);

    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0]?.src).toBe(
      new URL(spaceBannerImageSrc(UPLOADED), window.location.href).href,
    );
    expect(images[0]?.hasAttribute('srcset')).toBe(false);
  });
});
