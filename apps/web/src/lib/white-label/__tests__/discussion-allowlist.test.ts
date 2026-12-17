import { describe, expect, it } from 'vitest';

import {
  WL_API_WRITE_ALLOWLIST,
  resolve,
  type ResolveOptions,
  type WhiteLabelConfig,
} from '..';

/**
 * Item discussions (#2670): opening a quest room, reading a task (which opens
 * its room) and storing a Compass section's room. Every host with login gets
 * them, whatever its client lists; read-only hosts and the frame never do.
 */

const base: ResolveOptions = { locales: ['en'], defaultLocale: 'en' };
const AUTH = { privyClientId: 'client-1', cookieDomain: 'login.example' };

const config: WhiteLabelConfig = {
  clients: [
    {
      id: 'frame',
      createActions: ['quest', 'compass'],
      spaces: [{ slug: 's1', framingOrigins: ['https://partner.example'] }],
    },
  ],
  hostClients: [
    {
      id: 'ro',
      createActions: ['quest', 'compass'],
      hosts: [{ host: 'ro.example', spaceSlug: 's1' }],
    },
    {
      id: 'login-plain',
      hosts: [{ host: 'plain.example', spaceSlug: 's1', authConfig: AUTH }],
    },
    {
      id: 'login-quest',
      createActions: ['quest', 'compass'],
      hosts: [{ host: 'quest.example', spaceSlug: 's1', authConfig: AUTH }],
    },
  ],
  mainHosts: ['app.example'],
};

const call = (host: string, path: string, method: string) =>
  resolve(host, path, config, { ...base, method });
const allowed = { kind: 'api-allow', spaceSlug: 's1' };
const refused = { kind: 'not-found', reason: 'api-not-allowed' };

const S = '/api/v1/spaces/s1';
const DISCUSSION: [string, string][] = [
  ['POST', `${S}/quests/my-quest/room`],
  ['GET', `${S}/quests/my-quest/tasks/write-brief`],
  ['POST', `${S}/context/mission/room`],
];

describe('item discussions on a host with login', () => {
  it('are allowed whether or not the client lists `quest` or `compass`', () => {
    for (const host of ['plain.example', 'quest.example']) {
      for (const [method, path] of DISCUSSION) {
        expect(call(host, path, method), `${host} ${method} ${path}`).toEqual(
          allowed,
        );
      }
    }
  });

  it('take only their own method', () => {
    for (const [method, path] of [
      ['GET', `${S}/quests/my-quest/room`],
      ['PATCH', `${S}/quests/my-quest/room`],
      ['DELETE', `${S}/quests/my-quest/room`],
      ['POST', `${S}/quests/my-quest/tasks/write-brief`],
      ['DELETE', `${S}/quests/my-quest/tasks/write-brief`],
      ['GET', `${S}/context/mission/room`],
      ['PATCH', `${S}/context/mission/room`],
      ['DELETE', `${S}/context/mission/room`],
    ] as const) {
      expect(call('plain.example', path, method), `${method} ${path}`).toEqual(
        refused,
      );
    }
  });

  it('do not open the writes beside them without the client value', () => {
    for (const [method, path] of [
      ['PATCH', `${S}/quests/my-quest`],
      ['PATCH', `${S}/quests/my-quest/tasks/write-brief`],
      ['PATCH', `${S}/context/mission`],
      ['POST', `${S}/quests/drafts/12/room`],
    ] as const) {
      expect(call('plain.example', path, method), `${method} ${path}`).toEqual(
        refused,
      );
    }
  });

  it('pin the Space and the route names', () => {
    for (const [method, path] of DISCUSSION) {
      const other = path.replace('/spaces/s1/', '/spaces/s2/');
      expect(call('plain.example', other, method), other).toEqual(refused);
    }
    // Static names beside `quests/[questSlug]` and `context/[sectionKey]`.
    expect(call('plain.example', `${S}/quests/drafts/room`, 'POST')).toEqual(
      refused,
    );
    expect(
      call('plain.example', `${S}/quests/new/tasks/write-brief`, 'GET'),
    ).toEqual(refused);
    expect(call('plain.example', `${S}/context/sections/room`, 'POST')).toEqual(
      refused,
    );
    expect(
      call('plain.example', `${S}/context/not-a-key/room`, 'POST'),
    ).toEqual(refused);
  });
});

describe('item discussions where there is no login', () => {
  it('a read-only host refuses them, whatever its client lists', () => {
    for (const [method, path] of DISCUSSION) {
      expect(call('ro.example', path, method), `${method} ${path}`).toEqual(
        refused,
      );
    }
  });

  it('the frame has no host API path (pages take reads only)', () => {
    expect(
      call('app.example', '/embed/s1/en/quests/quest/my-quest', 'POST'),
    ).toEqual({ kind: 'not-found', reason: 'method-not-allowed' });
  });
});

describe('the discussion rules', () => {
  it('are the only write rules without a client value', () => {
    const open = WL_API_WRITE_ALLOWLIST.filter(
      (rule) => rule.needs === undefined,
    ).map((rule) => `${rule.methods.join(',')} ${rule.pattern}`);
    expect(open).toEqual([
      'POST /api/v1/spaces/:slug/quests/:questSlug/room',
      'POST /api/v1/spaces/:slug/context/:contextSectionKey/room',
    ]);
  });
});
