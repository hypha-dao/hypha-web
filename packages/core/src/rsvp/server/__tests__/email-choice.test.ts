import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  findRsvpEventBySlug: vi.fn(),
  findRsvpEventById: vi.fn(),
  findRsvpRegistration: vi.fn(),
  findRsvpRegistrationById: vi.fn(),
  findRsvpPerson: vi.fn(),
  takeAccountEmail: vi.fn(),
  startEmailLink: vi.fn(),
  keepEmail: vi.fn(),
  leaveEmail: vi.fn(),
  undoEmailLink: vi.fn(),
  saveConfirmedEmail: vi.fn(),
  findPrivyVerifiedEmail: vi.fn(),
}));
vi.mock('../queries', () => mocks);
vi.mock('../mutations', () => ({
  ...mocks,
  EMAIL_LINK_GAP_MS: 60_000,
  EMAIL_LINK_MAX: 10,
}));
vi.mock('../../../common/server/privy-verified-email', () => mocks);

import { signBankConfirmationJwt } from '../../../common/server/sign-bank-confirmation-jwt';
import { signRsvpEmailJwt } from '../../../common/server/sign-rsvp-email-jwt';
import {
  openRsvpEmailLink,
  rsvpEmailRateKey,
  setMyRsvpEmail,
} from '../email-choice';

/** The decisions. What the SQL guarantees is in `rsvp.db.integration.test.ts`. */
const NOW = new Date('2026-01-10T12:00:00Z');
const SUB = 'did:privy:guest';
const OTHER = 'other@example.test';
const ctx = { db: {} as never };
const event = {
  id: 7,
  slug: 'episode',
  status: 'open',
  startsAt: NOW,
  endsAt: NOW,
  joinUrl: null,
  organiserPersonIds: [],
  form: {
    defaultLang: 'en',
    questions: [],
    texts: {
      en: { title: 'Episode', questions: {} },
      pt: { title: 'Episódio', questions: {} },
    },
  },
};
const row = (over: object = {}) => ({
  id: 'row-1',
  eventId: 7,
  sub: SUB,
  email: 'account@example.test',
  emailSource: 'account',
  emailConfirmedAt: null,
  emailLinkNonce: null,
  emailLinkSentAt: null,
  emailLinkCount: 0,
  firstName: 'first-name-sentinel',
  attendance: 'live',
  lang: 'pt',
  answers: {},
  contactConsentAt: null,
  participantsConsentAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const REPLACED = { emailLinkNonce: 'last', emailLinkSentAt: NOW };
const takeSlot = vi.fn();
const send = vi.fn();
const set = (body: unknown) =>
  setMyRsvpEmail(
    { eventSlug: 'episode', sub: SUB, body },
    { takeSlot, send },
    ctx,
  );
const log = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(log);
  vi.stubEnv('INTERNAL_JWT_SECRET', 'test-secret-at-least-32-bytes-long!!');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mocks.findRsvpEventBySlug.mockResolvedValue(event);
  mocks.findRsvpEventById.mockResolvedValue(event);
  mocks.findRsvpRegistration.mockResolvedValue(row());
  mocks.findRsvpRegistrationById.mockResolvedValue(row());
  mocks.findRsvpPerson.mockResolvedValue(null);
  mocks.findPrivyVerifiedEmail.mockResolvedValue({
    ok: true,
    email: 'account@example.test',
  });
  mocks.keepEmail.mockResolvedValue(true);
  mocks.startEmailLink.mockResolvedValue(REPLACED);
  mocks.saveConfirmedEmail.mockResolvedValue(true);
  takeSlot.mockResolvedValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('setMyRsvpEmail', () => {
  it('sends another address a link, with nothing the guest typed', async () => {
    const result = await set({ email: ' Other@Example.test ' });
    expect(result.ok).toBe(true);
    expect(send).toHaveBeenCalledWith({
      to: OTHER,
      token: expect.any(String),
      title: 'Episódio',
      lang: 'pt',
    });
    const { token } = send.mock.calls[0]![0];
    expect(JSON.stringify(send.mock.calls)).not.toContain(
      'first-name-sentinel',
    );
    // Neither the answer nor the row gets the address or the token.
    for (const text of [
      JSON.stringify(result),
      JSON.stringify(mocks.startEmailLink.mock.calls[0]![0]),
    ]) {
      expect(text).not.toContain(OTHER);
      expect(text).not.toContain(token);
    }
    expect(mocks.startEmailLink.mock.calls[0]![0]).toMatchObject({
      eventId: 7,
      sub: SUB,
      at: NOW,
    });
  });

  it.each([{ use: 'account' }, { email: 'ACCOUNT@example.test' }])(
    'takes the sign-in’s own address at once: %j',
    async (body) => {
      mocks.findRsvpRegistration.mockResolvedValue(
        row({ email: OTHER, emailSource: 'confirmed' }),
      );
      expect((await set(body)).ok).toBe(true);
      expect(mocks.takeAccountEmail).toHaveBeenCalledWith(
        { eventId: 7, sub: SUB, email: 'account@example.test' },
        ctx,
      );
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('sends no link for the confirmed address it has', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(
      row({ email: OTHER, emailSource: 'confirmed' }),
    );
    expect((await set({ email: OTHER })).ok).toBe(true);
    expect(mocks.takeAccountEmail).not.toHaveBeenCalled();
    expect(mocks.startEmailLink).not.toHaveBeenCalled();
  });

  it('still sends a link when the account cannot be looked up', async () => {
    mocks.findPrivyVerifiedEmail.mockResolvedValue({ ok: false, reason: 'x' });
    expect((await set({ email: OTHER })).ok).toBe(true);
    expect(send).toHaveBeenCalledOnce();
    expect(await set({ use: 'account' })).toEqual({
      ok: false,
      error: 'account_lookup_failed',
    });
  });

  it('refuses the account address of a wallet sign-in', async () => {
    mocks.findPrivyVerifiedEmail.mockResolvedValue({ ok: true, email: null });
    expect(await set({ use: 'account' })).toEqual({
      ok: false,
      error: 'no_account_email',
    });
  });

  it.each([
    [
      'less than a minute ago',
      { emailLinkSentAt: new Date(NOW.getTime() - 59_999) },
      'email_link_too_soon',
    ],
    ['ten times', { emailLinkCount: 10 }, 'email_link_max'],
  ])('changes nothing when a link was sent %s', async (_when, over, error) => {
    mocks.findRsvpRegistration.mockResolvedValue(row(over));
    expect(await set({ email: OTHER })).toEqual({ ok: false, error });
    expect(takeSlot).not.toHaveBeenCalled();
    expect(mocks.startEmailLink).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('sends again after a minute', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(
      row({
        emailLinkSentAt: new Date(NOW.getTime() - 60_000),
        emailLinkCount: 9,
      }),
    );
    expect((await set({ email: OTHER })).ok).toBe(true);
  });

  it('limits one address over all guests, without naming it', async () => {
    takeSlot.mockResolvedValue(false);
    expect(await set({ email: OTHER })).toEqual({
      ok: false,
      error: 'email_link_limit',
    });
    expect(mocks.startEmailLink).not.toHaveBeenCalled();
    const [key] = takeSlot.mock.calls[0]!;
    expect(key).toBe(rsvpEmailRateKey(OTHER));
    expect(key).not.toContain('other');
  });

  it('sends one link for two requests at once', async () => {
    mocks.startEmailLink.mockResolvedValue(null);
    expect(await set({ email: OTHER })).toEqual({
      ok: false,
      error: 'email_link_too_soon',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('says when the link could not be sent, and logs no address', async () => {
    send.mockRejectedValue(new Error(`refused ${OTHER}`));
    expect(await set({ email: OTHER })).toEqual({
      ok: false,
      error: 'email_link_not_sent',
    });
    expect(mocks.undoEmailLink.mock.calls[0]![0]).toMatchObject({
      nonce: mocks.startEmailLink.mock.calls[0]![0].nonce,
      before: REPLACED,
    });
    expect(mocks.leaveEmail).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(OTHER);
  });

  it.each([
    null,
    {},
    { email: 'nope' },
    { email: OTHER, use: 'account' },
    { use: 'x' },
  ])('refuses the body %j', async (body) => {
    expect(await set(body)).toEqual({ ok: false, error: 'invalid_email' });
  });

  it('needs a visible event and an RSVP', async () => {
    mocks.findRsvpRegistration.mockResolvedValue(null);
    expect(await set({ email: OTHER })).toMatchObject({
      error: 'not_registered',
    });
    mocks.findRsvpEventBySlug.mockResolvedValue({ ...event, status: 'draft' });
    expect(await set({ email: OTHER })).toMatchObject({
      error: 'event_not_found',
    });
  });
});

describe('openRsvpEmailLink', () => {
  const linkFor = async (over: object = {}) => {
    const link = await signRsvpEmailJwt({
      registrationId: 'row-1',
      email: OTHER,
    });
    mocks.findRsvpRegistrationById.mockResolvedValue(
      row({
        email: null,
        emailSource: null,
        emailLinkNonce: link.nonce,
        ...over,
      }),
    );
    return link;
  };
  const open = (token: string, confirm = true) =>
    openRsvpEmailLink({ token, lang: 'en', confirm }, ctx);

  it('saves nothing until the button is pressed', async () => {
    const { token, nonce } = await linkFor({ contactConsentAt: NOW });
    expect(await open(token, false)).toEqual({
      ok: true,
      state: 'ready',
      title: 'Episode',
      email: OTHER,
      contactConsent: true,
      guest: { eventSlug: 'episode', sub: SUB },
    });
    expect(mocks.saveConfirmedEmail).not.toHaveBeenCalled();
    expect(await open(token)).toMatchObject({ ok: true, state: 'done' });
    expect(mocks.saveConfirmedEmail.mock.calls[0]![0]).toMatchObject({
      email: OTHER,
      nonce,
      at: NOW,
    });
  });

  it('works for 72 hours', async () => {
    const { token } = await linkFor();
    vi.setSystemTime(NOW.getTime() + 72 * 3_600_000 - 1000);
    expect((await open(token, false)).ok).toBe(true);
    vi.setSystemTime(NOW.getTime() + 72 * 3_600_000 + 1000);
    expect(await open(token)).toEqual({ ok: false, reason: 'expired' });
  });

  it('says a used link is done, while its address is still the RSVP’s', async () => {
    const { token } = await linkFor({
      emailLinkNonce: null,
      email: OTHER,
      emailSource: 'confirmed',
    });
    expect(await open(token)).toMatchObject({ ok: true, state: 'done' });
    expect(mocks.saveConfirmedEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['a newer link was sent', { emailLinkNonce: 'newer' }],
    [
      'the guest went back to the account’s address',
      {
        emailLinkNonce: null,
        email: 'account@example.test',
        emailSource: 'account',
      },
    ],
    [
      'the same address now comes from the account',
      { emailLinkNonce: null, email: OTHER, emailSource: 'account' },
    ],
  ])('does not work once %s', async (_when, over) => {
    const { token } = await linkFor(over);
    expect(await open(token)).toEqual({ ok: false, reason: 'invalid' });
    expect(mocks.saveConfirmedEmail).not.toHaveBeenCalled();
  });

  it('does not work when changed, for a missing RSVP, or made for a bank account', async () => {
    const { token } = await linkFor();
    const at = token.length - 5;
    const changed =
      token.slice(0, at) +
      (token[at] === 'A' ? 'B' : 'A') +
      token.slice(at + 1);
    const refused = { ok: false, reason: 'invalid' };
    expect(await open(changed)).toEqual(refused);
    expect(await open('nope')).toEqual(refused);
    const bank = await (
      signBankConfirmationJwt as (claims: never) => Promise<unknown>
    )({
      registrationId: 'row-1',
      email: OTHER,
    } as never);
    expect(
      await open(
        typeof bank === 'string' ? bank : (bank as { token: string }).token,
      ),
    ).toEqual(refused);
    mocks.findRsvpRegistrationById.mockResolvedValue(null);
    expect(await open(token)).toEqual(refused);
  });

  it('does not work for a hidden event', async () => {
    const { token } = await linkFor();
    mocks.findRsvpEventById.mockResolvedValue({ ...event, status: 'draft' });
    expect(await open(token)).toEqual({ ok: false, reason: 'invalid' });
  });
});
