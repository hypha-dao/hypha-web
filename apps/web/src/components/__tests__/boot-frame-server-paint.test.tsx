import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetBootReadyForTests } from '@hypha-platform/epics/boot-ready';

const route = vi.hoisted(() => ({ pathname: '/en/home' }));

vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
}));
// `packages/epics` resolves its own install of Next (other peer set), so the
// hook it imports is a second module as far as the test runner is concerned.
vi.mock(
  '../../../../../packages/epics/node_modules/next/navigation.js',
  () => ({
    usePathname: () => route.pathname,
  }),
);

import { BootFrame } from '../boot-frame';
import { TabSegmentLoading } from '../../app/(main)/[lang]/dho/[id]/@tab/_components/tab-segment-loading';

// No `window` here: this is the HTML the server sends.
function frameHtml(pathname: string) {
  route.pathname = pathname;
  return renderToStaticMarkup(
    <BootFrame
      rootLabel="Opening Hypha"
      spaceLabelTemplate="Opening {name}"
      gates={['fonts', 'page']}
    />,
  );
}

function loadingHtml(pathname: string) {
  route.pathname = pathname;
  return renderToStaticMarkup(<TabSegmentLoading layout="overview" />);
}

describe('opening frame in the server HTML', () => {
  beforeEach(() => {
    resetBootReadyForTests();
  });

  it('on a space it leaves with the page HTML, by a style rule', () => {
    const html = frameHtml('/en/dho/hypha-platform/overview');
    expect(html).toContain('data-boot-leaves="paint"');
    expect(html).toContain('body:has([data-boot-page]:not([hidden] *))');
    expect(html).toContain('Opening');
  });

  it('on Network too', () => {
    expect(frameHtml('/en/network')).toContain('data-boot-leaves="paint"');
  });

  it.each(['/en', '/en/home', '/en/messages', '/en/my-wallet'])(
    'on %s it waits for the browser, as before',
    (pathname) => {
      const html = frameHtml(pathname);
      expect(html).toContain('Opening Hypha');
      expect(html).not.toContain('data-boot-leaves');
      expect(html).not.toContain('data-boot-page');
    },
  );
});

describe('screen loading mask in the server HTML', () => {
  beforeEach(() => {
    resetBootReadyForTests();
  });

  it('a space screen sends its mask, so the frame does not uncover a blank page', () => {
    expect(loadingHtml('/en/dho/hypha-platform/overview')).not.toBe('');
  });

  it('a screen that opens under the frame stays blank, as before', () => {
    expect(loadingHtml('/en/home')).toBe('');
  });
});
