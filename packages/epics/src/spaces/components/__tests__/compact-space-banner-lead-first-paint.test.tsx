// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CompactSpaceBannerLead } from '../compact-space-banner-lead';

const PHOTO = 'https://bovzk9ehhu.ufs.sh/f/hero-photo-sentinel.png';

function photoClasses(root: ParentNode): string[] {
  const image = root.querySelector('img');
  if (!image) throw new Error('no photo in the banner');
  return image.className.split(/\s+/);
}

describe('space cover photo on first paint', () => {
  afterEach(() => {
    cleanup();
  });

  it('is not held back in the server HTML, so it shows before the scripts run', () => {
    const holder = document.createElement('div');
    holder.innerHTML = renderToStaticMarkup(
      <CompactSpaceBannerLead src={PHOTO} />,
    );
    expect(photoClasses(holder)).toContain('opacity-100');
    expect(photoClasses(holder)).not.toContain('opacity-0');
  });

  it('a photo that has not arrived when the scripts start is held, then fades in on load', async () => {
    // jsdom loads no images: the photo is never "complete" here.
    const view = render(<CompactSpaceBannerLead src={PHOTO} />);
    expect(photoClasses(view.container)).toContain('opacity-0');

    const image = view.container.querySelector('img');
    if (!image) throw new Error('no photo in the banner');
    // next/image reports the load after the decode, a tick later.
    fireEvent.load(image);
    await waitFor(() => {
      expect(photoClasses(view.container)).toContain('opacity-100');
    });
    expect(photoClasses(view.container)).toContain('transition-opacity');
  });

  it('a photo that is already on screen when the scripts start stays on screen', () => {
    const holder = document.createElement('div');
    document.body.appendChild(holder);
    holder.innerHTML = renderToStaticMarkup(
      <CompactSpaceBannerLead src={PHOTO} />,
    );
    const image = holder.querySelector('img');
    if (!image) throw new Error('no photo in the banner');
    Object.defineProperty(image, 'complete', { value: true });
    Object.defineProperty(image, 'naturalWidth', { value: 1920 });

    const view = render(<CompactSpaceBannerLead src={PHOTO} />, {
      container: holder,
      hydrate: true,
    });
    expect(photoClasses(view.container)).toContain('opacity-100');
    expect(photoClasses(view.container)).not.toContain('opacity-0');
    holder.remove();
  });

  it('a new photo is held again until it has loaded', async () => {
    const view = render(<CompactSpaceBannerLead src={PHOTO} />);
    const first = view.container.querySelector('img');
    if (!first) throw new Error('no photo in the banner');
    fireEvent.load(first);
    await waitFor(() => {
      expect(photoClasses(view.container)).toContain('opacity-100');
    });

    view.rerender(
      <CompactSpaceBannerLead src="https://bovzk9ehhu.ufs.sh/f/second-photo-sentinel.png" />,
    );
    expect(photoClasses(view.container)).toContain('opacity-0');
  });
});
