import 'server-only';

import { createHash } from 'node:crypto';
import { Notification } from '@onesignal/node-onesignal';
import { notify } from '../sdk/notify';
import type { EmailSender } from './types';

/** Never change it: the same email would get another key and could be sent twice. */
const KEY_NAMESPACE = 'b0a1f6f2-6c0e-4a53-9d8b-3f1f5c7e2a94';

/** OneSignal accepts only UUIDs as keys. This is UUID version 5 (RFC 9562): same text, same UUID. */
function toUuid(key: string): string {
  const bytes = createHash('sha1')
    .update(Buffer.from(KEY_NAMESPACE.replaceAll('-', ''), 'hex'))
    .update(key)
    .digest()
    .subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x50, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  return bytes
    .toString('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/**
 * Without `from`, the sender is the one set in the OneSignal app. OneSignal remembers a key for
 * 30 days, and keeps every new address as an email subscriber.
 */
export const oneSignalEmailSender: EmailSender = {
  async send(message) {
    const appId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID;
    if (!appId) throw new Error('NEXT_PUBLIC_ONESIGNAL_APP_ID is not set');
    // As a key it would be the same for all emails to this address; without one, a retry sends twice.
    if (message.idempotencyKey === '')
      throw new Error('The idempotency key of an email is empty');

    const notification = Object.assign(new Notification(), {
      app_id: appId,
      target_channel: 'email',
      // Not `email_to`: this SDK version drops it without an error (see `sdk/types/email.ts`).
      include_email_tokens: [message.to],
      email_from_address: message.from?.address,
      email_from_name: message.from?.name,
      email_subject: message.subject,
      email_preheader: message.preheader,
      email_body: message.html,
      disable_email_click_tracking: message.trackClicks === false,
      include_unsubscribed: message.includeUnsubscribed === true,
    });
    // With the address: another database can have the same ids for other people, and OneSignal
    // would drop their email without an error.
    const key =
      message.idempotencyKey &&
      toUuid(`${message.to.toLowerCase()}\n${message.idempotencyKey}`);
    await notify(notification, key || undefined);
  },
};
