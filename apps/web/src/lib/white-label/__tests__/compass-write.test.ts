import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

import {
  WL_API_WRITE_ALLOWLIST,
  WL_AUTH_HEADER,
  WL_CREATE_ACTIONS_HEADER,
  WL_MODE_HEADER,
  classifyLink,
  isApiWriteAllowed,
  parseCreateActions,
  parseWhiteLabelHostConfig,
  resolve,
  type CreateAction,
  type ResolveOptions,
  type WhiteLabelConfig,
  type WhiteLabelLinkContext,
} from '..';
import { compassProposeHref, compassRatifyHrefs } from '../compass';
import { sectionHref } from '../link';
import { requireCreateAction } from '../require-create-action';

const AUTH = { privyClientId: 'client-1', cookieDomain: 'login.example' };

describe('`compass` in createActions', () => {
  it('parses; unknown values (the screen key too) are dropped as before', () => {
    expect(
      parseCreateActions(['compass', 'Compass', 'context', 'compass/create']),
    ).toEqual({ createActions: ['compass'] });
    const hosts = parseWhiteLabelHostConfig(
      '[{"id":"c1","createActions":["compass","quest"],"hosts":[{"host":"a.example","space":"s1"}]}]',
    );
    expect(hosts[0]?.createActions).toEqual(['compass', 'quest']);
  });

  it('is off by default', () => {
    expect(parseCreateActions(undefined)).toEqual({});
    expect(parseCreateActions([])).toEqual({ createActions: [] });
  });
});

describe('the compass/create page gate', () => {
  const set = (entries: Record<string, string>) => {
    state.headers = new Headers(entries);
  };
  const auth = JSON.stringify(AUTH);
  beforeEach(() => set({}));

  it('serves a login host whose client lists `compass`', async () => {
    set({
      [WL_MODE_HEADER]: 'host',
      [WL_AUTH_HEADER]: auth,
      [WL_CREATE_ACTIONS_HEADER]: 'compass',
    });
    await expect(requireCreateAction('compass')).resolves.toBeUndefined();
  });

  it('404s on a login host without `compass` (other values do not serve it)', async () => {
    set({
      [WL_MODE_HEADER]: 'host',
      [WL_AUTH_HEADER]: auth,
      [WL_CREATE_ACTIONS_HEADER]: 'signal,agreement,contribution,quest',
    });
    await expect(requireCreateAction('compass')).rejects.toThrow('NOT_FOUND');
  });

  it('404s without login and in the frame, even with `compass`', async () => {
    set({ [WL_MODE_HEADER]: 'host', [WL_CREATE_ACTIONS_HEADER]: 'compass' });
    await expect(requireCreateAction('compass')).rejects.toThrow('NOT_FOUND');
    set({
      [WL_MODE_HEADER]: 'embed',
      [WL_AUTH_HEADER]: auth,
      [WL_CREATE_ACTIONS_HEADER]: 'compass',
    });
    await expect(requireCreateAction('compass')).rejects.toThrow('NOT_FOUND');
  });
});

const base: ResolveOptions = { locales: ['en'], defaultLocale: 'en' };

const config: WhiteLabelConfig = {
  clients: [
    {
      id: 'frame',
      createActions: ['compass'],
      spaces: [{ slug: 's1', framingOrigins: ['https://partner.example'] }],
    },
  ],
  hostClients: [
    { id: 'ro', hosts: [{ host: 'ro.example', spaceSlug: 's1' }] },
    {
      // A read-only host whose client lists `compass`: no login, so no writes.
      id: 'ro-compass',
      createActions: ['compass'],
      hosts: [{ host: 'roc.example', spaceSlug: 's1' }],
    },
    {
      id: 'login-compass',
      createActions: ['compass'],
      hosts: [{ host: 'compass.example', spaceSlug: 's1', authConfig: AUTH }],
    },
    {
      // Every other value, `quest` included: none reaches the Compass writes.
      id: 'login-nocompass',
      createActions: ['signal', 'agreement', 'contribution', 'quest'],
      hosts: [{ host: 'nc.example', spaceSlug: 's1', authConfig: AUTH }],
    },
  ],
  mainHosts: ['app.example'],
};

const call = (host: string, path: string, method: string) =>
  resolve(host, path, config, { ...base, method });
const allowed = { kind: 'api-allow', spaceSlug: 's1' };
const refused = { kind: 'not-found', reason: 'api-not-allowed' };

const C = '/api/v1/spaces/s1/context';
const WRITES: [string, string][] = [
  ['PATCH', `${C}/vision`],
  ['DELETE', `${C}/vision`],
  ['PATCH', `${C}/custom-abc123`],
  ['DELETE', `${C}/custom-abc123`],
  ['POST', `${C}/sections`],
  ['POST', `${C}/propose`],
];

describe('compass write list: a login host whose client lists `compass`', () => {
  it('allows exactly the listed methods and paths', () => {
    for (const [method, path] of WRITES) {
      expect(
        call('compass.example', path, method),
        `${method} ${path}`,
      ).toEqual(allowed);
    }
  });

  it('refuses every other method on those paths', () => {
    const refusedPairs: [string, string][] = [
      ['POST', `${C}/vision`],
      ['PUT', `${C}/vision`],
      ['GET', `${C}/sections`],
      ['PATCH', `${C}/sections`],
      ['DELETE', `${C}/sections`],
      ['PUT', `${C}/sections`],
      ['GET', `${C}/propose`],
      ['PATCH', `${C}/propose`],
      ['DELETE', `${C}/propose`],
      ['POST', C],
      ['PATCH', C],
      ['DELETE', C],
      // The section agent's memory is not part of this list.
      ['PUT', `${C}/vision/memory`],
      ['GET', `${C}/vision/memory`],
      ['POST', `${C}/vision/memory`],
    ];
    for (const [method, path] of refusedPairs) {
      expect(
        call('compass.example', path, method),
        `${method} ${path}`,
      ).toEqual(refused);
    }
  });

  it('keeps the static routes out of the :contextSectionKey write', () => {
    for (const name of ['sections', 'propose', 'memory', 'create']) {
      expect(call('compass.example', `${C}/${name}`, 'PATCH'), name).toEqual(
        refused,
      );
      expect(call('compass.example', `${C}/${name}`, 'DELETE'), name).toEqual(
        refused,
      );
    }
  });

  it('a section key must be a real one', () => {
    for (const key of [
      'not-a-section',
      'custom-',
      'custom-abc',
      'custom-ABCDEF',
      'Vision',
      'custom-abc_123',
    ]) {
      expect(call('compass.example', `${C}/${key}`, 'PATCH'), key).toEqual(
        refused,
      );
    }
  });

  it('pins the Space: another Space, and its lookalikes, are refused', () => {
    for (const [method, path] of WRITES) {
      const other = path.replace('/spaces/s1/', '/spaces/s2/');
      expect(
        call('compass.example', other, method),
        `${method} ${other}`,
      ).toEqual(refused);
    }
    expect(
      call('compass.example', '/api/v1/spaces/S1/context/propose', 'POST'),
    ).toEqual(refused);
    expect(
      call('compass.example', '/api/v1/spaces/s1%2Fx/context/propose', 'POST')
        .kind,
    ).toBe('not-found');
  });

  it('refuses malformed and dot paths', () => {
    for (const path of [
      `${C}/../context/propose`,
      '/api/v1/spaces/s1//context/propose',
      `${C}/%2e%2e/propose`,
    ]) {
      expect(call('compass.example', path, 'POST').kind, path).toBe(
        'not-found',
      );
    }
  });

  it('does not open the quest writes', () => {
    expect(call('compass.example', '/api/v1/spaces/s1/quests', 'POST')).toEqual(
      refused,
    );
    expect(
      call('compass.example', '/api/v1/spaces/s1/quests/drafts', 'POST'),
    ).toEqual(refused);
  });
});

describe('compass write list: who cannot write', () => {
  it('a read-only host refuses every write, even if its client lists `compass`', () => {
    for (const host of ['ro.example', 'roc.example']) {
      for (const [method, path] of WRITES) {
        expect(call(host, path, method), `${host} ${method} ${path}`).toEqual(
          refused,
        );
      }
    }
  });

  it('a login host without `compass` refuses every write', () => {
    for (const [method, path] of WRITES) {
      expect(call('nc.example', path, method), `${method} ${path}`).toEqual(
        refused,
      );
    }
  });

  it('the frame refuses page POSTs and gets no create actions from a host rule', () => {
    expect(call('app.example', '/embed/s1/en/compass/create', 'POST')).toEqual({
      kind: 'not-found',
      reason: 'method-not-allowed',
    });
    // The frame's resolver result carries the client's list; the white-label
    // layout empties it without login, and `requireCreateAction` 404s embed
    // (tested above): the frame never serves the ratify page.
  });

  it('a host without login gets no create actions on the page', () => {
    const d = call('roc.example', '/compass/create', 'GET');
    expect(d.kind).toBe('rewrite');
    expect(d.kind === 'rewrite' ? d.createActions : null).toEqual([]);
    const login = call('compass.example', '/compass/create', 'GET');
    expect(login.kind === 'rewrite' ? login.createActions : null).toEqual([
      'compass',
    ]);
  });

  it('reads on Compass still follow the read lists, with or without `compass`', () => {
    for (const host of ['compass.example', 'nc.example', 'ro.example']) {
      expect(call(host, C, 'GET'), host).toEqual(allowed);
      expect(call(host, `${C}/vision`, 'GET'), host).toEqual(allowed);
    }
  });
});

describe('isApiWriteAllowed for Compass: fails closed', () => {
  const seg = ['api', 'v1', 'spaces', 's1', 'context', 'propose'];
  it('needs login, an own Space and the value', () => {
    expect(isApiWriteAllowed('POST', seg, 's1', true, ['compass'])).toBe(true);
    expect(isApiWriteAllowed('POST', seg, 's1', false, ['compass'])).toBe(
      false,
    );
    expect(isApiWriteAllowed('POST', seg, undefined, true, ['compass'])).toBe(
      false,
    );
    expect(isApiWriteAllowed('POST', seg, 's1', true, [])).toBe(false);
    expect(isApiWriteAllowed('POST', seg, 's1', true, undefined)).toBe(false);
    expect(isApiWriteAllowed('POST', seg, 's1', true, ['quest'])).toBe(false);
  });

  it('every Compass rule is compass-scoped and under the own Space context', () => {
    const compassRules = WL_API_WRITE_ALLOWLIST.filter(
      (rule) => rule.needs === 'compass',
    );
    expect(compassRules.length).toBe(3);
    for (const rule of WL_API_WRITE_ALLOWLIST) {
      // Item discussions (no value) apply to every host with login.
      if (rule.needs === undefined) continue;
      expect(rule.needs === 'compass').toBe(
        rule.pattern.startsWith('/api/v1/spaces/:slug/context'),
      );
    }
  });
});

describe('link guard for compass/create', () => {
  const locales = ['en', 'pt'];
  const host = (createActions?: CreateAction[]): WhiteLabelLinkContext => ({
    mode: 'host',
    spaceSlug: 's1',
    lang: 'en',
    fullAppOrigin: 'https://app.example',
    ...(createActions ? { createActions } : {}),
  });
  const link = (href: string, ctx: WhiteLabelLinkContext) =>
    classifyLink(href, ctx, 'https://space.partner.example', locales);

  it('is served with `compass`, in both URL shapes, with its query', () => {
    expect(
      link('/pt/dho/s1/compass/create?sections=vision', host(['compass'])),
    ).toEqual({
      kind: 'internal',
      href: '/pt/compass/create?sections=vision',
    });
    expect(link('/en/compass/create', host(['compass']))).toEqual({
      kind: 'internal',
      href: '/en/compass/create',
    });
  });

  it('the encoded form is served with `compass` too', () => {
    expect(link('/en/compass/%63reate', host(['compass']))?.kind).toBe(
      'internal',
    );
  });

  it('stays blocked without `compass`, also for the encoded form', () => {
    for (const without of [
      undefined,
      [],
      ['signal', 'agreement', 'contribution', 'quest'] as CreateAction[],
    ]) {
      expect(link('/pt/dho/s1/compass/create', host(without))).toEqual({
        kind: 'blocked',
      });
      expect(link('/en/compass/create', host(without))).toEqual({
        kind: 'blocked',
      });
      expect(link('/en/compass/%63reate', host(without))).toEqual({
        kind: 'blocked',
      });
    }
  });

  it('full-app without `compass`: the main app ratify page in a new tab', () => {
    expect(
      link('/en/compass/%63reate', {
        ...host(),
        unsupportedActions: 'full-app',
      }),
    ).toEqual({
      kind: 'external',
      href: 'https://app.example/en/dho/s1/compass/%63reate',
    });
  });
});

describe('Compass destinations in the tree', () => {
  const hostCtx: WhiteLabelLinkContext = {
    mode: 'host',
    spaceSlug: 's1',
    lang: 'en',
    fullAppOrigin: 'https://app.example',
    createActions: ['compass'],
  };
  const embedCtx: WhiteLabelLinkContext = {
    mode: 'embed',
    spaceSlug: 's1',
    lang: 'en',
    clientId: 'c1',
  };
  const hostHref = (section: string, search?: string) =>
    sectionHref(hostCtx, section, search);

  it('Submit for voting goes to the overlay of this tree, never the main-app shape', () => {
    expect(compassProposeHref(hostHref)).toBe('/en/compass/create');
    expect(compassProposeHref(hostHref, ['vision', 'custom-abc123'])).toBe(
      '/en/compass/create?sections=vision%2Ccustom-abc123',
    );
    expect(compassProposeHref(hostHref, ['vision'])).not.toContain('/dho/');
  });

  it('the ratify form returns to Compass for success, back and close', () => {
    expect(compassRatifyHrefs(hostHref)).toEqual({
      successfulUrl: '/en/compass',
      backUrl: '/en/compass',
      closeUrl: '/en/compass',
    });
  });

  it('every destination is a served page there (the link guard keeps it in the tree)', () => {
    const hrefs = [
      compassProposeHref(hostHref),
      compassProposeHref(hostHref, ['vision']),
      ...Object.values(compassRatifyHrefs(hostHref)),
    ];
    for (const href of hrefs) {
      expect(
        classifyLink(href, hostCtx, 'https://space.partner.example', ['en'])
          ?.kind,
        href,
      ).toBe('internal');
    }
  });

  it('frame: the same pages under the embed prefix, with the client', () => {
    const embedHref = (section: string, search?: string) =>
      sectionHref(embedCtx, section, search);
    expect(compassRatifyHrefs(embedHref).successfulUrl).toBe(
      '/embed/s1/en/compass?client=c1',
    );
    expect(compassProposeHref(embedHref, ['vision'])).toBe(
      '/embed/s1/en/compass/create?sections=vision&client=c1',
    );
  });
});
