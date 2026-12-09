import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClientMark } from '../client-identity';

describe('ClientMark: the icon never replaces the initial until it has loaded', () => {
  it('without an icon: the initial only, no image', () => {
    const html = renderToStaticMarkup(<ClientMark name="claude code" />);
    expect(html).toContain('>C<');
    expect(html).not.toContain('<img');
  });

  it('with an icon: the initial underneath, the image from our own route, hidden until loaded', () => {
    const html = renderToStaticMarkup(
      <ClientMark
        name="ChatGPT"
        iconPath="/auth/client-icon/r1?v=0123456789abcdef"
      />,
    );
    expect(html).toContain('>C<img');
    expect(html).toContain('src="/auth/client-icon/r1?v=0123456789abcdef"');
    expect(html).toContain('alt="ChatGPT"');
    expect(html).toContain('opacity-0');
    expect(html).not.toContain('opacity-100');
    // Same box with or without an image: nothing moves when it loads or fails.
    expect(html).toContain('size-12');
    expect(html).toContain('width="48"');
  });

  it('the card size keeps its own box', () => {
    const html = renderToStaticMarkup(
      <ClientMark
        name="Cursor"
        size="md"
        iconPath="/auth/client-icon/r2?v=0123456789abcdef"
      />,
    );
    expect(html).toContain('size-10');
    expect(html).toContain('width="40"');
  });
});
