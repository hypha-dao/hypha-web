// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
} from '@hypha-platform/core/client';
import {
  resetCallSpaceAccentCacheForTests,
  useCallSpaceAccent,
} from '../use-call-space-accent';

type Images = { leadImage?: string | null; logoUrl?: string | null };

let spaces: Record<string, Images | undefined>;
vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hypha-platform/core/client')>()),
  useSpaceBySlug: (slug: string) => ({
    space: spaces[slug],
    isLoading: Boolean(slug) && !spaces[slug],
  }),
}));

const banner = vi.hoisted(() => vi.fn());
const logo = vi.hoisted(() => vi.fn());
vi.mock('../../../spaces/components/space-accent-from-images', () => ({
  sampleBannerReading: banner,
  sampleImageToAccent: logo,
}));

const contextStyle = vi.hoisted(() => ({ '--space-accent': 'context' }));
vi.mock('../../../spaces/components/space-accent-portal-context', () => ({
  useSpaceAccentPortalStyles: () => contextStyle,
}));

vi.mock('../../../spaces/utils/space-accent-scope-style', () => ({
  DEFAULT_SPACE_SCOPE_STYLE: {},
  buildSpaceScopeStyleFromSampledAccents: (o: {
    bannerAccent: string | null;
    logoAccent: string | null;
  }) => ({ '--space-accent': o.bannerAccent ?? o.logoAccent }),
}));

const reading = (hex: string | null) => ({ hex, profile: null });
// Hosts the sampler can read: an unreadable one never counts as a failed load.
const PURPLE = 'https://utfs.io/f/rio.png';
const RED = 'https://utfs.io/f/vasiliki.png';
const LOGO = 'https://utfs.io/f/logo.png';

function renderAccent(slug: string | null) {
  return renderHook(({ slug }) => useCallSpaceAccent(slug), {
    initialProps: { slug },
  });
}
const accentOf = (style: object) =>
  (style as Record<string, unknown>)['--space-accent'];
const flush = () => act(async () => undefined);

beforeEach(() => {
  resetCallSpaceAccentCacheForTests();
  spaces = {
    rio: { leadImage: PURPLE },
    vasiliki: { leadImage: RED },
  };
  banner.mockReset();
  banner.mockImplementation(async (src: string) =>
    reading(src === PURPLE ? 'purple' : 'red'),
  );
  logo.mockReset();
  logo.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useCallSpaceAccent', () => {
  it('no slug: the surrounding accent, nothing sampled', async () => {
    const { result } = renderAccent(null);
    await flush();
    expect(result.current).toBe(contextStyle);
    expect(banner).not.toHaveBeenCalled();
    expect(logo).not.toHaveBeenCalled();
  });

  it('space still loading: the surrounding accent, nothing sampled', async () => {
    spaces.rio = undefined;
    const { result, rerender } = renderAccent('rio');
    await flush();
    expect(result.current).toBe(contextStyle);
    expect(banner).not.toHaveBeenCalled();

    spaces.rio = { leadImage: PURPLE };
    rerender({ slug: 'rio' });
    await flush();
    expect(accentOf(result.current)).toBe('purple');
  });

  it('sampling in flight: the surrounding accent until it resolves', async () => {
    let resolve!: (value: ReturnType<typeof reading>) => void;
    banner.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result } = renderAccent('rio');
    await flush();
    expect(result.current).toBe(contextStyle);
    await act(async () => resolve(reading('purple')));
    expect(accentOf(result.current)).toBe('purple');
  });

  it('a result for the previous slug is dropped', async () => {
    const pending = new Map<
      string,
      (value: ReturnType<typeof reading>) => void
    >();
    banner.mockImplementation(
      (src: string) => new Promise((r) => pending.set(src, r)),
    );
    const { result, rerender } = renderAccent('rio');
    await flush();
    rerender({ slug: 'vasiliki' });
    await flush();

    await act(async () => pending.get(RED)!(reading('red')));
    expect(accentOf(result.current)).toBe('red');
    await act(async () => pending.get(PURPLE)!(reading('purple')));
    expect(accentOf(result.current)).toBe('red');
  });

  it('does not show the previous space’s accent while the next one loads', async () => {
    const { result, rerender } = renderAccent('rio');
    await flush();
    expect(accentOf(result.current)).toBe('purple');
    spaces.vasiliki = undefined;
    rerender({ slug: 'vasiliki' });
    await flush();
    expect(result.current).toBe(contextStyle);
  });

  it('new images of the same space: keeps its color until the new one is sampled', async () => {
    const { result, rerender } = renderAccent('rio');
    await flush();
    let resolve!: (value: ReturnType<typeof reading>) => void;
    banner.mockReturnValue(new Promise((r) => (resolve = r)));
    spaces.rio = { leadImage: RED };
    rerender({ slug: 'rio' });
    await flush();
    expect(accentOf(result.current)).toBe('purple');
    await act(async () => resolve(reading('red')));
    expect(accentOf(result.current)).toBe('red');
  });

  it('nothing could be sampled: the surrounding accent, and not cached', async () => {
    banner.mockResolvedValue(reading(null));
    const first = renderAccent('rio');
    await flush();
    expect(first.result.current).toBe(contextStyle);
    first.unmount();

    banner.mockResolvedValue(reading('purple'));
    const second = renderAccent('rio');
    await flush();
    expect(accentOf(second.result.current)).toBe('purple');
  });

  describe('the banner fails to load but the logo is read', () => {
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });

    beforeEach(() => {
      vi.useFakeTimers();
      spaces.rio = { leadImage: PURPLE, logoUrl: LOGO };
      logo.mockResolvedValue('logo-red');
      banner.mockResolvedValue(reading(null));
    });

    it('shows the logo color, then the right one once the banner loads', async () => {
      const { result } = renderAccent('rio');
      await advance(0);
      expect(accentOf(result.current)).toBe('logo-red');
      banner.mockResolvedValue(reading('purple'));
      await advance(5_000);
      expect(accentOf(result.current)).toBe('purple');
      await advance(120_000);
      expect(banner).toHaveBeenCalledTimes(2);
    });

    it('does not cache the logo color for the next mount', async () => {
      const first = renderAccent('rio');
      await advance(0);
      first.unmount();
      banner.mockResolvedValue(reading('purple'));
      const second = renderAccent('rio');
      await advance(0);
      expect(accentOf(second.result.current)).toBe('purple');
    });

    it('stops after two retries, and on unmount', async () => {
      const first = renderAccent('rio');
      await advance(120_000);
      expect(banner).toHaveBeenCalledTimes(3);
      first.unmount();

      banner.mockClear();
      const second = renderAccent('rio');
      await advance(0);
      second.unmount();
      await advance(120_000);
      expect(banner).toHaveBeenCalledTimes(1);
    });
  });

  it('an image that can never be read is not retried, and the result is cached', async () => {
    spaces.rio = { leadImage: PURPLE, logoUrl: 'https://utfs.io/f/logo.svg' };
    const first = renderAccent('rio');
    await flush();
    first.unmount();
    renderAccent('rio');
    await flush();
    expect(banner).toHaveBeenCalledTimes(1);
  });

  it('sampling throws: the surrounding accent', async () => {
    banner.mockRejectedValue(new Error('canvas'));
    const { result } = renderAccent('rio');
    await flush();
    expect(result.current).toBe(contextStyle);
  });

  it('caches by slug and image URLs', async () => {
    const first = renderAccent('rio');
    await flush();
    first.unmount();
    const second = renderAccent('rio');
    expect(accentOf(second.result.current)).toBe('purple');
    await flush();
    expect(banner).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['missing', {}],
    ['blank', { leadImage: '  ', logoUrl: '' }],
    ['unsafe', { leadImage: 'javascript:x', logoUrl: '//evil.test/a.png' }],
  ])('%s images: samples the space page’s defaults', async (_, images) => {
    spaces.rio = images;
    renderAccent('rio');
    await flush();
    expect(banner).toHaveBeenCalledWith(DEFAULT_SPACE_LEAD_IMAGE);
    expect(logo).toHaveBeenCalledWith(DEFAULT_SPACE_AVATAR_IMAGE);
  });
});
