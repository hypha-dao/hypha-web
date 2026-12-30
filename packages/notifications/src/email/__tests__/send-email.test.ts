import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createNotification, randomUUID } = vi.hoisted(() => ({
  createNotification: vi.fn(),
  randomUUID: vi.fn(),
}));
vi.mock('crypto', async (original) => ({
  ...(await original<typeof import('crypto')>()),
  randomUUID,
}));
vi.mock('server-only', () => ({}));
vi.mock('../../sdk/client', () => ({ sdkClient: { createNotification } }));

import { Notification } from '@onesignal/node-onesignal';
import { sendEmail } from '..';

const RANDOM_IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
];
const email = {
  to: 'guest@example.com',
  subject: 'You’re in',
  preheader: 'See you there',
  html: '<p>Hello</p>',
};
/** What OneSignal receives: the SDK silently leaves out the fields it does not know. */
const sent = (call = 0) => {
  const notification = createNotification.mock.calls[call]?.[0];
  return Object.fromEntries(
    Notification.getAttributeTypeMap()
      .map(({ name }) => [name, notification[name]])
      .filter(([, value]) => value !== undefined),
  );
};

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_ONESIGNAL_APP_ID', 'app-1');
  randomUUID.mockReset().mockReturnValue(RANDOM_IDS[0]);
  createNotification.mockReset();
  createNotification.mockImplementation(async (notification) => ({
    id: 'sent-1',
    external_id: notification.idempotency_key,
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('sendEmail', () => {
  it('sends the email to the address, with the usual behaviour of OneSignal', async () => {
    await sendEmail(email);
    expect(sent()).toEqual({
      app_id: 'app-1',
      target_channel: 'email',
      include_email_tokens: ['guest@example.com'],
      email_subject: 'You’re in',
      email_preheader: 'See you there',
      email_body: '<p>Hello</p>',
      disable_email_click_tracking: false,
      include_unsubscribed: false,
      idempotency_key: RANDOM_IDS[0],
    });
  });

  it('can come from another sender', async () => {
    await sendEmail({
      ...email,
      from: { address: 'events@example.com', name: 'Events' },
    });
    expect(sent()).toMatchObject({
      email_from_address: 'events@example.com',
      email_from_name: 'Events',
    });
  });

  it('can leave links alone and reach unsubscribed addresses', async () => {
    await sendEmail({
      ...email,
      trackClicks: false,
      includeUnsubscribed: true,
    });
    expect(sent()).toMatchObject({
      disable_email_click_tracking: true,
      include_unsubscribed: true,
    });
  });

  it('gives every attempt at the same email the same UUID', async () => {
    await sendEmail({ ...email, idempotencyKey: 'rsvp:1:confirmation' });
    await sendEmail({ ...email, idempotencyKey: 'rsvp:1:confirmation' });
    await sendEmail({ ...email, idempotencyKey: 'rsvp:1:join-link' });
    await sendEmail({
      ...email,
      to: 'other@example.com',
      idempotencyKey: 'rsvp:1:confirmation',
    });
    const [first, again, otherKind, otherGuest] = [0, 1, 2, 3].map(
      (n) => sent(n).idempotency_key,
    );
    // Fixed on purpose: another value after a deploy would let a retry send twice.
    expect(first).toBe('cee06f16-9ef6-5459-b531-fde794bab8d7');
    expect(again).toBe(first);
    expect(otherKind).not.toBe(first);
    expect(otherGuest).not.toBe(first);
  });

  it('sends every time without a key', async () => {
    randomUUID
      .mockReturnValueOnce(RANDOM_IDS[0])
      .mockReturnValueOnce(RANDOM_IDS[1]);
    await sendEmail(email);
    await sendEmail(email);
    expect([0, 1].map((n) => sent(n).idempotency_key)).toEqual(RANDOM_IDS);
  });

  it('refuses an empty key', async () => {
    await expect(sendEmail({ ...email, idempotencyKey: '' })).rejects.toThrow(
      'idempotency key',
    );
    expect(createNotification).not.toHaveBeenCalled();
  });

  it.each([
    [
      'refuses it',
      () => createNotification.mockRejectedValue({ code: 400, body: {} }),
    ],
    [
      'accepts the request but sends nothing',
      () =>
        createNotification.mockResolvedValue({
          id: '',
          errors: ['guest@example.com is not subscribed'],
        }),
    ],
  ])(
    'fails when OneSignal %s, without logging the address',
    async (_n, answer) => {
      answer();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await expect(sendEmail(email)).rejects.toThrow(
        'Failed to create a notification',
      );
      expect(log).toHaveBeenCalled();
      expect(JSON.stringify(log.mock.calls)).not.toContain('guest@example.com');
    },
  );

  it('fails without an app id', async () => {
    vi.stubEnv('NEXT_PUBLIC_ONESIGNAL_APP_ID', '');
    await expect(sendEmail(email)).rejects.toThrow(
      'NEXT_PUBLIC_ONESIGNAL_APP_ID is not set',
    );
    expect(createNotification).not.toHaveBeenCalled();
  });
});
