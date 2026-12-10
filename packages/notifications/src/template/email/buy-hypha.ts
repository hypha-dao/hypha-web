import type { Email } from './types';
import {
  escapeHtml,
  layout,
  paragraph,
  paragraphHtml,
  strong,
} from '../common/layout';

export function emailInvestorTransferSubmitted({
  transferReference,
  appUrl,
}: {
  transferReference: string;
  appUrl?: string;
}): Email {
  const subject = 'We recorded your HYPHA transfer';
  const preheader = `Reference ${transferReference}. We’ll confirm receipt, then HYPHA is sent to your account.`;
  return {
    subject,
    preheader,
    body: layout({
      title: subject,
      preheader,
      greeting: null,
      appUrl,
      contentHtml: [
        paragraph('We’ve recorded your bank transfer.'),
        paragraphHtml(`Transfer reference: ${strong(transferReference)}`),
        paragraph('We’ll confirm receipt, then HYPHA is sent to your account.'),
      ].join(''),
    }),
  };
}

export function emailInvestorTransferReceived({
  amountLabel,
  appUrl,
}: {
  amountLabel?: string | null;
  appUrl?: string;
}): Email {
  const subject = 'Your HYPHA transfer was received';
  const preheader = 'Thank you. HYPHA will be sent to your account.';
  const amountLine = amountLabel
    ? paragraphHtml(`Amount received: ${strong(amountLabel)}`)
    : '';
  return {
    subject,
    preheader,
    body: layout({
      title: subject,
      preheader,
      greeting: null,
      appUrl,
      contentHtml: [
        paragraph('Your transfer was received. Thank you.'),
        amountLine,
        paragraph('HYPHA will be sent to your account.'),
      ].join(''),
    }),
  };
}

export function emailMembersInvestmentReceived({
  amountLabel,
  intendedLabel,
  hyphaLabel,
  walletLabel,
  needsManualMatch,
  appUrl,
}: {
  amountLabel: string;
  intendedLabel?: string | null;
  hyphaLabel?: string | null;
  walletLabel?: string | null;
  needsManualMatch: boolean;
  appUrl?: string;
}): Email {
  const subject = 'New investment received';
  const preheader = needsManualMatch
    ? `${amountLabel} needs a manual match.`
    : `${amountLabel} received.`;
  const intendedLine = intendedLabel
    ? paragraphHtml(`Entered: ${strong(intendedLabel)}`)
    : '';
  const hyphaLine = hyphaLabel
    ? paragraphHtml(`HYPHA: ${strong(hyphaLabel)}`)
    : '';
  const walletLine = walletLabel
    ? paragraphHtml(`Wallet: ${strong(walletLabel)}`)
    : '';
  const matchLine = needsManualMatch
    ? paragraph('This deposit needs a manual match.')
    : '';
  return {
    subject,
    preheader,
    body: layout({
      title: subject,
      preheader,
      greeting: null,
      appUrl,
      contentHtml: [
        paragraphHtml(`Amount: ${strong(amountLabel)}`),
        intendedLine,
        hyphaLine,
        walletLine,
        matchLine,
      ].join(''),
    }),
  };
}
