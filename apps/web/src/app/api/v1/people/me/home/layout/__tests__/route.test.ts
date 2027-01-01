import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { HOME_WIDGET_KEYS } from '@hypha-platform/core/home-layout';

const mocks = vi.hoisted(() => ({
  resolveMemberCaller: vi.fn(),
  savePersonHomeLayout: vi.fn(),
}));

// The route's two server calls, without the whole server barrel. The layout
// schema (`@hypha-platform/core/home-layout`) is the real one.
vi.mock('@hypha-platform/core/server', () => mocks);

import { PATCH } from '../route';

/** Stands for the caller's own database handle; nothing else can equal it. */
const DB = { sentinel: 'caller-db' };
const CALLER_ID = 7;
const OTHER_ID = 4242;

const LAYOUT = {
  order: [
    'calls',
    'waiting-on-you',
    'my-adventures',
    'relevant-signals',
    'across-the-platform',
  ],
  hidden: ['relevant-signals'],
  rail: ['calls'],
  hiddenMobile: ['across-the-platform'],
};
/** What the save answers: told apart from the request by its own values. */
const SAVED = {
  order: [
    'waiting-on-you',
    'my-adventures',
    'relevant-signals',
    'calls',
    'across-the-platform',
  ],
  hidden: [],
  rail: ['across-the-platform'],
  hiddenMobile: [],
};

const patch = (body: unknown, token: string | null = 'token-a') =>
  PATCH(
    new NextRequest('http://localhost/api/v1/people/me/home/layout', {
      method: 'PATCH',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveMemberCaller.mockResolvedValue({
    person: { id: CALLER_ID, slug: 'ada' },
    db: DB,
  });
  mocks.savePersonHomeLayout.mockResolvedValue(SAVED);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PATCH /api/v1/people/me/home/layout', () => {
  it('answers 401 without a Bearer token and looks nobody up', async () => {
    const res = await patch({ layout: LAYOUT }, null);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
    expect(mocks.savePersonHomeLayout).not.toHaveBeenCalled();
  });

  it('answers 401 for an Authorization header that carries no token', async () => {
    const res = await PATCH(
      new NextRequest('http://localhost/api/v1/people/me/home/layout', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer' },
        body: JSON.stringify({ layout: LAYOUT }),
      }),
    );
    expect(res.status).toBe(401);
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
  });

  it('answers 400 for a body that is not JSON', async () => {
    const res = await patch('{nope');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
    expect(mocks.savePersonHomeLayout).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown widget key', { layout: { order: ['calls', 'weather'] } }],
    ['an unknown key in rail', { layout: { rail: ['weather'] } }],
    ['an unknown key in hidden', { layout: { hidden: ['weather'] } }],
    ['an unknown key in hiddenMobile', { layout: { hiddenMobile: ['x'] } }],
    ['a list that is not a list', { layout: { order: 'calls' } }],
    ['a key that is not a string', { layout: { order: [1] } }],
    [
      'a list longer than the widget catalog',
      {
        layout: {
          order: Array.from(
            { length: HOME_WIDGET_KEYS.length + 1 },
            () => 'calls',
          ),
        },
      },
    ],
    ['a layout that is a list', { layout: ['calls'] }],
    ['a layout that is a string', { layout: 'default' }],
    ['a body without layout', {}],
    ['a body with the lists at the top', LAYOUT],
    ['a body that is null', null],
    ['a body that is a list', [{ layout: LAYOUT }]],
  ])('answers 400 for %s', async (_case, body) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid layout' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
    expect(mocks.savePersonHomeLayout).not.toHaveBeenCalled();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a caller whose person has no id', { person: {}, db: DB }],
  ])(
    'answers 404 when the token resolves to %s, and saves nothing',
    async (_case, caller) => {
      mocks.resolveMemberCaller.mockResolvedValue(caller);
      const res = await patch({ layout: LAYOUT });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'User not found' });
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(mocks.savePersonHomeLayout).not.toHaveBeenCalled();
    },
  );

  it('answers 404 when the save finds no row for the person', async () => {
    mocks.savePersonHomeLayout.mockResolvedValue(null);
    const res = await patch({ layout: LAYOUT });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'User not found' });
  });

  it("saves the layout on the caller's own row and answers what was saved", async () => {
    const res = await patch({ layout: LAYOUT }, 'token-ada');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ layout: SAVED, saved: true });

    expect(mocks.resolveMemberCaller).toHaveBeenCalledTimes(1);
    expect(mocks.resolveMemberCaller).toHaveBeenCalledWith('token-ada');
    expect(mocks.savePersonHomeLayout).toHaveBeenCalledTimes(1);
    expect(mocks.savePersonHomeLayout).toHaveBeenCalledWith(
      { personId: CALLER_ID, layout: LAYOUT },
      { db: DB },
    );
    // The caller's own handle, not a copy and not another connection.
    expect(mocks.savePersonHomeLayout.mock.calls[0]?.[1].db).toBe(DB);
  });

  it('takes the person from the token, never from the body', async () => {
    const res = await patch({
      layout: { ...LAYOUT, personId: OTHER_ID, id: OTHER_ID },
      personId: OTHER_ID,
      id: OTHER_ID,
      person: { id: OTHER_ID },
      slug: 'someone-else',
    });
    expect(res.status).toBe(200);
    expect(mocks.savePersonHomeLayout).toHaveBeenCalledTimes(1);
    // Exactly the caller's id and the four lists: nothing else got through.
    expect(mocks.savePersonHomeLayout.mock.calls[0]).toEqual([
      { personId: CALLER_ID, layout: LAYOUT },
      { db: DB },
    ]);
  });

  it('accepts a partial layout and passes on only what was sent', async () => {
    const res = await patch({ layout: { hidden: ['calls'], rail: null } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ layout: SAVED, saved: true });
    expect(mocks.savePersonHomeLayout.mock.calls[0]?.[0]).toEqual({
      personId: CALLER_ID,
      layout: { hidden: ['calls'], rail: null },
    });
  });

  it('accepts layout null as a reset and passes it on as null', async () => {
    const res = await patch({ layout: null });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ layout: SAVED, saved: false });
    expect(mocks.savePersonHomeLayout).toHaveBeenCalledWith(
      { personId: CALLER_ID, layout: null },
      { db: DB },
    );
  });

  it('answers 500 when the save throws, without the cause in the answer', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.savePersonHomeLayout.mockRejectedValue(
      new Error('save-failure-sentinel'),
    );
    const res = await patch({ layout: LAYOUT });
    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await res.json();
    expect(body).toEqual({ error: 'Failed to save layout' });
    expect(JSON.stringify(body)).not.toContain('save-failure-sentinel');
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('answers 500 when the caller lookup throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.resolveMemberCaller.mockRejectedValue(new Error('lookup failed'));
    const res = await patch({ layout: LAYOUT });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to save layout' });
    expect(mocks.savePersonHomeLayout).not.toHaveBeenCalled();
  });
});
