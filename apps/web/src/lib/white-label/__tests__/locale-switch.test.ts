import { describe, expect, it } from 'vitest';
import {
  WL_SECTIONS,
  classifyLink,
  localeSwitchHref,
  resolve,
  sectionHref,
  type ResolveOptions,
  type WhiteLabelConfig,
  type WhiteLabelLinkContext,
} from '..';

const LOCALES = ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'];
const OPTIONS: ResolveOptions = { locales: LOCALES, defaultLocale: 'en' };
const HOST = 'space.partner.example';
const CONFIG: WhiteLabelConfig = {
  clients: [
    {
      id: 'embed-client',
      spaces: [
        { slug: 'space-one', framingOrigins: ['https://partner.example'] },
      ],
    },
  ],
  hostClients: [
    {
      id: 'host-client',
      hosts: [{ host: HOST, spaceSlug: 'space-one' }],
    },
  ],
  mainHosts: ['app.example'],
};
const hostCtx: Extract<WhiteLabelLinkContext, { mode: 'host' }> = {
  mode: 'host',
  spaceSlug: 'space-one',
  lang: 'en',
  fullAppOrigin: 'https://app.example',
};
const embedCtx: Extract<WhiteLabelLinkContext, { mode: 'embed' }> = {
  mode: 'embed',
  spaceSlug: 'space-one',
  lang: 'en',
};

const to = (
  ctx: WhiteLabelLinkContext,
  path: string,
  next: string,
  search = '',
) => localeSwitchHref(ctx, path, search, next, LOCALES);

describe('localeSwitchHref: host', () => {
  it('replaces the locale segment, keeps section, detail path and query', () => {
    expect(to(hostCtx, '/en/agreements', 'pt')).toBe('/pt/agreements');
    expect(
      to(hostCtx, '/en/agreements/some-proposal/voters', 'de', '?x=1&y=2'),
    ).toBe('/de/agreements/some-proposal/voters?x=1&y=2');
  });
  it('adds the locale when the path has none (bare section, landing)', () => {
    expect(to(hostCtx, '/treasury', 'fr')).toBe('/fr/treasury');
    expect(to(hostCtx, '/', 'nl')).toBe('/nl');
  });
  it('reads an encoded locale segment as the locale', () => {
    expect(to(hostCtx, '/%70t/members', 'es')).toBe('/es/members');
  });
  it('does not take a section or a detail slug for a locale', () => {
    expect(to(hostCtx, '/members', 'pt')).toBe('/pt/members');
    expect(to(hostCtx, '/agreements/no-such', 'pt')).toBe(
      '/pt/agreements/no-such',
    );
  });
  it('never produces a main-app URL or another origin', () => {
    for (const path of ['/', '/en', '/en/members', '/members']) {
      const href = to(hostCtx, path, 'pt');
      expect(href.startsWith('/')).toBe(true);
      expect(href.startsWith('//')).toBe(false);
      expect(href).not.toContain('/dho/');
    }
  });
});

describe('localeSwitchHref: frame', () => {
  it('keeps /embed/<slug>, the rest and the query (client)', () => {
    expect(
      to(embedCtx, '/embed/space-one/en/treasury', 'pt', '?client=c1'),
    ).toBe('/embed/space-one/pt/treasury?client=c1');
    expect(to(embedCtx, '/embed/space-one/treasury', 'pt')).toBe(
      '/embed/space-one/pt/treasury',
    );
    expect(to(embedCtx, '/embed/space-one', 'de')).toBe('/embed/space-one/de');
  });
  it('keeps the client the server selected when the URL has none (chosen from the embedding page)', () => {
    const withSelected = { ...embedCtx, clientId: 'c2' };
    expect(to(withSelected, '/embed/space-one/en/members', 'pt')).toBe(
      '/embed/space-one/pt/members?client=c2',
    );
    expect(
      to(withSelected, '/embed/space-one/en/members', 'pt', '?client=c2&x=1'),
    ).toBe('/embed/space-one/pt/members?client=c2&x=1');
  });
  it('a host never gets a client query', () => {
    expect(to(hostCtx, '/en/members', 'pt', '?x=1')).toBe('/pt/members?x=1');
  });
  it('an unexpected path stays in the frame (the Space root, never the main-app home)', () => {
    expect(to(embedCtx, '/somewhere/else', 'pt', '?client=c1')).toBe(
      '/embed/space-one/pt?client=c1',
    );
  });
});

describe('localeSwitchHref: round trip through the resolver', () => {
  it.each(LOCALES)(
    'host: /%s reaches the same section, cookie set from the path',
    (next) => {
      for (const section of WL_SECTIONS) {
        const href = to(hostCtx, `/en/${section}`, next);
        expect(resolve(HOST, href, CONFIG, OPTIONS)).toMatchObject({
          kind: 'rewrite',
          mode: 'host',
          locale: next,
          localeFromPath: true,
          pathname: `/wl/space-one/${next}/${section}`,
        });
      }
    },
  );
  it.each(LOCALES)('frame: /embed/.../%s reaches the same section', (next) => {
    const href = to(embedCtx, '/embed/space-one/en/members', next);
    const decision = resolve('app.example', href, CONFIG, OPTIONS);
    expect(decision).toMatchObject({
      kind: 'rewrite',
      mode: 'embed',
      locale: next,
      pathname: `/wl/space-one/${next}/members`,
    });
    // The path locale is the decision's locale. The cookie is a separate
    // input, used only when the path names no locale.
    expect(decision).not.toHaveProperty('localeFromPath', true);
  });
  it('a host cookie does not override a path locale, and a bare path follows the cookie', () => {
    expect(
      resolve(HOST, '/pt/members', CONFIG, { ...OPTIONS, localeCookie: 'de' }),
    ).toMatchObject({ locale: 'pt' });
    expect(
      resolve(HOST, '/members', CONFIG, { ...OPTIONS, localeCookie: 'pt' }),
    ).toMatchObject({ locale: 'pt', localeFromPath: false });
  });
});

describe('links keep the chosen locale', () => {
  it('section hrefs carry the page language (host and frame)', () => {
    expect(sectionHref({ ...hostCtx, lang: 'pt' }, 'members')).toBe(
      '/pt/members',
    );
    expect(sectionHref({ ...embedCtx, lang: 'pt' }, 'members')).toBe(
      '/embed/space-one/pt/members',
    );
  });
  it('the guard keeps a main-app link inside the Space in the page language', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/members',
        { ...hostCtx, lang: 'pt' },
        'https://space.partner.example',
        LOCALES,
      ),
    ).toMatchObject({ kind: 'internal' });
  });
  it('a pinned deep link keeps its own locale', () => {
    const decision = classifyLink(
      '/de/members',
      { ...hostCtx, lang: 'pt' },
      'https://space.partner.example',
      LOCALES,
    );
    expect(decision).toEqual({ kind: 'internal', href: '/de/members' });
    expect(
      classifyLink(
        '/embed/space-one/de/members',
        { ...embedCtx, lang: 'pt' },
        'https://app.example',
        LOCALES,
      ),
    ).toEqual({ kind: 'internal', href: '/embed/space-one/de/members' });
  });
});
