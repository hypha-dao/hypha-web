import 'server-only';

import { oneSignalEmailSender } from './onesignal-email-sender';
import type { EmailMessage, EmailSender } from './types';

export type { EmailMessage } from './types';

/** The one place that chooses the email provider. */
const emailSender: EmailSender = oneSignalEmailSender;

/** Sends one email to one address, whichever provider delivers it. */
export const sendEmail = (message: EmailMessage): Promise<void> =>
  emailSender.send(message);
