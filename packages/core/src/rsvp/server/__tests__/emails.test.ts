import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  findRsvpEventBySlug: vi.fn(),
  findRsvpRegistration: vi.fn(),
  claimRsvpEmail: vi.fn(),
  releaseRsvpEmail: vi.fn(),
}));
vi.mock('../queries', () => mocks);
vi.mock('../mutations', () => mocks);
vi.mock('../../../common/server/privy-verified-email', () => ({}));

import { sendDueRsvpEmail } from '../emails';

/** Which email is due and what it carries. Two requests at once are in the database tests. */
const NOW = new Date('2026-01-10T12:00:00Z');
const JOIN_URL = 'https://meet.example.com/join-link-sentinel';
const event = {
  id: 7,
  slug: 'episode',
  title: 'internal-title-sentinel',
  form: {
    defaultLang: 'en',
    questions: [{ key: 'why', type: 'text', maxLength: 500 }],
    texts: {
      en: { title: 'Episode', questions: { why: { label: 'Why' } } },
      pt: { title: 'Episódio', questions: { why: { label: 'Porquê' } } },
    },
  },
  startsAt: new Date('2026-01-20T14:00:00Z'),
  endsAt: new Date('2026-01-20T15:15:00Z'),
  timeZone: 'Europe/Lisbon',
  joinUrl: JOIN_URL as string | null,
  status: 'open',
};
const row = (over: object = {}) => ({
  id: 'row-1',
  eventId: 7,
  email: 'guest@example.test' as string | null,
  emailSource: 'account',
  emailConfirmedAt: null,
  firstName: 'Ada',
  attendance: 'live',
  lang: 'pt',
  confirmationSentAt: null,
  joinLinkSentAt: null,
  ...over,
});
const confirmed = { confirmationSentAt: NOW };

const send = vi.fn();
const run = () =>
  sendDueRsvpEmail({ eventSlug: 'episode', sub: 'did:privy:guest' }, send, {
    db: {} as never,
  });
const sent = () => send.mock.calls[0]?.[0];

const log = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(log);
  vi.stubEnv('INTERNAL_JWT_SECRET', 'test-secret-at-least-32-bytes-long!!');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mocks.findRsvpEventBySlug.mockResolvedValue(event);
  mocks.findRsvpRegistration.mockResolvedValue(row());
  mocks.claimRsvpEmail.mockResolvedValue(true);
  send.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('sendDueRsvpEmail', () => {
  it('confirms to a live guest, with the link and in their language', async () => {
    await run();
    expect(sent()).toEqual({
      kind: 'confirmation',
      to: 'guest@example.test',
      lang: 'pt',
      firstName: 'Ada',
      attendance: 'live',
      title: 'Episódio',
      startsAt: event.startsAt,
      timeZone: 'Europe/Lisbon',
      joinUrl: JOIN_URL,
      pageUrl: 'https://app.example.test/events/episode?lang=pt',
      calendar: {
        googleUrl: expect.stringContaining('join-link-sentinel'),
        icsUrl: expect.stringMatching(
          /^https:\/\/app\.example\.test\/api\/v1\/rsvp\/episode\/calendar\/row-1\./,
        ),
      },
      idempotencyKey: 'rsvp:row-1:confirmation:link',
    });
    expect(mocks.claimRsvpEmail.mock.calls[0]![0]).toMatchObject({
      kind: 'confirmation',
      hasJoinLink: true,
    });
  });

  it('sends nothing while there is no proven address', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(
      row({ email: null, emailSource: null, emailLinkNonce: 'waiting' }),
    );
    await run();
    expect(mocks.claimRsvpEmail).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('never gives the link to a recording-only guest', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(
      row({ attendance: 'recording' }),
    );
    await run();
    expect(sent()).toMatchObject({
      kind: 'confirmation',
      joinUrl: null,
      idempotencyKey: 'rsvp:row-1:confirmation',
    });
    expect(JSON.stringify(sent())).not.toContain('join-link-sentinel');
  });

  it('sends the link once they come live, if no email had it', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(
      row({ ...confirmed, attendance: 'both' }),
    );
    await run();
    expect(sent()).toMatchObject({
      kind: 'join_link',
      joinUrl: JOIN_URL,
      idempotencyKey: 'rsvp:row-1:join_link:link',
    });
  });

  it.each([
    [
      'the confirmation had the link',
      row({ ...confirmed, joinLinkSentAt: NOW }),
      event,
    ],
    [
      'a confirmed guest wants only the recording',
      row({ ...confirmed, attendance: 'recording' }),
      event,
    ],
    ['the event has no link yet', row(confirmed), { ...event, joinUrl: null }],
    ['there is no RSVP', null, event],
    ['the event has ended', row(), { ...event, endsAt: NOW }],
    ['the event is a draft', row(), { ...event, status: 'draft' }],
  ])('sends nothing when %s', async (_name, registration, found) => {
    mocks.findRsvpRegistration.mockResolvedValue(registration);
    mocks.findRsvpEventBySlug.mockResolvedValue(found);
    await run();
    expect(send).not.toHaveBeenCalled();
    expect(mocks.claimRsvpEmail).not.toHaveBeenCalled();
  });

  it('sends nothing when another request has the email', async () => {
    mocks.claimRsvpEmail.mockResolvedValue(false);
    await run();
    expect(send).not.toHaveBeenCalled();
  });

  it('tries once more, as the same email', async () => {
    send.mockRejectedValueOnce(new Error('no answer'));
    await run();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(mocks.releaseRsvpEmail).not.toHaveBeenCalled();
  });

  it('leaves it for the next request when that fails too, without the address in the log', async () => {
    send.mockRejectedValue(new Error('guest@example.test was refused'));
    await run();
    expect(send).toHaveBeenCalledTimes(2);
    expect(mocks.releaseRsvpEmail).toHaveBeenCalledWith(
      mocks.claimRsvpEmail.mock.calls[0]![0],
      expect.anything(),
    );
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('guest@example.test');
  });

  it('does not throw when the database fails', async () => {
    mocks.findRsvpEventBySlug.mockRejectedValue(new Error('down'));
    await expect(run()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});
