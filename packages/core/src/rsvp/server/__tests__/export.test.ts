import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  findRsvpEventBySlug: vi.fn(),
  findRsvpPerson: vi.fn(),
  listRsvpsForExport: vi.fn(),
}));
vi.mock('../queries', () => mocks);
vi.mock('../mutations', () => ({}));
vi.mock('../../../common/server/privy-verified-email', () => ({}));

import { getRsvpExport } from '../export';

const NOW = new Date('2027-01-21T12:00:00Z');
const event = {
  id: 7,
  slug: 'episode',
  status: 'closed',
  organiserPersonIds: [9, 10],
  form: {
    defaultLang: 'en',
    questions: [],
    texts: { en: { title: 'Episode', questions: {} } },
  },
};
const found = (over: object = {}) => ({
  firstName: 'Ada',
  lastName: 'Example',
  email: 'ada@example.test',
  emailSource: 'account',
  emailConfirmedAt: null,
  emailLinkNonce: null,
  attendance: 'live',
  contactConsentAt: null,
  participantsConsentAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  lang: 'en',
  answers: {},
  rawRef: null,
  utm: null,
  profileSlug: 'ada',
  hasProfile: true,
  isNew: false,
  referrer: null,
  referrerSlug: null,
  ...over,
});
const run = () =>
  getRsvpExport({ eventSlug: 'episode', sub: 'did:privy:1' }, {
    db: {},
  } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mocks.findRsvpEventBySlug.mockResolvedValue(event);
  mocks.findRsvpPerson.mockResolvedValue({ id: 9 });
  mocks.listRsvpsForExport.mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('getRsvpExport', () => {
  it('gives an organiser every RSVP, also once the event is closed', async () => {
    mocks.listRsvpsForExport.mockResolvedValue([
      found({ isNew: true, referrer: 'bob', referrerSlug: 'bob b' }),
      found({
        firstName: 'Eve',
        email: null,
        emailLinkNonce: 'nonce-sentinel',
      }),
      found({ firstName: 'Kim', hasProfile: false, profileSlug: null }),
    ]);
    const result = await run();
    expect(result).toMatchObject({
      ok: true,
      value: { filename: 'rsvps-episode-2027-01-21.csv', personId: 9, rows: 3 },
    });
    const lines = result.ok ? result.value.csv.trim().split('\r\n') : [];
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('"https://app.example.test/en/profile/ada"');
    expect(lines[1]).toContain('"https://app.example.test/en/profile/bob%20b"');
    expect(lines[1]).toContain('"new"');
    expect(lines[2]).toContain('"existing"');
    expect(lines[3]).toContain('"no profile yet"');
    expect(lines[2]).toContain('"waiting for confirmation"');
    expect(lines.join()).not.toContain('nonce-sentinel');
  });

  it.each([
    ['someone who is not an organiser', { id: 11 }, 'not_organiser', event],
    ['an account without a profile', null, 'not_organiser', event],
    [
      'an organiser of another event',
      { id: 9 },
      'not_organiser',
      { ...event, organiserPersonIds: [10] },
    ],
    [
      'anyone, when the event names no organisers',
      { id: 9 },
      'not_organiser',
      { ...event, organiserPersonIds: [] },
    ],
    [
      'an organiser of a draft',
      { id: 9 },
      'event_not_found',
      { ...event, status: 'draft' },
    ],
    ['anyone without an event', { id: 9 }, 'event_not_found', null],
  ])('reads no guest for %s', async (_who, person, error, stored) => {
    mocks.findRsvpPerson.mockResolvedValue(person);
    mocks.findRsvpEventBySlug.mockResolvedValue(stored);
    expect(await run()).toEqual({ ok: false, error });
    expect(mocks.listRsvpsForExport).not.toHaveBeenCalled();
  });
});
