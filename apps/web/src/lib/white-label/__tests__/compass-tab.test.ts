import { describe, expect, it } from 'vitest';
import {
  isSpaceContextSectionKey,
  SPACE_CONTEXT_SECTION_KEYS,
} from '@hypha-platform/core/space-context/constants';
import {
  SPACE_CONTEXT_PATH_SEGMENT,
  SPACE_SCREEN_LAYOUT_KEYS,
} from '@hypha-platform/core/space/screen-layout';

import {
  apiAllowlistFor,
  classifyLink,
  isApiReadAllowed,
  resolve,
  screenOfTab,
  tabOfScreen,
  WL_SECTIONS,
  WL_TABS,
  type ResolveOptions,
  type Tab,
  type WhiteLabelConfig,
  type WhiteLabelLinkContext,
} from '..';

const OPTIONS: ResolveOptions = {
  locales: ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'],
  defaultLocale: 'en',
};
const HOST = 'space.partner.example';
const here = `https://${HOST}`;
const app = 'https://app.example';
const locales = OPTIONS.locales;

const hostCtx = (
  extra: Partial<Extract<WhiteLabelLinkContext, { mode: 'host' }>> = {},
): WhiteLabelLinkContext => ({
  mode: 'host',
  spaceSlug: 'space-one',
  lang: 'en',
  fullAppOrigin: app,
  ...extra,
});
const embedCtx = (
  extra: Partial<Extract<WhiteLabelLinkContext, { mode: 'embed' }>> = {},
): WhiteLabelLinkContext => ({
  mode: 'embed',
  spaceSlug: 'space-one',
  lang: 'en',
  ...extra,
});
const hostConfig = (tabs?: Tab[]): WhiteLabelConfig => ({
  clients: [],
  mainHosts: ['app.example'],
  hostClients: [
    {
      id: 'h1',
      ...(tabs ? { tabs } : {}),
      hosts: [{ host: HOST, spaceSlug: 'space-one' }],
    },
  ],
});

describe('compass: the key mapping (one source)', () => {
  it('the tab is the main-app URL segment, the screen is `context`', () => {
    expect(SPACE_CONTEXT_PATH_SEGMENT).toBe('compass');
    expect(tabOfScreen('context')).toBe(SPACE_CONTEXT_PATH_SEGMENT);
    expect(screenOfTab('compass')).toBe('context');
    expect(WL_TABS).toContain('compass');
    expect(WL_SECTIONS).toContain('compass');
    expect(WL_TABS as readonly string[]).not.toContain('context');
    expect(WL_SECTIONS as readonly string[]).not.toContain('context');
  });

  it('every other tab is its own screen key, both ways', () => {
    for (const tab of WL_TABS) {
      if (tab === 'compass') continue;
      expect(screenOfTab(tab), tab).toBe(tab);
      expect(SPACE_SCREEN_LAYOUT_KEYS as readonly string[]).toContain(tab);
    }
    for (const key of SPACE_SCREEN_LAYOUT_KEYS) {
      if (key === 'context') continue;
      expect(tabOfScreen(key), key).toBe(key);
    }
  });

  it('round trip: every tab maps to a screen key and back', () => {
    for (const tab of WL_TABS) {
      const screen = screenOfTab(tab);
      expect(SPACE_SCREEN_LAYOUT_KEYS as readonly string[]).toContain(screen);
      expect(tabOfScreen(screen)).toBe(tab);
    }
  });

  it('object keys are not screens', () => {
    expect(tabOfScreen('toString')).toBe('toString');
    expect(tabOfScreen('__proto__')).toBe('__proto__');
  });
});

describe('compass links', () => {
  it('the section stays on the host and in the frame, with its query', () => {
    for (const [href, expected] of [
      ['/en/dho/space-one/compass', '/en/compass'],
      [
        '/en/dho/space-one/compass?section=mission',
        '/en/compass?section=mission',
      ],
      ['/pt/compass', '/pt/compass'],
      ['/compass', '/en/compass'],
    ] as const) {
      expect(classifyLink(href, hostCtx(), here, locales), href).toEqual({
        kind: 'internal',
        href: expected,
      });
    }
    expect(
      classifyLink(
        '/en/dho/space-one/compass',
        embedCtx({ clientId: 'c1' }),
        app,
        locales,
      ),
    ).toEqual({
      kind: 'internal',
      href: '/embed/space-one/en/compass?client=c1',
    });
  });

  it('Submit for voting (`compass/create`) is a create flow: blocked by default', () => {
    for (const href of [
      '/en/dho/space-one/compass/create',
      '/en/dho/space-one/compass/create?sections=mission,vision',
      '/en/compass/create',
    ]) {
      expect(classifyLink(href, hostCtx(), here, locales), href).toEqual({
        kind: 'blocked',
      });
      // No create action serves it in PR 1, whatever the client enables.
      expect(
        classifyLink(
          href,
          hostCtx({ createActions: ['signal', 'agreement', 'contribution'] }),
          here,
          locales,
        ),
        href,
      ).toEqual({ kind: 'blocked' });
    }
    expect(
      classifyLink(
        '/embed/space-one/en/compass/create',
        embedCtx(),
        app,
        locales,
      ),
    ).toEqual({ kind: 'blocked' });
  });

  it('with `unsupportedActions: full-app` it opens the same page of the full app', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/compass/create?sections=mission',
        hostCtx({ unsupportedActions: 'full-app' }),
        here,
        locales,
      ),
    ).toEqual({
      kind: 'external',
      href: `${app}/en/dho/space-one/compass/create?sections=mission`,
    });
  });

  it('the retired shapes are not sections: they leave for the full app (which redirects)', () => {
    for (const segment of ['context', 'purpose', 'north-star']) {
      expect(
        classifyLink(`/en/dho/space-one/${segment}`, hostCtx(), here, locales),
      ).toEqual({
        kind: 'external',
        href: `${app}/en/dho/space-one/${segment}`,
      });
    }
  });
});

describe('a client that does not show compass', () => {
  const tabs: Tab[] = ['overview', 'members'];

  it('compass links are inert', () => {
    for (const href of [
      '/en/dho/space-one/compass',
      '/en/compass',
      '/en/dho/space-one/compass/create',
    ]) {
      expect(
        classifyLink(href, hostCtx({ tabs }), here, locales),
        href,
      ).toEqual({ kind: 'blocked' });
    }
  });

  it('the resolver answers the 404 for compass paths', () => {
    for (const path of ['/en/compass', '/compass', '/en/compass/create']) {
      expect(
        resolve(HOST, path, hostConfig(tabs), OPTIONS),
        path,
      ).toMatchObject({ kind: 'not-found', reason: 'tab-hidden' });
    }
  });

  it('a client that lists compass reaches the section', () => {
    expect(
      resolve(
        HOST,
        '/en/compass',
        hostConfig(['compass', 'overview']),
        OPTIONS,
      ),
    ).toMatchObject({ kind: 'rewrite', pathname: '/wl/space-one/en/compass' });
  });

  it('a client with no tabs reaches it (the Space decides in the layout)', () => {
    expect(resolve(HOST, '/en/compass', hostConfig(), OPTIONS)).toMatchObject({
      kind: 'rewrite',
      pathname: '/wl/space-one/en/compass',
    });
  });
});

describe('compass reads on a mapped host (allowlist)', () => {
  const seg = (path: string) => path.split('/').filter(Boolean);
  const allowed = (path: string, method = 'GET', login = false) =>
    isApiReadAllowed(method, seg(path), 'space-one', apiAllowlistFor(login));

  it('the list and every section key, read-only and with login', () => {
    for (const login of [false, true]) {
      expect(allowed('/api/v1/spaces/space-one/context', 'GET', login)).toBe(
        true,
      );
      expect(allowed('/api/v1/spaces/space-one/context', 'HEAD', login)).toBe(
        true,
      );
      for (const key of [...SPACE_CONTEXT_SECTION_KEYS, 'custom-abc123']) {
        expect(
          allowed(`/api/v1/spaces/space-one/context/${key}`, 'GET', login),
          key,
        ).toBe(true);
      }
    }
  });

  it('another Space is refused', () => {
    expect(allowed('/api/v1/spaces/other/context')).toBe(false);
    expect(allowed('/api/v1/spaces/other/context/mission')).toBe(false);
  });

  it('the write-only routes beside a section are refused, as is any non-key', () => {
    for (const login of [false, true]) {
      for (const path of [
        '/api/v1/spaces/space-one/context/sections',
        '/api/v1/spaces/space-one/context/propose',
        '/api/v1/spaces/space-one/context/compass',
        '/api/v1/spaces/space-one/context/custom-x',
        '/api/v1/spaces/space-one/context/Mission',
        '/api/v1/spaces/space-one/context/mission/memory',
      ]) {
        expect(allowed(path, 'GET', login), path).toBe(false);
      }
    }
  });

  it('the param follows the core rule for section keys', () => {
    for (const key of [
      'mission',
      'how_we_decide',
      'custom-abc123',
      'custom-ab',
      'sections',
      'propose',
      'constructor',
    ]) {
      expect(allowed(`/api/v1/spaces/space-one/context/${key}`), key).toBe(
        isSpaceContextSectionKey(key),
      );
    }
  });

  it('writes are refused, with login too', () => {
    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) {
      expect(allowed('/api/v1/spaces/space-one/context', method, true)).toBe(
        false,
      );
      expect(
        allowed('/api/v1/spaces/space-one/context/mission', method, true),
      ).toBe(false);
      expect(
        allowed('/api/v1/spaces/space-one/context/sections', method, true),
      ).toBe(false);
      expect(
        allowed('/api/v1/spaces/space-one/context/propose', method, true),
      ).toBe(false);
    }
  });

  it('the same through the resolver of a read-only host', () => {
    const run = (path: string, method = 'GET') =>
      resolve(HOST, path, hostConfig(), { ...OPTIONS, method }).kind;
    expect(run('/api/v1/spaces/space-one/context')).toBe('api-allow');
    expect(run('/api/v1/spaces/space-one/context/vision')).toBe('api-allow');
    expect(run('/api/v1/spaces/space-one/context/sections')).toBe('not-found');
    expect(run('/api/v1/spaces/space-one/context/propose', 'POST')).toBe(
      'not-found',
    );
    expect(run('/api/v1/spaces/space-one/context/vision', 'PATCH')).toBe(
      'not-found',
    );
  });
});
