import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getPublicRsvpEvent: vi.fn(),
  getMyRsvp: vi.fn(),
  saveMyRsvp: vi.fn(),
  joinMyRsvpLive: vi.fn(),
  getRsvpCalendarFile: vi.fn(),
  getRsvpExport: vi.fn(),
  setMyRsvpEmail: vi.fn(),
  openRsvpEmailLink: vi.fn(),
  verifyPrivyAuthToken: vi.fn(),
}));
const { sendRsvpEmailLater, sendRsvpEmailLink } = vi.hoisted(() => ({
  sendRsvpEmailLater: vi.fn(),
  sendRsvpEmailLink: vi.fn(),
}));
vi.mock('@web/lib/rsvp-email', () => ({
  sendRsvpEmailLater,
  sendRsvpEmailLink,
}));

// The real limiter pieces, without the whole server barrel.
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import(
    '../../../../../../../../../packages/core/src/features/write-guards'
  )),
  ...mocks,
  connectionFor: () => 'db-sentinel',
}));
vi.mock('@web/lib/bank-customers/authenticate-bank-customer-request', () => ({
  extractBearerToken: (request: Request) =>
    request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? null,
}));

import { GET as getEvent } from '../route';
import { GET as getExport } from '../export/route';
import { GET as getCalendar } from '../calendar/[token]/route';
import {
  GET as getMine,
  PATCH as patchMine,
  PUT as putMine,
} from '../me/route';
import { POST as postEmail } from '../me/email/route';
import { POST as postConfirmation } from '../email-confirmation/route';

const context = { params: Promise.resolve({ eventSlug: 'episode' }) };
/** The token stands for the account, so each test can use an account of its own. */
const request = (account: string | null, body?: string) =>
  new NextRequest('http://localhost/api/v1/rsvp/episode/me', {
    method: body === undefined ? 'GET' : 'PUT',
    headers: account ? { Authorization: `Bearer ${account}` } : {},
    body,
  });

// The write limit counts by the clock.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verifyPrivyAuthToken.mockImplementation(async (token: string) =>
    token === 'expired'
      ? { ok: false, reason: 'expired' }
      : { ok: true, userId: `did:privy:${token}` },
  );
});

describe('GET /api/v1/rsvp/[eventSlug]', () => {
  it('needs no sign-in', async () => {
    mocks.getPublicRsvpEvent.mockResolvedValue({
      ok: true,
      value: { slug: 'episode' },
    });
    const res = await getEvent(request(null), context);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ slug: 'episode' });
    expect(mocks.verifyPrivyAuthToken).not.toHaveBeenCalled();
  });

  it('passes the wanted languages in order', async () => {
    mocks.getPublicRsvpEvent.mockResolvedValue({ ok: true, value: {} });
    await getEvent(
      new NextRequest('http://localhost/api/v1/rsvp/episode?lang=fr,pt'),
      context,
    );
    expect(mocks.getPublicRsvpEvent).toHaveBeenCalledWith(
      { eventSlug: 'episode', langs: ['fr', 'pt'] },
      { db: 'db-sentinel' },
    );
  });

  it('answers 404 for an event it does not find', async () => {
    mocks.getPublicRsvpEvent.mockResolvedValue({
      ok: false,
      error: 'event_not_found',
    });
    const res = await getEvent(request(null), context);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'event_not_found' });
  });
});

describe('GET /api/v1/rsvp/[eventSlug]/export', () => {
  const log = vi.spyOn(console, 'info');
  beforeEach(() => {
    log.mockImplementation(() => {});
  });
  afterAll(() => {
    log.mockRestore();
  });

  it('gives an organiser the file, and logs who took it but nothing in it', async () => {
    mocks.getRsvpExport.mockResolvedValue({
      ok: true,
      value: {
        csv: 'guest-sentinel',
        filename: 'rsvps-episode-2027-01-10.csv',
        personId: 9,
        rows: 2,
      },
    });
    const res = await getExport(request('organiser'), context);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('guest-sentinel');
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toBe(
      'attachment; filename="rsvps-episode-2027-01-10.csv"',
    );
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.getRsvpExport).toHaveBeenCalledWith(
      { eventSlug: 'episode', sub: 'did:privy:organiser' },
      { db: 'db-sentinel' },
    );
    expect(log.mock.calls).toEqual([
      ['[rsvp] export', { event: 'episode', personId: 9, rows: 2 }],
    ]);
  });

  it.each([null, 'expired'])('refuses a visitor (%s)', async (account) => {
    const res = await getExport(request(account), context);
    expect(res.status).toBe(401);
    expect(mocks.getRsvpExport).not.toHaveBeenCalled();
  });

  it.each([
    ['not_organiser', 403],
    ['event_not_found', 404],
  ])('answers %s with %i and nothing else', async (error, status) => {
    mocks.getRsvpExport.mockResolvedValue({ ok: false, error });
    const res = await getExport(request('guest'), context);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(log).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/rsvp/[eventSlug]/calendar/[token]', () => {
  const open = () =>
    getCalendar(new NextRequest('http://localhost/api/v1/rsvp/x/calendar/y'), {
      params: Promise.resolve({ eventSlug: 'episode', token: 'signed' }),
    });

  it('gives the file without a sign-in, and never to a shared cache', async () => {
    mocks.getRsvpCalendarFile.mockResolvedValue('BEGIN:VCALENDAR');
    const res = await open();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('BEGIN:VCALENDAR');
    expect(res.headers.get('Content-Type')).toBe(
      'text/calendar; charset=utf-8',
    );
    expect(res.headers.get('Content-Disposition')).toBe(
      'inline; filename="episode.ics"',
    );
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.getRsvpCalendarFile).toHaveBeenCalledWith(
      { eventSlug: 'episode', token: 'signed' },
      { db: 'db-sentinel' },
    );
    expect(mocks.verifyPrivyAuthToken).not.toHaveBeenCalled();
  });

  it('leads to the event page from a link that no longer works', async () => {
    mocks.getRsvpCalendarFile.mockResolvedValue(null);
    const res = await open();
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('http://localhost/events/episode');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('says nothing about an unexpected error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.getRsvpCalendarFile.mockRejectedValue(new Error('error-sentinel'));
    const res = await open();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    log.mockRestore();
  });
});

describe('/api/v1/rsvp/[eventSlug]/me', () => {
  it.each([null, 'expired'])('refuses the token %j', async (token) => {
    for (const res of [
      await getMine(request(token), context),
      await putMine(request(token, '{}'), context),
      await patchMine(request(token, '{}'), context),
    ]) {
      expect(res.status).toBe(401);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    }
    expect(mocks.getMyRsvp).not.toHaveBeenCalled();
    expect(mocks.saveMyRsvp).not.toHaveBeenCalled();
    expect(mocks.joinMyRsvpLive).not.toHaveBeenCalled();
  });

  it('joins live for the account of the token only', async () => {
    mocks.joinMyRsvpLive.mockResolvedValue({ ok: true, value: {} });
    const body = { attendance: 'both' };
    const res = await patchMine(request('p', JSON.stringify(body)), context);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.joinMyRsvpLive).toHaveBeenCalledWith(
      { eventSlug: 'episode', sub: 'did:privy:p', body },
      { db: 'db-sentinel' },
    );
    expect(mocks.saveMyRsvp).not.toHaveBeenCalled();
    mocks.joinMyRsvpLive.mockResolvedValue({
      ok: false,
      error: 'not_registered',
    });
    expect((await patchMine(request('p', '{}'), context)).status).toBe(404);
  });

  it('hands every saved RSVP to the emails, and nothing else', async () => {
    const guest = { eventSlug: 'episode', sub: 'did:privy:mail' };
    const saved = { ok: true, value: { registration: {} } };
    for (const [mock, call] of [
      [mocks.getMyRsvp, () => getMine(request('mail'), context)],
      [mocks.saveMyRsvp, () => putMine(request('mail', '{}'), context)],
      [mocks.joinMyRsvpLive, () => patchMine(request('mail', '{}'), context)],
    ] as const) {
      sendRsvpEmailLater.mockClear();
      mock.mockResolvedValue(saved);
      await call();
      expect(sendRsvpEmailLater).toHaveBeenCalledTimes(1);
      expect(sendRsvpEmailLater.mock.calls[0]![1]).toEqual(guest);

      sendRsvpEmailLater.mockClear();
      mock.mockResolvedValue({ ok: true, value: { registration: null } });
      await call();
      mock.mockResolvedValue({ ok: false, error: 'event_ended' });
      await call();
      expect(sendRsvpEmailLater).not.toHaveBeenCalled();
    }
  });

  it('counts both kinds of change in one limit', async () => {
    mocks.saveMyRsvp.mockResolvedValue({ ok: true, value: {} });
    for (let n = 0; n < 10; n += 1)
      await putMine(request('mixed', '{}'), context);
    expect((await patchMine(request('mixed', '{}'), context)).status).toBe(429);
    expect(mocks.joinMyRsvpLive).not.toHaveBeenCalled();
  });

  it('reads and saves for the account of the token only', async () => {
    mocks.getMyRsvp.mockResolvedValue({ ok: true, value: {} });
    mocks.saveMyRsvp.mockResolvedValue({ ok: true, value: {} });
    const read = await getMine(request('a'), context);
    const body = { sub: 'did:privy:other', attendance: 'live' };
    const saved = await putMine(request('a', JSON.stringify(body)), context);
    for (const res of [read, saved]) {
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    }
    expect(mocks.getMyRsvp).toHaveBeenCalledWith(
      { eventSlug: 'episode', sub: 'did:privy:a' },
      { db: 'db-sentinel' },
    );
    expect(mocks.saveMyRsvp).toHaveBeenCalledWith(
      { eventSlug: 'episode', sub: 'did:privy:a', body },
      { db: 'db-sentinel' },
    );
  });

  it('answers 409 for a closed event and 400 for a body that is not JSON', async () => {
    mocks.saveMyRsvp.mockResolvedValue({ ok: false, error: 'rsvp_closed' });
    expect((await putMine(request('b', '{}'), context)).status).toBe(409);
    expect((await putMine(request('b', 'nope'), context)).status).toBe(400);
  });

  it('limits the writes of one account, not of others or reads', async () => {
    mocks.saveMyRsvp.mockResolvedValue({ ok: true, value: {} });
    mocks.getMyRsvp.mockResolvedValue({ ok: true, value: {} });
    for (let n = 0; n < 10; n += 1) {
      expect((await putMine(request('loop', '{}'), context)).status).toBe(200);
    }
    const refused = await putMine(request('loop', '{}'), context);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(mocks.saveMyRsvp).toHaveBeenCalledTimes(10);
    expect((await putMine(request('calm', '{}'), context)).status).toBe(200);
    expect((await getMine(request('loop'), context)).status).toBe(200);
  });

  it('does not put the query parameters of a failure in the answer or the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.saveMyRsvp.mockRejectedValue(
      new Error('Failed query: params: personal-data-sentinel', {
        cause: new Error('connection lost'),
      }),
    );
    const res = await putMine(request('c', '{}'), context);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      'personal-data-sentinel',
    );
  });
});

describe('POST /api/v1/rsvp/[eventSlug]/me/email', () => {
  it('needs a sign-in', async () => {
    expect((await postEmail(request(null, '{}'), context)).status).toBe(401);
    expect(mocks.setMyRsvpEmail).not.toHaveBeenCalled();
  });

  it('acts for the account of the token, and sends the link itself', async () => {
    mocks.setMyRsvpEmail.mockResolvedValue({ ok: true, value: {} });
    const body = { email: 'other@example.test', sub: 'did:privy:x' };
    const res = await postEmail(
      request('choice', JSON.stringify(body)),
      context,
    );
    expect(res.status).toBe(200);
    const [guest, { send }] = mocks.setMyRsvpEmail.mock.calls[0]!;
    expect(guest).toEqual({
      eventSlug: 'episode',
      sub: 'did:privy:choice',
      body,
    });
    await send({ token: 't' });
    expect(sendRsvpEmailLink).toHaveBeenCalledWith('episode', { token: 't' });
  });

  it('gives one address three links an hour, whoever asks', async () => {
    mocks.setMyRsvpEmail.mockImplementation(async (_guest, { takeSlot }) =>
      (await takeSlot('rsvp.email:hash-a'))
        ? { ok: true, value: {} }
        : { ok: false, error: 'email_link_limit' },
    );
    const statuses = [];
    for (const account of ['l1', 'l2', 'l3', 'l4'])
      statuses.push((await postEmail(request(account, '{}'), context)).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('shares the write limit of the RSVP', async () => {
    mocks.saveMyRsvp.mockResolvedValue({ ok: true, value: {} });
    for (let n = 0; n < 10; n += 1)
      await putMine(request('shared', '{}'), context);
    expect((await postEmail(request('shared', '{}'), context)).status).toBe(
      429,
    );
    expect(mocks.setMyRsvpEmail).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/rsvp/[eventSlug]/email-confirmation', () => {
  const guest = { eventSlug: 'episode', sub: 'sub-sentinel' };
  const shown = {
    ok: true,
    title: 'Episode',
    email: 'other@example.test',
    contactConsent: false,
  };
  const press = (body: unknown) =>
    postConfirmation(request(null, JSON.stringify(body)));

  it('needs no sign-in, and sends the event email only once confirmed', async () => {
    mocks.openRsvpEmailLink.mockResolvedValue({
      ...shown,
      state: 'ready',
      guest,
    });
    const opened = await press({ token: 't', lang: 'pt' });
    expect(opened.status).toBe(200);
    expect(opened.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await opened.json()).toEqual({
      ...shown,
      state: 'ready',
      eventSlug: 'episode',
    });
    expect(mocks.openRsvpEmailLink).toHaveBeenLastCalledWith(
      { token: 't', lang: 'pt', confirm: false },
      { db: 'db-sentinel' },
    );
    expect(sendRsvpEmailLater).not.toHaveBeenCalled();

    mocks.openRsvpEmailLink.mockResolvedValue({
      ...shown,
      state: 'done',
      guest,
    });
    const confirmed = await press({ token: 't', confirm: true });
    expect(JSON.stringify(await confirmed.json())).not.toContain(
      'sub-sentinel',
    );
    expect(sendRsvpEmailLater.mock.calls[0]![1]).toEqual(guest);
  });

  it('says why a link does not work', async () => {
    mocks.openRsvpEmailLink.mockResolvedValue({ ok: false, reason: 'expired' });
    const res = await press({ token: 't', confirm: true });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'expired' });
    expect(sendRsvpEmailLater).not.toHaveBeenCalled();
  });

  it.each([null, {}, { token: 1 }, { token: 'x'.repeat(4001) }])(
    'refuses a body without a token (case %#)',
    async (body) => {
      expect((await press(body)).status).toBe(400);
      expect(mocks.openRsvpEmailLink).not.toHaveBeenCalled();
    },
  );
});
