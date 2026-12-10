import { getAppBaseUrl } from '@hypha-platform/core/server';
import { shortWalletAddress } from '@hypha-platform/core/client';
import {
  sendEmailNotifications,
  sendEmailNotificationsToEmails,
  sendPushNotifications,
} from '../mutations';
import {
  emailInvestorTransferReceived,
  emailInvestorTransferSubmitted,
  emailMembersInvestmentReceived,
} from '../template/email/buy-hypha';

function amountLabel(amount: string | null, currency: string | null): string {
  if (!amount) return 'an amount';
  const code = (currency ?? '').toUpperCase();
  return code ? `${amount} ${code}` : amount;
}

export async function notifyInvestorTransferSubmitted({
  slug,
  email,
  transferReference,
}: {
  slug: string | null | undefined;
  email: string | null | undefined;
  transferReference: string;
}): Promise<void> {
  const mail = emailInvestorTransferSubmitted({
    transferReference,
    appUrl: getAppBaseUrl(),
  });
  const slugs = slug ? [slug] : [];
  if (slugs.length > 0) {
    await sendEmailNotifications({
      subject: mail.subject,
      body: mail.body,
      usernames: slugs,
    });
    await sendPushNotifications({
      headings: { en: mail.subject },
      contents: { en: mail.preheader ?? mail.subject },
      usernames: slugs,
    });
  }
  if (email) {
    await sendEmailNotificationsToEmails({
      subject: mail.subject,
      body: mail.body,
      preheader: mail.preheader,
      emails: [email],
    });
  }
}

export async function notifyInvestorTransferReceived({
  slug,
  email,
  receivedAmount,
  receivedCurrency,
}: {
  slug: string | null | undefined;
  email: string | null | undefined;
  receivedAmount: string | null;
  receivedCurrency: string | null;
}): Promise<void> {
  const mail = emailInvestorTransferReceived({
    amountLabel: amountLabel(receivedAmount, receivedCurrency),
    appUrl: getAppBaseUrl(),
  });
  const slugs = slug ? [slug] : [];
  if (slugs.length > 0) {
    await sendEmailNotifications({
      subject: mail.subject,
      body: mail.body,
      usernames: slugs,
    });
    await sendPushNotifications({
      headings: { en: mail.subject },
      contents: { en: mail.preheader ?? mail.subject },
      usernames: slugs,
    });
  }
  if (email) {
    await sendEmailNotificationsToEmails({
      subject: mail.subject,
      body: mail.body,
      preheader: mail.preheader,
      emails: [email],
    });
  }
}

export async function notifyMembersInvestmentReceived({
  slugs,
  receivedAmount,
  receivedCurrency,
  intendedAmount,
  intendedCurrency,
  intendedHyphaAmount,
  walletAddress,
  needsManualMatch,
}: {
  slugs: string[];
  receivedAmount: string | null;
  receivedCurrency: string | null;
  intendedAmount?: string | null;
  intendedCurrency?: string | null;
  intendedHyphaAmount?: string | null;
  walletAddress: string | null;
  needsManualMatch: boolean;
}): Promise<void> {
  if (slugs.length === 0) return;
  const mail = emailMembersInvestmentReceived({
    amountLabel: amountLabel(receivedAmount, receivedCurrency),
    intendedLabel: intendedAmount
      ? amountLabel(intendedAmount, intendedCurrency ?? null)
      : null,
    hyphaLabel: intendedHyphaAmount ? `${intendedHyphaAmount} HYPHA` : null,
    walletLabel: shortWalletAddress(walletAddress) || null,
    needsManualMatch,
    appUrl: getAppBaseUrl(),
  });
  await sendEmailNotifications({
    subject: mail.subject,
    body: mail.body,
    usernames: slugs,
  });
  await sendPushNotifications({
    headings: { en: mail.subject },
    contents: { en: mail.preheader ?? mail.subject },
    usernames: slugs,
  });
}
