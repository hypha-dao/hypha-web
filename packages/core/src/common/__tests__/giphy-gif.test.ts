import { describe, expect, it, vi } from 'vitest';

import {
  clampGiphyQuery,
  giphyGifId,
  isGiphyCdnUrl,
  mapGiphyGif,
  mapGiphyGifList,
  pickGiphyDownloadUrl,
} from '../giphy-gif';
import { downloadGiphyGif, listGiphyGifs } from '../server/giphy-client';

vi.mock('server-only', () => ({}));

const PREVIEW = {
  url: 'https://media.giphy.com/media/abc/200w.gif',
  width: '200',
  height: '120',
};

function gifPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: 'abc123',
    title: 'A wave',
    images: {
      fixed_width_small: PREVIEW,
      downsized: {
        url: 'https://media.giphy.com/media/abc/downsized.gif',
        width: '400',
        height: '240',
      },
    },
    ...overrides,
  };
}

describe('giphy gif mapping', () => {
  it('keeps a gif whose preview is on the GIPHY CDN', () => {
    expect(mapGiphyGif(gifPayload())).toEqual({
      id: 'abc123',
      title: 'A wave',
      previewUrl: PREVIEW.url,
      width: 200,
      height: 120,
    });
  });

  it('drops a gif whose preview host is not GIPHY', () => {
    expect(
      mapGiphyGif(
        gifPayload({
          images: {
            fixed_width_small: {
              url: 'https://evil.example/gif',
              width: '10',
              height: '10',
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('drops an id that could change the request path', () => {
    expect(giphyGifId('../admin')).toBeNull();
    expect(giphyGifId('abc123')).toBe('abc123');
    expect(mapGiphyGif(gifPayload({ id: 'a/b' }))).toBeNull();
  });

  it('maps only the valid rows in a search payload', () => {
    expect(
      mapGiphyGifList({
        data: [gifPayload(), { id: 'nope' }, null],
      }),
    ).toHaveLength(1);
  });

  it('trims and caps the search query', () => {
    expect(clampGiphyQuery('  hello  ')).toBe('hello');
    expect(clampGiphyQuery('x'.repeat(80))).toHaveLength(50);
    expect(clampGiphyQuery(null)).toBe('');
  });

  it('accepts only https GIPHY hosts for download', () => {
    expect(isGiphyCdnUrl('https://media0.giphy.com/a.gif')).toBe(true);
    expect(isGiphyCdnUrl('http://media.giphy.com/a.gif')).toBe(false);
    expect(isGiphyCdnUrl('https://giphy.com.evil.test/a.gif')).toBe(false);
    expect(
      pickGiphyDownloadUrl({
        downsized: { url: 'https://files.example/a.gif' },
      }),
    ).toBeNull();
  });

  it('prefers a chat-sized download over the large downsized file', () => {
    expect(
      pickGiphyDownloadUrl({
        fixed_width: {
          url: 'https://media.giphy.com/media/abc/200w.gif',
        },
        downsized: {
          url: 'https://media.giphy.com/media/abc/downsized.gif',
        },
        original: {
          url: 'https://media.giphy.com/media/abc/original.gif',
        },
      }),
    ).toBe('https://media.giphy.com/media/abc/200w.gif');
  });

  it('skips downsized_small (MP4-only) when picking a download URL', () => {
    expect(
      pickGiphyDownloadUrl({
        downsized_small: {
          url: 'https://media.giphy.com/media/abc/downsized_small.mp4',
        },
        downsized: {
          url: 'https://media.giphy.com/media/abc/downsized.gif',
        },
      }),
    ).toBe('https://media.giphy.com/media/abc/downsized.gif');
  });
});

describe('giphy client', () => {
  it('asks GIPHY for trending when the query is empty', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('/trending?');
      expect(String(input)).toContain('rating=pg-13');
      expect(String(input)).not.toContain('q=');
      return new Response(JSON.stringify({ data: [gifPayload()] }), {
        status: 200,
      });
    });
    const gifs = await listGiphyGifs({
      apiKey: 'secret-key',
      query: '',
      fetchImpl,
    });
    expect(gifs).toHaveLength(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      'api_key=secret-key',
    );
  });

  it('downloads a chat-sized rendition and refuses an oversized file', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/gifs/abc123?')) {
        return new Response(JSON.stringify({ data: gifPayload() }), {
          status: 200,
        });
      }
      expect(url).toBe('https://media.giphy.com/media/abc/downsized.gif');
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/gif', 'content-length': '3' },
      });
    });
    const result = await downloadGiphyGif({
      apiKey: 'secret-key',
      id: 'abc123',
      fetchImpl,
    });
    expect(result).toEqual({
      ok: true,
      bytes: new Uint8Array([1, 2, 3]),
      contentType: 'image/gif',
    });

    const huge = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/gifs/abc123?')) {
        return new Response(JSON.stringify({ data: gifPayload() }), {
          status: 200,
        });
      }
      return new Response(new Uint8Array([1]), {
        status: 200,
        headers: {
          'content-type': 'image/gif',
          'content-length': String(9 * 1024 * 1024),
        },
      });
    });
    expect(
      await downloadGiphyGif({
        apiKey: 'secret-key',
        id: 'abc123',
        fetchImpl: huge,
      }),
    ).toEqual({ ok: false, reason: 'too_large' });
  });

  it('refuses a streamed body that exceeds the size limit without content-length', async () => {
    const oversized = new Uint8Array(9 * 1024 * 1024);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/gifs/abc123?')) {
        return new Response(JSON.stringify({ data: gifPayload() }), {
          status: 200,
        });
      }
      return new Response(oversized, {
        status: 200,
        headers: { 'content-type': 'image/gif' },
      });
    });
    expect(
      await downloadGiphyGif({
        apiKey: 'secret-key',
        id: 'abc123',
        fetchImpl,
      }),
    ).toEqual({ ok: false, reason: 'too_large' });
  });

  it('refuses an id that is not a GIPHY id', async () => {
    const fetchImpl = vi.fn();
    expect(
      await downloadGiphyGif({
        apiKey: 'secret-key',
        id: 'a/b',
        fetchImpl,
      }),
    ).toEqual({ ok: false, reason: 'invalid' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
