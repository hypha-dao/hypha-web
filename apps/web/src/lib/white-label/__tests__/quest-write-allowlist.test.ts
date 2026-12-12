import { describe, expect, it } from 'vitest';

import {
  WL_API_WRITE_ALLOWLIST,
  isApiWriteAllowed,
  resolve,
  type ResolveOptions,
  type WhiteLabelConfig,
} from '..';

const base: ResolveOptions = { locales: ['en'], defaultLocale: 'en' };
const AUTH = { privyClientId: 'client-1', cookieDomain: 'login.example' };

const config: WhiteLabelConfig = {
  clients: [
    {
      id: 'frame',
      createActions: ['quest'],
      spaces: [{ slug: 's1', framingOrigins: ['https://partner.example'] }],
    },
  ],
  hostClients: [
    { id: 'ro', hosts: [{ host: 'ro.example', spaceSlug: 's1' }] },
    {
      // A read-only host whose client lists `quest`: no login, so no writes.
      id: 'ro-quest',
      createActions: ['quest'],
      hosts: [{ host: 'roq.example', spaceSlug: 's1' }],
    },
    {
      id: 'login-quest',
      createActions: ['quest'],
      hosts: [{ host: 'quest.example', spaceSlug: 's1', authConfig: AUTH }],
    },
    {
      id: 'login-noquest',
      createActions: ['signal', 'agreement', 'contribution'],
      hosts: [{ host: 'nq.example', spaceSlug: 's1', authConfig: AUTH }],
    },
  ],
  mainHosts: ['app.example'],
};

const call = (host: string, path: string, method: string) =>
  resolve(host, path, config, { ...base, method });
const allowed = { kind: 'api-allow', spaceSlug: 's1' };
const refused = { kind: 'not-found', reason: 'api-not-allowed' };

const Q = '/api/v1/spaces/s1/quests';
const WRITES: [string, string][] = [
  ['GET', `${Q}/drafts`],
  ['POST', `${Q}/drafts`],
  ['GET', `${Q}/drafts/12`],
  ['DELETE', `${Q}/drafts/12`],
  ['POST', `${Q}/drafts/12/room`],
  ['POST', `${Q}/draft-assist`],
  ['POST', Q],
  ['PATCH', `${Q}/my-quest`],
  ['DELETE', `${Q}/my-quest`],
  ['POST', `${Q}/my-quest/updates`],
  ['POST', `${Q}/my-quest/room`],
  ['POST', `${Q}/my-quest/tasks`],
  ['PATCH', `${Q}/my-quest/tasks/write-brief`],
];

describe('quest write list: a login host whose client lists `quest`', () => {
  it('allows exactly the listed methods and paths', () => {
    for (const [method, path] of WRITES) {
      expect(call('quest.example', path, method), `${method} ${path}`).toEqual(
        allowed,
      );
    }
  });

  it('refuses every other method on those paths', () => {
    const refusedPairs: [string, string][] = [
      ['PUT', `${Q}/drafts`],
      ['DELETE', `${Q}/drafts`],
      ['PATCH', `${Q}/drafts`],
      ['POST', `${Q}/drafts/12`],
      ['PATCH', `${Q}/drafts/12`],
      ['PUT', `${Q}/drafts/12`],
      ['GET', `${Q}/drafts/12/room`],
      ['DELETE', `${Q}/drafts/12/room`],
      ['GET', `${Q}/my-quest/room`],
      ['PATCH', `${Q}/my-quest/room`],
      ['GET', `${Q}/draft-assist`],
      ['PATCH', `${Q}/draft-assist`],
      ['PUT', Q],
      ['DELETE', Q],
      ['POST', `${Q}/my-quest`],
      ['PUT', `${Q}/my-quest`],
      // Quest updates: posting only (nothing reads or changes one here).
      ['GET', `${Q}/my-quest/updates`],
      ['PUT', `${Q}/my-quest/updates`],
      ['PATCH', `${Q}/my-quest/updates`],
      ['DELETE', `${Q}/my-quest/updates`],
      ['PATCH', `${Q}/my-quest/updates/3`],
      ['DELETE', `${Q}/my-quest/updates/3`],
      ['POST', `${Q}/my-quest/updates/3`],
      ['POST', `${Q}/my-quest/other`],
      ['GET', `${Q}/my-quest/tasks`],
      ['PUT', `${Q}/my-quest/tasks`],
      ['DELETE', `${Q}/my-quest/tasks`],
      ['POST', `${Q}/my-quest/tasks/write-brief`],
      ['DELETE', `${Q}/my-quest/tasks/write-brief`],
      ['GET', `${Q}/my-quest/tasks/write-brief`],
    ];
    for (const [method, path] of refusedPairs) {
      expect(call('quest.example', path, method), `${method} ${path}`).toEqual(
        refused,
      );
    }
  });

  it('keeps the reserved route names out of the :questSlug write', () => {
    for (const name of ['drafts', 'draft-assist', 'new']) {
      expect(call('quest.example', `${Q}/${name}`, 'PATCH')).toEqual(refused);
    }
    // `drafts` takes no DELETE (only a numbered draft does).
    expect(call('quest.example', `${Q}/draft-assist`, 'DELETE')).toEqual(
      refused,
    );
    expect(call('quest.example', `${Q}/new`, 'DELETE')).toEqual(refused);
    // The same for the updates route beside them.
    for (const name of ['drafts', 'draft-assist', 'new']) {
      expect(call('quest.example', `${Q}/${name}/updates`, 'POST')).toEqual(
        refused,
      );
    }
  });

  it('draft ids are safe integers only (up to 15 digits)', () => {
    expect(call('quest.example', `${Q}/drafts/123456789012345`, 'GET')).toEqual(
      allowed,
    );
  });

  it('draft ids are digits only', () => {
    for (const id of [
      '1234567890123456',
      'abc',
      '0',
      '01',
      '1.5',
      '-1',
      '1e3',
      '12345678901234567',
      '1234567890123456',
    ]) {
      expect(call('quest.example', `${Q}/drafts/${id}`, 'DELETE'), id).toEqual(
        refused,
      );
    }
  });

  it('pins the Space: another Space, and its lookalikes, are refused', () => {
    for (const [method, path] of WRITES) {
      const other = path.replace('/spaces/s1/', '/spaces/s2/');
      expect(
        call('quest.example', other, method),
        `${method} ${other}`,
      ).toEqual(refused);
    }
    expect(call('quest.example', '/api/v1/spaces/S1/quests', 'POST')).toEqual(
      refused,
    );
    expect(
      call('quest.example', '/api/v1/spaces/s1%2Fx/quests', 'POST').kind,
    ).toBe('not-found');
  });

  it('refuses malformed and dot paths', () => {
    for (const path of [
      '/api/v1/spaces/s1/quests/../quests',
      '/api/v1/spaces/s1//quests',
      '/api/v1/spaces/s1/quests/%2e%2e/drafts',
    ]) {
      expect(call('quest.example', path, 'POST').kind, path).toBe('not-found');
    }
  });
});

describe('quest write list: who cannot write', () => {
  it('a read-only host refuses every write, even if its client lists `quest`', () => {
    for (const host of ['ro.example', 'roq.example']) {
      for (const [method, path] of WRITES) {
        if (method === 'GET' && path === `${Q}/drafts`) continue;
        expect(call(host, path, method), `${host} ${method} ${path}`).toEqual(
          refused,
        );
      }
    }
  });

  it('a read-only host refuses the drafts reads too', () => {
    expect(call('ro.example', `${Q}/drafts`, 'GET')).toEqual(refused);
    expect(call('roq.example', `${Q}/drafts/12`, 'GET')).toEqual(refused);
  });

  it('a login host without `quest` refuses every write and the drafts reads', () => {
    for (const [method, path] of WRITES) {
      expect(call('nq.example', path, method), `${method} ${path}`).toEqual(
        refused,
      );
    }
  });

  it('the frame refuses every write (pages by method, API is the main app)', () => {
    // A page POST in the frame is refused whatever the client lists.
    expect(call('app.example', '/embed/s1/en/quests/new', 'POST')).toEqual({
      kind: 'not-found',
      reason: 'method-not-allowed',
    });
    // The frame never reaches the create page: `requireCreateAction` answers
    // the 404 for the embed mode (see require-create-action.test.ts), and the
    // frame has no host `/api` path at all.
  });

  it('reads on a login host with `quest` still follow the read lists', () => {
    expect(call('quest.example', Q, 'GET')).toEqual(allowed);
    expect(call('quest.example', `${Q}/my-quest`, 'GET')).toEqual(allowed);
    expect(call('nq.example', Q, 'GET')).toEqual(allowed);
  });
});

describe('isApiWriteAllowed: fails closed', () => {
  const seg = ['api', 'v1', 'spaces', 's1', 'quests'];
  it('needs login, an own Space and the value', () => {
    expect(isApiWriteAllowed('POST', seg, 's1', true, ['quest'])).toBe(true);
    expect(isApiWriteAllowed('POST', seg, 's1', false, ['quest'])).toBe(false);
    expect(isApiWriteAllowed('POST', seg, undefined, true, ['quest'])).toBe(
      false,
    );
    expect(isApiWriteAllowed('POST', seg, 's1', true, [])).toBe(false);
    expect(isApiWriteAllowed('POST', seg, 's1', true, undefined)).toBe(false);
    expect(isApiWriteAllowed('POST', seg, 's1', true, ['signal'])).toBe(false);
    expect(isApiWriteAllowed(undefined, seg, 's1', true, ['quest'])).toBe(
      false,
    );
  });

  it('every quest route is quest-scoped, and only quest routes are', () => {
    for (const rule of WL_API_WRITE_ALLOWLIST) {
      expect(rule.needs === 'quest').toBe(
        rule.pattern.startsWith('/api/v1/spaces/:slug/quests'),
      );
    }
  });
});
