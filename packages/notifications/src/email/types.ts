export type EmailMessage = {
  /** Who it comes from. Default: the sender set at the provider. */
  from?: {
    /** On a domain that the provider may send from. */
    address: string;
    name?: string;
  };
  /** One email address. It needs no Hypha account and no notification settings. */
  to: string;
  subject: string;
  /** The short text that inboxes show next to the subject. */
  preheader?: string;
  html: string;
  /** Default true: the provider rewrites links to count clicks. Turn off for private links. */
  trackClicks?: boolean;
  /** Default false. Only for emails the person asked for, such as a confirmation. */
  includeUnsubscribed?: boolean;
  /**
   * The same text for every attempt at the same email, such as an id plus the kind of email, so
   * that a retry after a lost answer does not send it twice. It counts per address. Without it,
   * every call sends.
   */
  idempotencyKey?: string;
};

export interface EmailSender {
  /**
   * Resolves when the provider accepted the email, which does not mean it was delivered. Rejects
   * otherwise; the error's `cause` can contain the address, so log only its message.
   */
  send(message: EmailMessage): Promise<void>;
}
