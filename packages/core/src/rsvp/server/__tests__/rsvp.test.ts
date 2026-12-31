import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  findRsvpEventBySlug: vi.fn(),
  findRsvpRegistration: vi.fn(),
  findRsvpRegistrationById: vi.fn(),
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
  getRsvpCalendarFile,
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
  email: 'verified@example.test' as string | null,
  emailSource: 'account' as string | null,
  emailConfirmedAt: null,
  emailLinkNonce: null,
  emailLinkSentAt: null,
  emailLinkCount: 0,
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
  joinLinkSentAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const save = (sent: unknown = body) =>
  saveMyRsvp({ eventSlug: 'episode', sub: SUB, body: sent }, ctx);
const savedInput = () => mocks.upsertRsvpRegistration.mock.calls[0]![0].input;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('INTERNAL_JWT_SECRET', 'test-secret-at-least-32-bytes-long!!');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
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
  vi.unstubAllEnvs();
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
        isOrganiser: false,
        registration: null,
        joinUrl: null,
        calendar: null,
        inviteCode: null,
      },
    });
  });

  it('tells an organiser that they are one', async () => {
    mocks.findRsvpPerson.mockResolvedValue({ ...person, id: 9 });
    expect(await mine()).toMatchObject({ value: { isOrganiser: true } });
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
    if (!result.ok) throw new Error(result.error);
    // The signed calendar link names the row on purpose.
    const text = JSON.stringify({ ...result.value, calendar: null });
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

describe('the calendar of an RSVP', () => {
  const PAGE = 'https://app.example.test/events/episode?lang=';
  const calendarOf = async (over: Record<string, unknown> = {}) => {
    mocks.findRsvpRegistration.mockResolvedValue(row(over));
    mocks.findRsvpRegistrationById.mockResolvedValue(row(over));
    const result = await getMyRsvp({ eventSlug: 'episode', sub: SUB }, ctx);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };
  const googleOf = async (over?: Record<string, unknown>) => {
    const { calendar } = await calendarOf(over);
    return new URL(calendar!.googleUrl).searchParams;
  };
  const fileOf = (path: string, eventSlug = 'episode') =>
    getRsvpCalendarFile({ eventSlug, token: path.split('/').at(-1)! }, ctx);
  /** Lines joined again, as a calendar reads them. */
  const linesOf = (file: string | null) =>
    (file ?? '').replace(/\r\n /g, '').split('\r\n');

  it.each(['live', 'both'])('has the join link for %s', async (attendance) => {
    const { calendar } = await calendarOf({ attendance });
    expect(new URL(calendar!.googleUrl).searchParams.get('location')).toBe(
      JOIN_URL,
    );
    expect(linesOf(await fileOf(calendar!.icsPath))).toContain(
      `LOCATION:${JOIN_URL}`,
    );
  });

  it('never has it for the recording only', async () => {
    const mine = await calendarOf({ attendance: 'recording' });
    expect(mine.joinUrl).toBeNull();
    expect(JSON.stringify(mine)).not.toContain('join-link-sentinel');
    const lines = linesOf(await fileOf(mine.calendar!.icsPath));
    expect(lines).toContain('DTSTART:20260120T140000Z');
    expect(lines.join()).not.toContain('join-link-sentinel');
  });

  it('follows the RSVP: the same link gets the join link after the switch', async () => {
    const before = await calendarOf({ attendance: 'recording' });
    const after = await calendarOf({ attendance: 'both' });
    expect(after.calendar!.icsPath).toBe(before.calendar!.icsPath);
    expect(linesOf(await fileOf(before.calendar!.icsPath))).toContain(
      `LOCATION:${JOIN_URL}`,
    );
  });

  it('is in the language of the RSVP, without the guest in it', async () => {
    const google = await googleOf({ lang: 'pt' });
    expect(google.get('text')).toBe('Episódio');
    expect(google.get('dates')).toBe('20260120T140000Z/20260120T151500Z');
    expect(google.get('details')).toBe(`${PAGE}pt`);
    const { calendar } = await calendarOf({
      lang: 'pt',
      firstName: 'first-name-sentinel',
      lastName: 'last-name-sentinel',
      email: 'email-sentinel@example.test',
    });
    const file = await fileOf(calendar!.icsPath);
    expect(linesOf(file)).toEqual(
      expect.arrayContaining(['SUMMARY:Episódio', `URL:${PAGE}pt`]),
    );
    for (const hidden of [
      'first-name-sentinel',
      'last-name-sentinel',
      'email-sentinel',
      SUB,
      'row-id-sentinel',
      'internal-title-sentinel',
    ])
      expect(file).not.toContain(hidden);
  });

  it('has no place while the event has no link', async () => {
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, joinUrl: null });
    expect((await googleOf()).has('location')).toBe(false);
  });

  it('gives no file for another signature, RSVP or event', async () => {
    const { calendar } = await calendarOf();
    const token = calendar!.icsPath.split('/').at(-1)!;
    const [id, signature] = token.split('.');
    mocks.findRsvpRegistrationById.mockClear();
    for (const wrong of [
      '',
      id!,
      `${id}.`,
      `${id}.AAAA`,
      `another-row.${signature}`,
      `${token}.x`,
    ])
      expect(await fileOf(wrong)).toBeNull();
    expect(mocks.findRsvpRegistrationById).not.toHaveBeenCalled();

    // Signed, but for an RSVP of another event.
    mocks.findRsvpRegistrationById.mockResolvedValue(row({ eventId: 8 }));
    expect(await fileOf(token)).toBeNull();
    mocks.findRsvpRegistrationById.mockResolvedValue(null);
    expect(await fileOf(token)).toBeNull();
  });

  it('is signed with a key of this app', async () => {
    const { calendar } = await calendarOf();
    vi.stubEnv('INTERNAL_JWT_SECRET', 'another-secret-at-least-32-bytes!!!');
    expect(await fileOf(calendar!.icsPath)).toBeNull();
  });

  it.each([
    ['ended', ended],
    ['draft', { ...event, status: 'draft' }],
  ])('stops for an event that is %s', async (_name, stopped) => {
    const { calendar } = await calendarOf();
    mocks.findRsvpEventBySlug.mockResolvedValue(stopped);
    expect(await fileOf(calendar!.icsPath)).toBeNull();
    if (stopped === ended) expect((await calendarOf()).calendar).toBeNull();
  });

  it('never hides the RSVP when it cannot be made', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('INTERNAL_JWT_SECRET', '');
    expect(await calendarOf()).toMatchObject({
      joinUrl: JOIN_URL,
      calendar: null,
      registration: { attendance: 'live' },
    });
    expect(log).toHaveBeenCalledOnce();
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

  it('saves a wallet sign-in without an email, with the link to join', async () => {
    mocks.findPrivyVerifiedEmail.mockResolvedValue({ ok: true, email: null });
    expect(await save({ ...body, emailChoice: 'account' })).toMatchObject({
      ok: true,
      value: {
        joinUrl: JOIN_URL,
        calendar: { icsPath: expect.any(String) },
        registration: { email: null, emailStatus: 'none' },
      },
    });
    expect(savedInput()).toMatchObject({ email: null, emailChange: 'account' });
  });

  it('saves the choice of another email without asking for the account’s', async () => {
    mocks.findPrivyVerifiedEmail.mockResolvedValue({ ok: false, reason: 'x' });
    expect(await save({ ...body, emailChoice: 'other' })).toMatchObject({
      ok: true,
    });
    expect(savedInput()).toMatchObject({ email: null, emailChange: 'other' });
    expect(mocks.findPrivyVerifiedEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['account', {}, 'refresh'],
    ['confirmed', { emailConfirmedAt: NOW }, 'keep'],
    [null, { email: null, emailLinkNonce: 'n' }, 'keep'],
  ])(
    'keeps where the emails go when an edit does not say (%s)',
    async (emailSource, over, emailChange) => {
      mocks.findRsvpRegistration.mockResolvedValue(
        row({ emailSource, ...over }),
      );
      await save();
      expect(savedInput()).toMatchObject({ emailChange });
    },
  );

  it.each([
    ['account', { email: 'a@example.test' }],
    ['confirmed', { email: 'a@example.test', emailSource: 'confirmed' }],
    ['waiting', { emailLinkNonce: 'n', emailLinkSentAt: NOW }],
    [
      'expired',
      {
        emailLinkNonce: 'n',
        emailLinkSentAt: new Date(NOW.getTime() - 72 * 3_600_000),
      },
    ],
    ['none', {}],
  ])('tells the page that the email is: %s', async (emailStatus, over) => {
    mocks.findRsvpRegistration.mockResolvedValue(row({ email: null, ...over }));
    expect(
      await getMyRsvp({ eventSlug: 'episode', sub: SUB }, ctx),
    ).toMatchObject({ value: { registration: { emailStatus } } });
  });

  it('saves nothing when the account cannot be looked up', async () => {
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
        emailChange: 'keep',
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
