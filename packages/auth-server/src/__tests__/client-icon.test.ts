import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthDbPool } from '../db';

// The production transport looks the host up with `node:dns/promises`; the tests answer instead
// (`@better-auth/cimd` is inlined in vitest.config.ts so this mock reaches it).
const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock('node:dns/promises', () => ({
  lookup: dns.lookup,
  default: { lookup: dns.lookup },
}));
import {
  CIMD_ICON_HOSTS,
  CLIENT_ICON_CACHE,
  CLIENT_ICON_MAX_BYTES,
  CLIENT_ICON_MISS_CACHE,
  checkIconBytes,
  clientIconPath,
  fetchClientIcon,
  fetchIconResource,
  handleClientIconRequest,
  iconVersion,
  isIconAddressAllowed,
  type IconResourceFetch,
} from '../client-icon';

// --- image fixtures (headers only: the check reads the first bytes, never decodes) ---------

const u32 = (n: number) => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const text = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const chunk = (type: string, data: number[] = []) => [
  ...u32(data.length),
  ...text(type),
  ...data,
  0,
  0,
  0,
  0, // CRC (not checked)
];
const png = (w: number, h: number, extra: number[][] = []) =>
  new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...extra.flat(),
    ...chunk('IDAT', [1, 2, 3]),
    ...chunk('IEND'),
  ]);
const apng = (w: number, h: number) =>
  png(w, h, [chunk('acTL', [...u32(2), ...u32(0)])]);

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const jpeg = (w: number, h: number) =>
  new Uint8Array([
    0xff,
    0xd8,
    // APP0 (JFIF), length 16
    0xff,
    0xe0,
    ...u16(16),
    ...text('JFIF'),
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    // SOF0: length, precision, height, width, components
    0xff,
    0xc0,
    ...u16(11),
    8,
    ...u16(h),
    ...u16(w),
    1,
    1,
    0x11,
    0,
    0xff,
    0xd9,
  ]);

const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const riff = (body: number[]) =>
  new Uint8Array([
    ...text('RIFF'),
    ...le24(body.length + 4),
    0,
    ...text('WEBP'),
    ...body,
  ]);
const webpLossy = (w: number, h: number) =>
  riff([
    ...text('VP8 '),
    ...le24(18),
    0,
    0,
    0,
    0,
    0x9d,
    0x01,
    0x2a,
    w & 255,
    (w >> 8) & 0x3f,
    h & 255,
    (h >> 8) & 0x3f,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
const webpLossless = (w: number, h: number) => {
  const W = w - 1;
  const H = h - 1;
  return riff([
    ...text('VP8L'),
    ...le24(10),
    0,
    0x2f,
    W & 255,
    ((W >> 8) & 0x3f) | ((H & 3) << 6),
    (H >> 2) & 255,
    (H >> 10) & 0x0f,
    0,
    0,
    0,
    0,
    0,
  ]);
};
const webpExtended = (w: number, h: number, animated: boolean) =>
  riff([
    ...text('VP8X'),
    ...le24(10),
    0,
    animated ? 0x02 : 0x00,
    0,
    0,
    0,
    ...le24(w - 1),
    ...le24(h - 1),
    0,
    0,
  ]);
const gif = new Uint8Array([...text('GIF89a'), 16, 0, 16, 0, 0, 0, 0]);
const svg = new Uint8Array(
  text('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>'),
);

describe('checkIconBytes: type and size from the first bytes', () => {
  it.each([
    ['png', png(64, 48), 'image/png', 64, 48],
    ['jpeg', jpeg(120, 90), 'image/jpeg', 120, 90],
    ['webp lossy', webpLossy(256, 128), 'image/webp', 256, 128],
    ['webp lossless', webpLossless(300, 200), 'image/webp', 300, 200],
    ['webp extended', webpExtended(512, 512, false), 'image/webp', 512, 512],
    ['the largest allowed', png(1024, 1024), 'image/png', 1024, 1024],
  ])('accepts %s', (_name, bytes, type, width, height) => {
    expect(checkIconBytes(bytes)).toEqual({ type, width, height });
  });

  it.each([
    ['svg', svg],
    ['gif', gif],
    ['animated png', apng(64, 64)],
    ['animated webp', webpExtended(64, 64, true)],
    ['a png wider than 1024', png(1025, 10)],
    ['a png that declares 30000 x 30000', png(30000, 30000)],
    ['a jpeg taller than 1024', jpeg(10, 2000)],
    ['a png of zero width', png(0, 10)],
    ['empty bytes', new Uint8Array()],
    ['html', new Uint8Array(text('<!doctype html><title>x</title>'))],
    ['a png signature only', png(10, 10).subarray(0, 8)],
  ])('refuses %s', (_name, bytes) => {
    expect(checkIconBytes(bytes)).toBeNull();
  });
});

describe('isIconAddressAllowed: only a source Hypha trusts', () => {
  const cimd = (clientId: string, icon: string) =>
    isIconAddressAllowed({ kind: 'cimd', clientId, icon });

  it('CIMD: the proven domain and its subdomains', () => {
    const id = 'https://app.example.com/oauth/client.json';
    expect(cimd(id, 'https://app.example.com/logo.png')).toBe(true);
    expect(cimd(id, 'https://cdn.app.example.com/logo.png')).toBe(true);
    expect(cimd(id, 'https://APP.example.com/logo.png')).toBe(true);
  });

  it('CIMD: never another host, a parent domain or a look-alike', () => {
    const id = 'https://app.example.com/oauth/client.json';
    expect(cimd(id, 'https://example.com/logo.png')).toBe(false);
    expect(cimd(id, 'https://other.example.org/logo.png')).toBe(false);
    expect(cimd(id, 'https://evilapp.example.com/logo.png')).toBe(false);
    expect(cimd(id, 'https://app.example.com.evil.test/logo.png')).toBe(false);
  });

  it('CIMD: a host listed for the proven domain (ChatGPT logo on its CDN)', () => {
    expect(CIMD_ICON_HOSTS['chatgpt.com']).toContain(
      'persistent.oaistatic.com',
    );
    expect(
      cimd(
        'https://chatgpt.com/oauth/client.json',
        'https://persistent.oaistatic.com/sonic/misc/openai-logo.png',
      ),
    ).toBe(true);
    // The listing is per proven domain: another app cannot use OpenAI's CDN.
    expect(
      cimd(
        'https://evil.example.com/client.json',
        'https://persistent.oaistatic.com/sonic/misc/openai-logo.png',
      ),
    ).toBe(false);
  });

  it('registered: any https host Hypha set', () => {
    expect(
      isIconAddressAllowed({
        kind: 'registered',
        clientId: 'hypha-cursor',
        icon: 'https://cdn.example.net/cursor.png',
      }),
    ).toBe(true);
  });

  it('DCR: never, even on its own domain', () => {
    expect(
      isIconAddressAllowed({
        kind: 'dcr',
        clientId: 'https://app.example.com/x',
        icon: 'https://app.example.com/logo.png',
      }),
    ).toBe(false);
  });

  it.each([
    'http://app.example.com/logo.png',
    'https://user:pw@app.example.com/logo.png',
    'https://app.example.com:8443/logo.png',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    'not a url',
    '',
  ])('refuses the address %s', (icon) => {
    for (const kind of ['registered', 'cimd'] as const)
      expect(
        isIconAddressAllowed({
          kind,
          clientId: 'https://app.example.com/client.json',
          icon,
        }),
      ).toBe(false);
  });
});

describe('clientIconPath: the link the page gets', () => {
  it('names the row id and the version of the address, never the client id', () => {
    const icon = 'https://app.example.com/logo.png';
    const path = clientIconPath({
      rowId: 'row_1',
      kind: 'cimd',
      clientId: 'https://app.example.com/client.json',
      icon,
    });
    expect(path).toBe(`/auth/client-icon/row_1?v=${iconVersion(icon)}`);
    expect(path).not.toContain('app.example.com');
  });

  it('a new address is a new link', () => {
    expect(iconVersion('https://a.example/1.png')).not.toBe(
      iconVersion('https://a.example/2.png'),
    );
    expect(iconVersion('https://a.example/1.png')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('null for DCR, an address not allowed, or no icon', () => {
    const base = { rowId: 'r', clientId: 'https://app.example.com/c.json' };
    expect(
      clientIconPath({
        ...base,
        kind: 'dcr',
        icon: 'https://app.example.com/l.png',
      }),
    ).toBeNull();
    expect(
      clientIconPath({
        ...base,
        kind: 'cimd',
        icon: 'https://elsewhere.example/l.png',
      }),
    ).toBeNull();
    expect(clientIconPath({ ...base, kind: 'cimd', icon: null })).toBeNull();
    expect(
      clientIconPath({
        rowId: null,
        kind: 'registered',
        clientId: 'x',
        icon: 'https://a.example/l.png',
      }),
    ).toBeNull();
  });
});

// --- fetching ---------------------------------------------------------------------------------

const ICON_URL = 'https://app.example.com/logo.png';
const serve =
  (
    body: BodyInit | null,
    init: ResponseInit = { status: 200 },
  ): IconResourceFetch =>
  async () =>
    new Response(body, init);

describe('fetchClientIcon: refusals', () => {
  it('serves a checked image with the type found in its bytes', async () => {
    const bytes = png(32, 32);
    // The host's header claims something else: the bytes decide.
    const icon = await fetchClientIcon(
      ICON_URL,
      serve(bytes, { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    expect(icon?.type).toBe('image/png');
    expect(Array.from(icon!.bytes)).toEqual(Array.from(bytes));
  });

  it('asks the transport never to follow redirects', async () => {
    let seen: RequestInit | undefined;
    await fetchClientIcon(ICON_URL, async (_url, init) => {
      seen = init;
      return new Response(png(8, 8));
    });
    expect(seen?.redirect).toBe('error');
  });

  it.each([301, 302, 307, 308])('refuses a %i redirect', async (status) => {
    expect(
      await fetchClientIcon(
        ICON_URL,
        serve(null, {
          status,
          headers: { location: 'https://127.0.0.1/x.png' },
        }),
      ),
    ).toBeNull();
  });

  it.each([204, 404, 500])('refuses status %i', async (status) => {
    expect(await fetchClientIcon(ICON_URL, serve(null, { status }))).toBeNull();
  });

  it('refuses a body over the limit by its declared length', async () => {
    expect(
      await fetchClientIcon(
        ICON_URL,
        serve(png(8, 8), {
          status: 200,
          headers: { 'content-length': String(CLIENT_ICON_MAX_BYTES + 1) },
        }),
      ),
    ).toBeNull();
  });

  it('refuses a body over the limit while reading (no length declared)', async () => {
    const big = new Uint8Array(CLIENT_ICON_MAX_BYTES + 10);
    big.set(png(8, 8));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < big.length; at += 4096)
          controller.enqueue(big.subarray(at, at + 4096));
        controller.close();
      },
    });
    expect(await fetchClientIcon(ICON_URL, serve(stream))).toBeNull();
  });

  it('accepts a body exactly at the limit', async () => {
    const full = new Uint8Array(CLIENT_ICON_MAX_BYTES);
    full.set(png(8, 8));
    expect((await fetchClientIcon(ICON_URL, serve(full)))?.type).toBe(
      'image/png',
    );
  });

  it.each([
    ['svg', svg],
    ['gif', gif],
    ['animated png', apng(16, 16)],
    ['too large', png(4096, 4096)],
  ])('refuses %s', async (_name, bytes) => {
    expect(await fetchClientIcon(ICON_URL, serve(bytes))).toBeNull();
  });

  describe('time limit (controlled clock)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives up at the deadline while the body is still arriving', async () => {
      const slow = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(png(8, 8).subarray(0, 10)); // then nothing
        },
      });
      const result = fetchClientIcon(ICON_URL, serve(slow), 50);
      await vi.advanceTimersByTimeAsync(50);
      expect(await result).toBeNull();
    });

    it('gives up at the deadline while the transport has not answered (address lookup)', async () => {
      const result = fetchClientIcon(
        ICON_URL,
        () => new Promise<Response>(() => undefined), // never settles, ignores the signal
        50,
      );
      await vi.advanceTimersByTimeAsync(50);
      expect(await result).toBeNull();
    });

    it('drops an answer that arrives after the deadline, unread', async () => {
      let answer: (response: Response) => void = () => undefined;
      let cancelled = false;
      const late = new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(png(8, 8));
            controller.close();
          },
          cancel() {
            cancelled = true;
          },
        }),
      );
      const result = fetchClientIcon(
        ICON_URL,
        () => new Promise<Response>((resolve) => (answer = resolve)),
        50,
      );
      await vi.advanceTimersByTimeAsync(50);
      expect(await result).toBeNull();
      answer(late);
      await vi.advanceTimersByTimeAsync(0);
      expect(cancelled).toBe(true);
    });

    it('an answer within the deadline is served', async () => {
      const result = fetchClientIcon(ICON_URL, serve(png(8, 8)), 50);
      await vi.advanceTimersByTimeAsync(0);
      expect((await result)?.type).toBe('image/png');
    });
  });

  it('a transport error is a refusal', async () => {
    expect(
      await fetchClientIcon(ICON_URL, async () => {
        throw new TypeError('refused');
      }),
    ).toBeNull();
  });
});

describe('fetchIconResource (the production transport): no private hosts, no http', () => {
  // The real transport with a fake address lookup (no network): it must refuse a host whose
  // answers include any address that is not public, before connecting.
  const HOST_URL = 'https://icons.example.test/logo.png';
  const answers = (...list: [string, 4 | 6][]) =>
    list.map(([address, family]) => ({ address, family }));

  beforeEach(() => {
    dns.lookup.mockReset();
  });

  it.each([
    ['IPv4 loopback', answers(['127.0.0.1', 4])],
    ['IPv6 loopback', answers(['::1', 6])],
    ['a private address', answers(['10.0.0.1', 4])],
    ['a home network address', answers(['192.168.1.1', 4])],
    ['the cloud metadata address', answers(['169.254.169.254', 4])],
    ['IPv6 link-local', answers(['fe80::1', 6])],
    [
      'a public and a private answer together',
      answers(['93.184.215.14', 4], ['10.0.0.1', 4]),
    ],
  ])('refuses a host that resolves to %s', async (_name, resolved) => {
    dns.lookup.mockResolvedValue(resolved);
    await expect(
      fetchIconResource(HOST_URL, { method: 'GET', redirect: 'error' }),
    ).rejects.toThrow(/public-routable/);
    expect(dns.lookup).toHaveBeenCalledWith('icons.example.test', {
      all: true,
      verbatim: true,
    });
    expect(await fetchClientIcon(HOST_URL, fetchIconResource, 3000)).toBeNull();
  });

  it('refuses http before any lookup', async () => {
    const url = 'http://icons.example.test/logo.png';
    await expect(
      fetchIconResource(url, { method: 'GET', redirect: 'error' }),
    ).rejects.toThrow(/requires an HTTPS URL/);
    expect(await fetchClientIcon(url, fetchIconResource, 3000)).toBeNull();
    expect(dns.lookup).not.toHaveBeenCalled();
  });
});

// --- the route ----------------------------------------------------------------------------------

type Row = {
  clientId: string;
  icon: string | null;
  disabled: boolean | null;
  clientDiscoveryId: string | null;
  registration: string | null;
};
const fakePool = (rows: Record<string, Row>) =>
  ({
    query: async (_sql: string, params?: unknown[]) => {
      const row = rows[String(params?.[0])];
      return { rows: row ? [row] : [] };
    },
  } as unknown as Pick<AuthDbPool, 'query'>);

const CIMD_ROW: Row = {
  clientId: 'https://app.example.com/client.json',
  icon: 'https://app.example.com/logo.png',
  disabled: false,
  clientDiscoveryId: 'cimd',
  registration: null,
};
const REGISTERED_ROW: Row = {
  clientId: 'hypha-cursor',
  icon: 'https://cdn.example.net/cursor.webp',
  disabled: false,
  clientDiscoveryId: null,
  registration: 'registered',
};
const DCR_ROW: Row = {
  clientId: 'dcr-123',
  icon: 'https://app.example.com/logo.png',
  disabled: false,
  clientDiscoveryId: null,
  registration: 'dcr',
};

const pool = fakePool({
  cimd1: CIMD_ROW,
  reg1: REGISTERED_ROW,
  dcr1: DCR_ROW,
  off1: { ...CIMD_ROW, disabled: true },
  far1: { ...CIMD_ROW, icon: 'https://elsewhere.example.org/logo.png' },
  none1: { ...CIMD_ROW, icon: null },
  unknown1: { ...CIMD_ROW, clientDiscoveryId: null, registration: null },
});

const call = async (
  id: string,
  v: string,
  fetchResource: IconResourceFetch = serve(png(64, 64)),
) => {
  const urls: string[] = [];
  const response = await handleClientIconRequest(
    new Request(
      `https://as.example/auth/client-icon/${id}?v=${encodeURIComponent(v)}`,
    ),
    id,
    {
      pool,
      fetchResource: async (url, init) => {
        urls.push(url);
        return fetchResource(url, init);
      },
    },
  );
  return { response, urls };
};

const expectSafeHeaders = (response: Response) => {
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(response.headers.get('Content-Security-Policy')).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
  expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe(
    'same-origin',
  );
};

describe('handleClientIconRequest', () => {
  it('serves the checked icon of a CIMD app with fixed headers', async () => {
    const { response, urls } = await call('cimd1', iconVersion(CIMD_ROW.icon!));
    expect(response.status).toBe(200);
    expect(urls).toEqual([CIMD_ROW.icon]);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('Content-Disposition')).toBe('inline');
    expect(response.headers.get('Cache-Control')).toBe(CLIENT_ICON_CACHE);
    expect(Number(response.headers.get('Content-Length'))).toBe(
      png(64, 64).length,
    );
    expectSafeHeaders(response);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png(64, 64));
  });

  it('serves the icon of a registered app from the host Hypha set', async () => {
    const { response } = await call(
      'reg1',
      iconVersion(REGISTERED_ROW.icon!),
      serve(webpLossy(64, 64)),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/webp');
  });

  it.each([
    ['a DCR app', 'dcr1', DCR_ROW.icon!],
    ['an app of unknown origin', 'unknown1', CIMD_ROW.icon!],
    ['a disabled app', 'off1', CIMD_ROW.icon!],
    [
      'a CIMD icon off its domain',
      'far1',
      'https://elsewhere.example.org/logo.png',
    ],
    ['an app without an icon', 'none1', CIMD_ROW.icon!],
    ['an unknown app', 'nobody', CIMD_ROW.icon!],
  ])('404 without fetching for %s', async (_name, id, icon) => {
    const { response, urls } = await call(id, iconVersion(icon));
    expect(response.status).toBe(404);
    expect(urls).toEqual([]);
    expect(response.headers.get('Cache-Control')).toBe(CLIENT_ICON_MISS_CACHE);
    expectSafeHeaders(response);
  });

  it('404 without fetching for an old or made-up version', async () => {
    const { response, urls } = await call(
      'cimd1',
      iconVersion('https://app.example.com/old.png'),
    );
    expect(response.status).toBe(404);
    expect(urls).toEqual([]);
  });

  it.each([
    ['a version that is not 16 hex characters', 'cimd1', 'abc'],
    ['an id with odd characters', 'cimd1/../x', iconVersion(CIMD_ROW.icon!)],
  ])('404 for %s', async (_name, id, v) => {
    const { response, urls } = await call(id, v);
    expect(response.status).toBe(404);
    expect(urls).toEqual([]);
  });

  it('404 when the icon fails its checks (an SVG)', async () => {
    const { response } = await call(
      'cimd1',
      iconVersion(CIMD_ROW.icon!),
      serve(svg, { status: 200, headers: { 'content-type': 'image/png' } }),
    );
    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe(
      'text/plain; charset=utf-8',
    );
  });

  it('404 when the database fails', async () => {
    const response = await handleClientIconRequest(
      new Request(
        `https://as.example/auth/client-icon/cimd1?v=${'0'.repeat(16)}`,
      ),
      'cimd1',
      {
        pool: {
          query: async () => {
            throw new Error('down');
          },
        } as unknown as Pick<AuthDbPool, 'query'>,
        fetchResource: serve(png(8, 8)),
      },
    );
    expect(response.status).toBe(404);
  });
});
