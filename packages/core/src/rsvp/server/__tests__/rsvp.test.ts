import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  findRsvpEventBySlug: vi.fn(),
  findRsvpRegistration: vi.fn(),
  findRsvpPerson: vi.fn(),
  findReferrerPersonId: vi.fn(),
  upsertRsvpRegistration: vi.fn(),
  addLiveAttendance: vi.fn(),
  linkRsvpsToPerson: vi.fn(),
  ensureReferralCode: vi.fn(),
  findPrivyVerifiedEmail: vi.fn(),
}));
vi.mock('../queries', () => mocks);
vi.mock('../mutations', () => mocks);
vi.mock('../../../common/server/privy-verified-email', () => mocks);

import {
  getMyRsvp,
  getPublicRsvpEvent,
  joinMyRsvpLive,
  rsvpFormVersion,
  saveMyRsvp,
} from '../rsvp';

/**
 * The decisions around an RSVP. What the SQL itself guarantees (one row, the first referrer,
 * the consent times) is in `rsvp.db.integration.test.ts`.
 */
const NOW = new Date('2026-01-10T12:00:00Z');
const JOIN_URL = 'https://meet.example.com/join-link-sentinel';
const SUB = 'did:privy:guest';
const ctx = { db: {} as never };

const form = {
  defaultLang: 'en',
  questions: [
    { key: 'journey', type: 'scale', min: 0, max: 10 },
    { key: 'why_here', type: 'text', maxLength: 500 },
  ],
  texts: {
    en: {
      title: 'Episode',
      questions: { journey: { label: 'Journey' }, why_here: { label: 'Why' } },
    },
    pt: {
      title: 'Episódio',
      questions: {
        journey: { label: 'Percurso' },
        why_here: { label: 'Porquê' },
      },
    },
  },
};

const event = {
  id: 7,
  slug: 'episode',
  spaceId: 1,
  title: 'internal-title-sentinel',
  form,
  startsAt: new Date('2026-01-20T14:00:00Z'),
  endsAt: new Date('2026-01-20T15:15:00Z'),
  timeZone: 'Europe/Lisbon',
  joinUrl: JOIN_URL,
  status: 'open',
  organiserPersonIds: [9],
  scheduledItemId: null,
  createdAt: NOW,
  updatedAt: NOW,
};
const ended = { ...event, endsAt: new Date('2026-01-10T12:00:00Z') };
const person = { id: 42, name: 'Ada', surname: 'Test', nickname: 'ada' };
const formVersion = rsvpFormVersion({ form });
const body = {
  formVersion,
  firstName: 'Guest',
  lastName: 'Example',
  attendance: 'live',
};

const row = (over: Record<string, unknown> = {}) => ({
  id: 'row-id-sentinel',
  eventId: 7,
  sub: SUB,
  personId: null,
  email: 'verified@example.test',
  firstName: 'Guest',
  lastName: 'Example',
  attendance: 'live',
  answers: {},
  lang: 'en',
  contactConsentAt: null,
  participantsConsentAt: null,
  rawRef: null,
  referrerPersonId: null,
  utm: null,
  createdAccount: false,
  confirmationSentAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const save = (sent: unknown = body) =>
  saveMyRsvp({ eventSlug: 'episode', sub: SUB, body: sent }, ctx);
const savedInput = () => mocks.upsertRsvpRegistration.mock.calls[0]![0].input;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mocks.findRsvpEventBySlug.mockResolvedValue(event);
  mocks.findRsvpRegistration.mockResolvedValue(null);
  mocks.findRsvpPerson.mockResolvedValue(null);
  mocks.findReferrerPersonId.mockResolvedValue(null);
  mocks.upsertRsvpRegistration.mockImplementation(async ({ input }) =>
    row(input),
  );
  mocks.ensureReferralCode.mockResolvedValue('ada');
  mocks.findPrivyVerifiedEmail.mockResolvedValue({
    ok: true,
    email: 'verified@example.test',
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('getPublicRsvpEvent', () => {
  it('returns the event without the join link or the organisers', async () => {
    const result = await getPublicRsvpEvent(
      { eventSlug: 'episode', langs: [] },
      ctx,
    );
    if (!result.ok) throw new Error(result.error);
    expect(Object.keys(result.value).sort()).toEqual([
      'availableLangs',
      'endsAt',
      'formVersion',
      'lang',
      'participantsConsent',
      'questions',
      'slug',
      'startsAt',
      'state',
      'timeZone',
      'title',
    ]);
    expect(result.value.state).toBe('open');
    expect(JSON.stringify(result.value)).not.toContain('join-link-sentinel');
  });

  it('answers in the first wanted language it has, else in the default', async () => {
    const get = (langs: string[]) =>
      getPublicRsvpEvent({ eventSlug: 'episode', langs }, ctx);
    expect(await get(['fr', 'pt'])).toMatchObject({
      value: {
        lang: 'pt',
        availableLangs: ['en', 'pt'],
        title: 'Episódio',
        questions: [{ label: 'Percurso' }, { label: 'Porquê' }],
      },
    });
    expect(await get(['fr'])).toMatchObject({
      value: { lang: 'en', title: 'Episode' },
    });
  });

  it('fails on a stored form that is not valid', async () => {
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, form: {} });
    await expect(
      getPublicRsvpEvent({ eventSlug: 'episode', langs: [] }, ctx),
    ).rejects.toThrow('episode');
  });

  it('says when the event is closed or over', async () => {
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, status: 'closed' });
    expect(
      await getPublicRsvpEvent({ eventSlug: 'episode', langs: [] }, ctx),
    ).toMatchObject({ value: { state: 'closed' } });
    mocks.findRsvpEventBySlug.mockResolvedValue(ended);
    expect(
      await getPublicRsvpEvent({ eventSlug: 'episode', langs: [] }, ctx),
    ).toMatchObject({ value: { state: 'ended' } });
  });

  it.each([
    ['draft', { ...event, status: 'draft' }],
    ['missing', null],
  ])('does not find a %s event', async (_name, found) => {
    mocks.findRsvpEventBySlug.mockResolvedValue(found);
    const refused = { ok: false, error: 'event_not_found' };
    expect(
      await getPublicRsvpEvent({ eventSlug: 'episode', langs: [] }, ctx),
    ).toEqual(refused);
    expect(await getMyRsvp({ eventSlug: 'episode', sub: SUB }, ctx)).toEqual(
      refused,
    );
    expect(await save()).toEqual(refused);
    expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();
  });
});

describe('getMyRsvp', () => {
  const mine = () => getMyRsvp({ eventSlug: 'episode', sub: SUB }, ctx);

  it('gives no join link or invite code before the RSVP', async () => {
    mocks.findRsvpPerson.mockResolvedValue(person);
    expect(await mine()).toEqual({
      ok: true,
      value: {
        hasProfile: true,
        registration: null,
        joinUrl: null,
        inviteCode: null,
      },
    });
  });

  it('gives the link to a registered guest, without internal fields', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(
      row({ contactConsentAt: NOW, rawRef: 'ref-sentinel' }),
    );
    const result = await mine();
    expect(result).toMatchObject({
      value: {
        hasProfile: false,
        joinUrl: JOIN_URL,
        inviteCode: null,
        registration: { contactConsent: true, participantsConsent: false },
      },
    });
    const text = JSON.stringify(result);
    for (const hidden of ['row-id-sentinel', 'ref-sentinel', SUB])
      expect(text).not.toContain(hidden);
    expect(mocks.linkRsvpsToPerson).not.toHaveBeenCalled();
  });

  it('completes the RSVP once the profile exists', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(row());
    mocks.findRsvpPerson.mockResolvedValue(person);
    expect(await mine()).toMatchObject({
      value: { hasProfile: true, inviteCode: 'ada' },
    });
    expect(mocks.linkRsvpsToPerson).toHaveBeenCalledWith(
      { sub: SUB, personId: 42 },
      ctx,
    );
  });
});

describe('joinMyRsvpLive', () => {
  const join = (body: unknown = { attendance: 'both' }) =>
    joinMyRsvpLive({ eventSlug: 'episode', sub: SUB, body }, ctx);

  it.each(['open', 'closed'])(
    'answers with the changed RSVP and its link when %s',
    async (status) => {
      mocks.addLiveAttendance.mockResolvedValue('saved');
      mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, status });
      mocks.findRsvpRegistration.mockResolvedValue(row({ attendance: 'both' }));
      expect(await join()).toMatchObject({
        ok: true,
        value: { joinUrl: JOIN_URL, registration: { attendance: 'both' } },
      });
      expect(mocks.addLiveAttendance).toHaveBeenCalledWith(
        { eventId: 7, sub: SUB },
        ctx,
      );
      expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();
    },
  );

  it('changes nothing for another change, or an event nobody may know of', async () => {
    for (const body of [{}, null, { attendance: 'live' }])
      expect(await join(body)).toMatchObject({ error: 'invalid_rsvp' });
    expect(
      await join({ attendance: 'both', contactConsent: true }),
    ).toMatchObject({ error: 'invalid_rsvp' });
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, status: 'draft' });
    expect(await join()).toMatchObject({ error: 'event_not_found' });
    expect(mocks.addLiveAttendance).not.toHaveBeenCalled();
  });

  it.each(['event_ended', 'not_registered'] as const)(
    'passes on %s, without the link',
    async (outcome) => {
      mocks.addLiveAttendance.mockResolvedValue(outcome);
      expect(await join()).toEqual({ ok: false, error: outcome });
    },
  );

  it('does not take an edit made right after it for the end of the event', async () => {
    mocks.addLiveAttendance.mockResolvedValue('saved');
    mocks.findRsvpRegistration.mockResolvedValue(
      row({ attendance: 'recording' }),
    );
    expect(await join()).toMatchObject({
      ok: true,
      value: { registration: { attendance: 'recording' } },
    });
  });
});

describe('saveMyRsvp', () => {
  it('saves a guest without a profile, with the verified email', async () => {
    const result = await save({ ...body, email: 'sent@example.test' });
    expect(result).toMatchObject({
      ok: true,
      value: {
        hasProfile: false,
        joinUrl: JOIN_URL,
        inviteCode: null,
        registration: { email: 'verified@example.test' },
      },
    });
    expect(mocks.findPrivyVerifiedEmail).toHaveBeenCalledWith(SUB);
    expect(savedInput()).toMatchObject({
      sub: SUB,
      personId: null,
      email: 'verified@example.test',
      contactConsentAt: null,
      participantsConsentAt: null,
    });
  });

  it("uses a member's profile name when none is sent", async () => {
    mocks.findRsvpPerson.mockResolvedValue(person);
    expect(await save({ formVersion, attendance: 'both' })).toMatchObject({
      value: { hasProfile: true, inviteCode: 'ada' },
    });
    expect(savedInput()).toMatchObject({
      personId: 42,
      firstName: 'Ada',
      lastName: 'Test',
    });
  });

  it.each([[undefined], ['']])(
    'does not add the profile surname to a sent first name (last name %j)',
    async (lastName) => {
      mocks.findRsvpPerson.mockResolvedValue(person);
      await save({ ...body, firstName: 'Ada', lastName });
      expect(savedInput()).toMatchObject({ firstName: 'Ada', lastName: null });
    },
  );

  it('asks a guest without a profile only for the first name', async () => {
    for (const sent of [{}, { lastName: 'Example' }, { firstName: ' ' }])
      expect(await save({ formVersion, attendance: 'live', ...sent })).toEqual({
        ok: false,
        error: 'name_required',
      });
    expect(
      await save({ formVersion, attendance: 'live', firstName: 'Guest' }),
    ).toMatchObject({
      ok: true,
      value: { registration: { firstName: 'Guest', lastName: null } },
    });
  });

  it('stores the language the guest saw', async () => {
    await save({ ...body, lang: 'pt-BR' });
    expect(savedInput()).toMatchObject({ lang: 'pt' });
    mocks.upsertRsvpRegistration.mockClear();
    await save({ ...body, lang: 'xx' });
    expect(savedInput()).toMatchObject({ lang: 'en' });
  });

  it('stores the participants consent only for an event that asks for it', async () => {
    const asks = {
      ...form,
      texts: {
        en: { ...form.texts.en, participantsConsent: 'Share my first name.' },
        pt: { ...form.texts.pt, participantsConsent: 'Partilhar o meu nome.' },
      },
    };
    // The text is part of what the version covers.
    expect(rsvpFormVersion({ form: asks })).not.toBe(formVersion);

    await save({ ...body, participantsConsent: true });
    expect(savedInput()).toMatchObject({ participantsConsentAt: null });

    mocks.upsertRsvpRegistration.mockClear();
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, form: asks });
    await save({
      ...body,
      formVersion: rsvpFormVersion({ form: asks }),
      participantsConsent: true,
    });
    expect(savedInput()).toMatchObject({ participantsConsentAt: NOW });
    const read = await getPublicRsvpEvent(
      { eventSlug: 'episode', langs: ['pt'] },
      ctx,
    );
    expect(read).toMatchObject({
      value: { participantsConsent: 'Partilhar o meu nome.' },
    });
  });

  it('stores when each consent was given', async () => {
    await save({ ...body, contactConsent: true });
    expect(savedInput()).toMatchObject({
      contactConsentAt: NOW,
      participantsConsentAt: null,
    });
  });

  it('resolves a ref and keeps one it does not know', async () => {
    mocks.findReferrerPersonId.mockResolvedValueOnce(5);
    await save({ ...body, ref: 'known' });
    expect(savedInput()).toMatchObject({
      rawRef: 'known',
      referrerPersonId: 5,
    });
    mocks.upsertRsvpRegistration.mockClear();
    await save({ ...body, ref: 'unknown' });
    expect(savedInput()).toMatchObject({
      rawRef: 'unknown',
      referrerPersonId: null,
    });
  });

  it('checks everything again when the event changes during the save', async () => {
    mocks.upsertRsvpRegistration.mockResolvedValue(null);
    mocks.findRsvpEventBySlug
      .mockResolvedValueOnce(event)
      .mockResolvedValueOnce({ ...event, status: 'closed' });
    expect(await save()).toEqual({ ok: false, error: 'rsvp_closed' });
    expect(mocks.upsertRsvpRegistration).toHaveBeenCalledTimes(1);

    await expect(save()).rejects.toThrow('kept changing');
  });

  it.each([
    ['closed', { ...event, status: 'closed' }, 'rsvp_closed'],
    ['past', ended, 'event_ended'],
  ])('takes no new RSVP for a %s event', async (_name, found, error) => {
    mocks.findRsvpEventBySlug.mockResolvedValue(found);
    expect(await save()).toEqual({ ok: false, error });
    expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();

    // Someone already registered can still change theirs, such as withdrawing a consent.
    mocks.findRsvpRegistration.mockResolvedValue(row());
    expect(await save()).toMatchObject({ ok: true });
  });

  it('takes the version the event read gave, and refuses the one of an old form', async () => {
    const read = await getPublicRsvpEvent(
      { eventSlug: 'episode', langs: ['pt'] },
      ctx,
    );
    if (!read.ok) throw new Error(read.error);
    const sent = { ...body, formVersion: read.value.formVersion };
    expect(await save(sent)).toMatchObject({ ok: true });
    mocks.upsertRsvpRegistration.mockClear();

    // Only the scale's wording changes, and with it what a stored 3 means.
    const reworded = structuredClone(form);
    reworded.texts.en.questions.journey.label = 'Journey, reversed';
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, form: reworded });
    const old = { ok: false, error: 'form_changed' };
    expect(await save(sent)).toEqual(old);
    // Also when the old answers do not fit the new form, and for a repeat.
    expect(await save({ ...sent, answers: { gone: 1 } })).toEqual(old);
    mocks.findRsvpRegistration.mockResolvedValue(row());
    expect(await save(sent)).toEqual(old);
    expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();
  });

  it('asks for the form version', async () => {
    expect(await save({ ...body, formVersion: undefined })).toMatchObject({
      error: 'invalid_rsvp',
      issues: [{ path: 'formVersion' }],
    });
    expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();
  });

  it('names the wrong answers and saves nothing', async () => {
    expect(await save({ ...body, answers: { journey: 99 } })).toMatchObject({
      ok: false,
      error: 'invalid_rsvp',
      issues: [{ path: 'answers.journey' }],
    });
    expect(await save(null)).toMatchObject({ error: 'invalid_rsvp' });
    expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();
  });

  it('saves nothing without a verified email', async () => {
    mocks.findPrivyVerifiedEmail.mockResolvedValueOnce({
      ok: true,
      email: null,
    });
    expect(await save()).toEqual({ ok: false, error: 'email_required' });
    mocks.findPrivyVerifiedEmail.mockResolvedValueOnce({
      ok: false,
      reason: 'timeout',
    });
    expect(await save()).toEqual({ ok: false, error: 'account_lookup_failed' });
    expect(mocks.upsertRsvpRegistration).not.toHaveBeenCalled();
  });

  it.each([
    ['has no email any more', { ok: true, email: null }],
    ['cannot be looked up', { ok: false, reason: 'timeout' }],
  ])(
    'lets a registered guest withdraw a consent when the account %s',
    async (_name, account) => {
      mocks.findRsvpRegistration.mockResolvedValue(
        row({ email: 'stored@example.test', contactConsentAt: NOW }),
      );
      mocks.findPrivyVerifiedEmail.mockResolvedValue(account);
      expect(await save({ ...body, contactConsent: false })).toMatchObject({
        ok: true,
      });
      expect(savedInput()).toMatchObject({
        email: 'stored@example.test',
        contactConsentAt: null,
      });
    },
  );

  it('still answers when linking the profile fails, and logs no details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.findRsvpPerson.mockResolvedValue(person);
    mocks.findRsvpRegistration.mockResolvedValue(row());
    mocks.linkRsvpsToPerson.mockRejectedValue(
      Object.assign(new Error('detail-sentinel'), { code: '57014' }),
    );
    const answered = { ok: true, value: { joinUrl: JOIN_URL } };
    expect(await save()).toMatchObject(answered);
    expect(
      await getMyRsvp({ eventSlug: 'episode', sub: SUB }, ctx),
    ).toMatchObject(answered);
    expect(mocks.linkRsvpsToPerson).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.flat().join()).toContain('57014');
    expect(log.mock.calls.flat().join()).not.toContain('detail-sentinel');
  });

  it('still answers when the invite code fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.findRsvpPerson.mockResolvedValue(person);
    mocks.ensureReferralCode.mockRejectedValue(new Error('down'));
    expect(await save()).toMatchObject({
      ok: true,
      value: { inviteCode: null, joinUrl: JOIN_URL },
    });
  });
});
