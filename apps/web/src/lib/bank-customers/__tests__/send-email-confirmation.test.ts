import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/notifications/server', () => ({
  sendEmailNotificationsToEmails: (...args: unknown[]) => send(...args),
}));
vi.mock('@hypha-platform/notifications/template', () => ({
  emailBankEmailConfirmation: () => ({
    subject: 'subject',
    preheader: 'preheader',
    body: 'body',
  }),
}));
vi.mock('@hypha-platform/core/server', () => ({
  getAbsoluteAppUrl: (path: string) => `https://app.test${path}`,
}));

import { sendBankEmailConfirmationEmail } from '../send-email-confirmation';

const input = {
  recipientEmail: 'contact@acme.org',
  ownerLabel: 'Acme',
  token: 'tok',
};

describe('sendBankEmailConfirmationEmail', () => {
  beforeEach(() => {
    send.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.stubEnv('NODE_ENV', 'production');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sends with the app id the rest of the app uses', async () => {
    vi.stubEnv('NEXT_PUBLIC_ONESIGNAL_APP_ID', 'app-id');
    vi.stubEnv('ONESIGNAL_APP_ID', '');

    await sendBankEmailConfirmationEmail(input);

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ emails: ['contact@acme.org'] }),
    );
  });

  it('fails in production when OneSignal is not configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_ONESIGNAL_APP_ID', '');

    await expect(sendBankEmailConfirmationEmail(input)).rejects.toThrow(
      'NEXT_PUBLIC_ONESIGNAL_APP_ID is not set',
    );
    expect(send).not.toHaveBeenCalled();
  });
});
