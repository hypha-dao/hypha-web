import { describe, expect, it } from 'vitest';

import {
  apiAllowlistFor,
  classifyLink,
  isApiReadAllowed,
  resolve,
  type ResolveOptions,
  type Tab,
  type WhiteLabelConfig,
  type WhiteLabelLinkContext,
} from '..';
import { questDetailHrefs, servedQuestSlug, servedQuestTab } from '../quest';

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

describe('quest detail links', () => {
  it('stay on the host, in every shape (overview and updates)', () => {
    for (const [href, expected] of [
      ['/en/dho/space-one/quests', '/en/quests'],
      ['/en/dho/space-one/quests/quest/q1', '/en/quests/quest/q1'],
      [
        '/en/dho/space-one/quests/quest/q1/updates',
        '/en/quests/quest/q1/updates',
      ],
      ['/en/dho/space-one/quests/quest/q1/tasks', '/en/quests/quest/q1/tasks'],
      [
        '/en/dho/space-one/quests/quest/q1/tasks/write-brief',
        '/en/quests/quest/q1/tasks/write-brief',
      ],
      ['/pt/quests/quest/q1', '/pt/quests/quest/q1'],
      ['/en/quests/quest/q1/updates?a=1', '/en/quests/quest/q1/updates?a=1'],
    ] as const) {
      expect(classifyLink(href, hostCtx(), here, locales), href).toEqual({
        kind: 'internal',
        href: expected,
      });
    }
  });

  it('stay in the frame, carrying the selected client', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/quests/quest/q1',
        embedCtx({ clientId: 'c1' }),
        app,
        locales,
      ),
    ).toEqual({
      kind: 'internal',
      href: '/embed/space-one/en/quests/quest/q1?client=c1',
    });
    expect(
      classifyLink(
        '/embed/space-one/en/quests/quest/q1/updates',
        embedCtx(),
        app,
        locales,
      ),
    ).toEqual({
      kind: 'internal',
      href: '/embed/space-one/en/quests/quest/q1/updates',
    });
  });

  it('the drafts routes are not quest details: they open the full app', () => {
    for (const slug of ['drafts', 'draft-assist']) {
      expect(
        classifyLink(
          `/en/dho/space-one/quests/${slug}`,
          hostCtx(),
          here,
          locales,
        ),
      ).toEqual({
        kind: 'external',
        href: `${app}/en/dho/space-one/quests/${slug}`,
      });
    }
  });

  it('settings is served only when the client enabled `quest`', () => {
    const settings = '/en/dho/space-one/quests/quest/q1/settings';
    expect(
      classifyLink(
        settings,
        hostCtx({ createActions: ['quest'] }),
        here,
        locales,
      ),
    ).toEqual({ kind: 'internal', href: '/en/quests/quest/q1/settings' });
    // Encoded, as the page decodes it.
    expect(
      classifyLink(
        '/en/dho/space-one/quests/quest/q1/%73ettings',
        hostCtx({ createActions: ['quest'] }),
        here,
        locales,
      ),
    ).toEqual({ kind: 'internal', href: '/en/quests/quest/q1/%73ettings' });
    // Another create action is not enough; neither is `full-app` detail view.
    for (const ctx of [
      hostCtx({ createActions: ['signal', 'compass'] }),
      hostCtx({ createActions: [] }),
      hostCtx({ createActions: ['quest'], detailView: 'full-app' }),
    ]) {
      expect(classifyLink(settings, ctx, here, locales)).toEqual({
        kind: 'external',
        href: `${app}${settings}`,
      });
    }
    // The frame never serves it.
    expect(classifyLink(settings, embedCtx(), app, locales)?.kind).not.toBe(
      'internal',
    );
  });

  it('settings is not served without `quest`: it opens the full app', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/quests/quest/q1/settings',
        hostCtx(),
        here,
        locales,
      ),
    ).toEqual({
      kind: 'external',
      href: `${app}/en/dho/space-one/quests/quest/q1/settings`,
    });
  });

  it('detailView full-app: a quest leaves for the full app', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/quests/quest/q1',
        hostCtx({ detailView: 'full-app' }),
        here,
        locales,
      ),
    ).toEqual({
      kind: 'external',
      href: `${app}/en/dho/space-one/quests/quest/q1`,
    });
  });

  it('a quest whose slug looks like a create marker is still a detail', () => {
    for (const slug of ['create', 'new-signal', 'select-create-action']) {
      expect(
        classifyLink(
          `/en/dho/space-one/quests/quest/${slug}`,
          hostCtx(),
          here,
          locales,
        ),
      ).toEqual({ kind: 'internal', href: `/en/quests/quest/${slug}` });
      expect(
        classifyLink(
          `/en/dho/space-one/quests/quest/${slug}`,
          hostCtx({ detailView: 'full-app' }),
          here,
          locales,
        )?.kind,
      ).toBe('external');
    }
  });

  it('shared aside actions on /quests are not quest details', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/quests/select-settings-action',
        hostCtx(),
        here,
        locales,
      ),
    ).toEqual({
      kind: 'external',
      href: `${app}/en/dho/space-one/quests/select-settings-action`,
    });
    expect(
      classifyLink(
        '/en/dho/space-one/quests/select-create-action',
        hostCtx(),
        here,
        locales,
      )?.kind,
    ).toBe('blocked');
  });
});

describe('New quest is a create flow (not served in PR 1)', () => {
  const hrefs = [
    '/en/dho/space-one/quests/new?fresh=1',
    '/en/dho/space-one/quests/new?draft=3',
    '/en/quests/new',
  ];

  it('hide (default): the link does nothing, also with every create action on', () => {
    for (const href of hrefs) {
      expect(classifyLink(href, hostCtx(), here, locales), href).toEqual({
        kind: 'blocked',
      });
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
      classifyLink('/embed/space-one/en/quests/new', embedCtx(), app, locales),
    ).toEqual({ kind: 'blocked' });
  });

  it('full-app: the same page of the full app', () => {
    expect(
      classifyLink(
        '/en/dho/space-one/quests/new?fresh=1',
        hostCtx({ unsupportedActions: 'full-app' }),
        here,
        locales,
      ),
    ).toEqual({
      kind: 'external',
      href: `${app}/en/dho/space-one/quests/new?fresh=1`,
    });
  });
});

describe('quest links: encoded segments and odd sections', () => {
  it('an encoded new is the create flow, as the literal one', () => {
    for (const href of [
      '/en/dho/space-one/quests/%6Eew',
      '/en/quests/%6E%65%77',
    ]) {
      expect(classifyLink(href, hostCtx(), here, locales), href).toEqual({
        kind: 'blocked',
      });
    }
    expect(
      classifyLink(
        '/embed/space-one/en/quests/%6Eew',
        embedCtx(),
        app,
        locales,
      ),
    ).toEqual({ kind: 'blocked' });
  });

  it('a section named like an object key decides without throwing', () => {
    for (const href of [
      '/en/dho/space-one/constructor/item',
      '/en/__proto__/x',
      '/en/toString/x',
    ]) {
      expect(() => classifyLink(href, hostCtx(), here, locales)).not.toThrow();
      expect(classifyLink(href, hostCtx(), here, locales)?.kind, href).toBe(
        'external',
      );
    }
  });
});

describe('a client that does not show quests', () => {
  const tabs: Tab[] = ['overview', 'members'];

  it('quest links are inert, list and detail', () => {
    for (const href of [
      '/en/dho/space-one/quests',
      '/en/dho/space-one/quests/quest/q1',
      '/en/quests/quest/q1/updates',
    ]) {
      expect(
        classifyLink(href, hostCtx({ tabs }), here, locales),
        href,
      ).toEqual({ kind: 'blocked' });
    }
  });

  it('the resolver answers the 404 for quest paths', () => {
    const config: WhiteLabelConfig = {
      clients: [],
      mainHosts: ['app.example'],
      hostClients: [
        {
          id: 'h1',
          tabs,
          hosts: [{ host: HOST, spaceSlug: 'space-one' }],
        },
      ],
    };
    for (const path of [
      '/en/quests',
      '/quests/quest/q1',
      '/en/quests/quest/q1/updates',
    ]) {
      expect(resolve(HOST, path, config, OPTIONS), path).toMatchObject({
        kind: 'not-found',
        reason: 'tab-hidden',
      });
    }
  });

  it('a client that lists quests reaches the section', () => {
    const config: WhiteLabelConfig = {
      clients: [],
      mainHosts: ['app.example'],
      hostClients: [
        {
          id: 'h1',
          tabs: ['quests', 'overview'],
          hosts: [{ host: HOST, spaceSlug: 'space-one' }],
        },
      ],
    };
    expect(resolve(HOST, '/en/quests/quest/q1', config, OPTIONS)).toMatchObject(
      {
        kind: 'rewrite',
        pathname: '/wl/space-one/en/quests/quest/q1',
      },
    );
  });
});

describe('quest reads on a mapped host (allowlist)', () => {
  const seg = (path: string) => path.split('/').filter(Boolean);
  const allowed = (path: string, method = 'GET', login = false) =>
    isApiReadAllowed(method, seg(path), 'space-one', apiAllowlistFor(login));

  it('list and detail of the own Space, read-only and with login', () => {
    for (const login of [false, true]) {
      expect(allowed('/api/v1/spaces/space-one/quests', 'GET', login)).toBe(
        true,
      );
      expect(
        allowed('/api/v1/spaces/space-one/quests/q1-2', 'GET', login),
      ).toBe(true);
      expect(allowed('/api/v1/spaces/space-one/quests', 'HEAD', login)).toBe(
        true,
      );
    }
  });

  it('another Space is refused', () => {
    expect(allowed('/api/v1/spaces/other/quests')).toBe(false);
    expect(allowed('/api/v1/spaces/other/quests/q1')).toBe(false);
  });

  it('the draft routes are refused, though shaped like a quest slug', () => {
    for (const login of [false, true]) {
      for (const path of [
        '/api/v1/spaces/space-one/quests/drafts',
        '/api/v1/spaces/space-one/quests/draft-assist',
        '/api/v1/spaces/space-one/quests/drafts/3',
      ]) {
        expect(allowed(path, 'GET', login), path).toBe(false);
      }
    }
  });

  it('writes and the updates route are refused', () => {
    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) {
      expect(allowed('/api/v1/spaces/space-one/quests', method, true)).toBe(
        false,
      );
      expect(allowed('/api/v1/spaces/space-one/quests/q1', method, true)).toBe(
        false,
      );
    }
    expect(allowed('/api/v1/spaces/space-one/quests/q1/updates')).toBe(false);
  });

  it('the same through the resolver of a read-only host', () => {
    const config: WhiteLabelConfig = {
      clients: [],
      mainHosts: ['app.example'],
      hostClients: [
        { id: 'h1', hosts: [{ host: HOST, spaceSlug: 'space-one' }] },
      ],
    };
    const run = (path: string, method = 'GET') =>
      resolve(HOST, path, config, { ...OPTIONS, method }).kind;
    expect(run('/api/v1/spaces/space-one/quests')).toBe('api-allow');
    expect(run('/api/v1/spaces/space-one/quests/q1')).toBe('api-allow');
    expect(run('/api/v1/spaces/space-one/quests/drafts')).toBe('not-found');
    // Domain names and the Domain filter, signed out.
    expect(run('/api/v1/spaces/space-one/signal-workflow')).toBe('api-allow');
    expect(run('/api/v1/spaces/other/signal-workflow')).toBe('not-found');
    expect(run('/api/v1/spaces/space-one/signal-workflow', 'POST')).toBe(
      'not-found',
    );
    expect(run('/api/v1/spaces/space-one/quests/q1', 'PATCH')).toBe(
      'not-found',
    );
  });
});

describe('quest detail pages: what they serve', () => {
  it('a slug, decoded; new, empty and broken segments are the 404', () => {
    expect(servedQuestSlug('q1')).toBe('q1');
    expect(servedQuestSlug('q%2D1')).toBe('q-1');
    expect(servedQuestSlug('new')).toBeNull();
    expect(servedQuestSlug('drafts')).toBeNull();
    expect(servedQuestSlug('draft-assist')).toBeNull();
    expect(servedQuestSlug('drafts-2')).toBe('drafts-2');
    expect(servedQuestSlug('%20')).toBeNull();
    expect(servedQuestSlug('%E0%A4%A')).toBeNull();
  });

  it('Updates; Settings only when served; the retired tabs are the 404', () => {
    expect(servedQuestTab('updates')).toBe('updates');
    expect(servedQuestTab('tasks')).toBe('tasks');
    expect(servedQuestTab('settings')).toBeNull();
    expect(servedQuestTab('settings', false)).toBeNull();
    expect(servedQuestTab('settings', true)).toBe('settings');
    expect(servedQuestTab('%73ettings', true)).toBe('settings');
    expect(servedQuestTab('%E0%A4%A', true)).toBeNull();
    expect(servedQuestTab('updates', true)).toBe('updates');
    for (const tab of ['overview', 'participants', 'members', 'Settings']) {
      expect(servedQuestTab(tab, true), tab).toBeNull();
    }
  });

  it('detail destinations in code are URLs of this tree', () => {
    const sectionHref = (section: string) => `/en/${section}`;
    expect(questDetailHrefs(sectionHref, 'q 1')).toEqual({
      list: '/en/quests',
      quest: '/en/quests/quest/q%201',
      tasks: '/en/quests/quest/q%201/tasks',
    });
    expect(
      questDetailHrefs(sectionHref, 'q1', { detailView: 'full-app' }),
    ).toEqual({
      list: '/en/quests',
      quest: '/en/quests',
      tasks: '/en/quests/quest/q1/tasks',
    });
  });
});
