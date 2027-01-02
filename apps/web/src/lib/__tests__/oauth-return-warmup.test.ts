import { describe, expect, it, vi } from 'vitest';

import {
  WARMUP_MAX_ASSETS,
  createAssetCollector,
  warmReturnDestination,
} from '../oauth-return-warmup';

/** A page as the build sends it: tags with full paths, data with bare ones. */
const HEAD = [
  '<link rel="stylesheet" href="/_next/static/css/0a1b2c3d.css" data-precedence="next"/>',
  '<script src="/_next/static/chunks/webpack-5f6e7d8c.js" async=""></script>',
  '<script src="/_next/static/chunks/app/(main)/%5Blang%5D/layout-9a8b7c6d.js" async=""></script>',
].join('');
const DATA =
  '<script>self.__next_f.push([1,"5:I[4242,[\\"777\\",\\"static/chunks/777-1a2b3c4d.js\\",\\"8181\\",\\"static/chunks/app/(main)/[lang]/network/page-4d3c2b1a.js\\"],\\"default\\"]\\n"])</script>';

const hrefs = (assets: { href: string }[]) => assets.map((a) => a.href);

describe('createAssetCollector', () => {
  it('finds the scripts and styles of the build, each once, as the browser asks for them', () => {
    const collector = createAssetCollector();
    const found = collector.push(HEAD + DATA + HEAD);
    expect(found).toEqual([
      { href: '/_next/static/css/0a1b2c3d.css', as: 'style' },
      { href: '/_next/static/chunks/webpack-5f6e7d8c.js', as: 'script' },
      {
        href: '/_next/static/chunks/app/(main)/%5Blang%5D/layout-9a8b7c6d.js',
        as: 'script',
      },
      { href: '/_next/static/chunks/777-1a2b3c4d.js', as: 'script' },
      {
        href: '/_next/static/chunks/app/(main)/%5Blang%5D/network/page-4d3c2b1a.js',
        as: 'script',
      },
    ]);
    expect(collector.push(HEAD)).toEqual([]);
  });

  it('finds a file whose address is split between two parts of the text', () => {
    const text = HEAD + DATA;
    for (const cut of [60, 100, 150, text.length - 40]) {
      const whole = hrefs(createAssetCollector().push(text));
      const collector = createAssetCollector();
      const parts = [
        ...collector.push(text.slice(0, cut)),
        ...collector.push(text.slice(cut)),
      ];
      expect(hrefs(parts).sort()).toEqual([...whole].sort());
    }
  });

  it('gives the files named in the data the deployment the tags carry', () => {
    const collector = createAssetCollector();
    const found = collector.push(
      '<script src="/_next/static/chunks/main-aa11.js?dpl=dpl_Sentinel9x" async=""></script>' +
        DATA,
    );
    expect(hrefs(found)).toEqual([
      '/_next/static/chunks/main-aa11.js?dpl=dpl_Sentinel9x',
      '/_next/static/chunks/777-1a2b3c4d.js?dpl=dpl_Sentinel9x',
      '/_next/static/chunks/app/(main)/%5Blang%5D/network/page-4d3c2b1a.js?dpl=dpl_Sentinel9x',
    ]);
  });

  it('takes nothing that is not a script or stylesheet of the build', () => {
    const collector = createAssetCollector();
    expect(
      collector.push(
        [
          '<script src="https://evil.example/static/chunks/x.js.map"></script>',
          '<script src="/api/v1/static/thing.js"></script>',
          '<img src="/_next/static/media/logo.png"/>',
          '<a href="/_next/static/chunks/data.json">x</a>',
          '"static/chunks/../../api/secret.js"',
          '<script src="//evil.example/a.js"></script>',
        ].join(''),
      ),
    ).toEqual([]);
  });

  it('stops at its bound', () => {
    const collector = createAssetCollector();
    const many = Array.from(
      { length: WARMUP_MAX_ASSETS + 25 },
      (_, index) => `"static/chunks/${index}-abc.js"`,
    ).join(',');
    expect(collector.push(many)).toHaveLength(WARMUP_MAX_ASSETS);
    expect(collector.push('"static/chunks/one-more.js"')).toEqual([]);
  });
});

type FakeLink = {
  rel: string;
  as: string;
  href: string;
  attributes: Record<string, string>;
  setAttribute: (name: string, value: string) => void;
};

function fakeDocument() {
  const links: FakeLink[] = [];
  return {
    links,
    document: {
      createElement: () => {
        const link: FakeLink = {
          rel: '',
          as: '',
          href: '',
          attributes: {},
          setAttribute(name, value) {
            this.attributes[name] = value;
          },
        };
        return link;
      },
      head: {
        appendChild: (link: FakeLink) => {
          links.push(link);
          return link;
        },
      },
    } as never,
  };
}

const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
    ...init,
  });

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('warmReturnDestination', () => {
  it('asks for the page once, as a document, and preloads its files at low priority', async () => {
    const fetchMock = vi.fn(async () => html(HEAD + DATA));
    const { links, document } = fakeDocument();
    warmReturnDestination('/en/network?tab=x#top', {
      fetch: fetchMock as never,
      document,
    });
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/en/network?tab=x');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toEqual({ Accept: 'text/html' });

    expect(links.map((link) => [link.rel, link.as, link.href])).toEqual([
      ['preload', 'style', '/_next/static/css/0a1b2c3d.css'],
      ['preload', 'script', '/_next/static/chunks/webpack-5f6e7d8c.js'],
      [
        'preload',
        'script',
        '/_next/static/chunks/app/(main)/%5Blang%5D/layout-9a8b7c6d.js',
      ],
      ['preload', 'script', '/_next/static/chunks/777-1a2b3c4d.js'],
      [
        'preload',
        'script',
        '/_next/static/chunks/app/(main)/%5Blang%5D/network/page-4d3c2b1a.js',
      ],
    ]);
    expect(links.every((l) => l.attributes.fetchpriority === 'low')).toBe(true);
  });

  it('preloads nothing for an error, for something that is not a page, or when the request fails', async () => {
    const answers = [
      async () => html(HEAD, { status: 500 }),
      async () =>
        new Response(JSON.stringify({ a: '/_next/static/chunks/a.js' }), {
          headers: { 'content-type': 'application/json' },
        }),
      async () => {
        throw new TypeError('offline-sentinel');
      },
    ];
    for (const answer of answers) {
      const { links, document } = fakeDocument();
      expect(() =>
        warmReturnDestination('/en/network', {
          fetch: vi.fn(answer) as never,
          document,
        }),
      ).not.toThrow();
      await settle();
      expect(links).toEqual([]);
    }
  });

  it('asks for nothing that is not a path on this site', async () => {
    const fetchMock = vi.fn(async () => html(HEAD));
    const { links, document } = fakeDocument();
    for (const path of ['//evil.example/', 'https://evil.example/', '']) {
      warmReturnDestination(path, { fetch: fetchMock as never, document });
    }
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(links).toEqual([]);
  });

  it('adds nothing after it was stopped', async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    const { links, document } = fakeDocument();
    const stop = warmReturnDestination('/en/network', {
      fetch: fetchMock as never,
      document,
    });
    stop();
    answer(html(HEAD));
    await settle();
    expect(links).toEqual([]);
  });
});
